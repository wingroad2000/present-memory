import { createClient } from "npm:@supabase/supabase-js@2";

const APP_ORIGIN = "https://wingroad2000.github.io";
const APP_REDIRECT_URL = "https://wingroad2000.github.io/present-memory/";
const HOUSEHOLD_ID = "b16a6558-f9b0-4472-b7d6-eae3c8bea8ac";

function responseHeaders(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json"
  };
  if (origin === APP_ORIGIN) headers["Access-Control-Allow-Origin"] = APP_ORIGIN;
  return headers;
}

function jsonResponse(body: Record<string, unknown>, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

Deno.serve(async request => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }
  if (origin !== APP_ORIGIN) {
    return jsonResponse({ error: "このアプリからのみ利用できます。" }, 403, origin);
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse({ error: "ログインしてください。" }, 401, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const adminEmailSetting = Deno.env.get("HOUSEHOLD_ADMIN_EMAILS");
  if (!supabaseUrl || !serviceRoleKey || !adminEmailSetting) {
    return jsonResponse({ error: "家族ログイン管理のサーバー設定が完了していません。" }, 503, origin);
  }

  const adminEmails = new Set(
    adminEmailSetting.split(",").map(email => email.trim().toLowerCase()).filter(Boolean)
  );
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user?.email) {
    return jsonResponse({ error: "ログイン状態を確認できませんでした。" }, 401, origin);
  }

  const actorEmail = authData.user.email.toLowerCase();
  if (!adminEmails.has(actorEmail)) {
    return jsonResponse({ error: "家族ログイン設定は管理者のみ利用できます。" }, 403, origin);
  }

  let body: { action?: string; email?: string; user_id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "リクエストを読み取れませんでした。" }, 400, origin);
  }

  try {
    if (body.action === "list") {
      const { data: membershipRows, error } = await supabase
        .from("household_members")
        .select("user_id")
        .eq("household_id", HOUSEHOLD_ID);
      if (error) throw error;

      const members = await Promise.all((membershipRows || []).map(async row => {
        const { data } = await supabase.auth.admin.getUserById(row.user_id);
        const email = data.user?.email || "";
        return {
          user_id: row.user_id,
          email,
          isAdmin: adminEmails.has(email.toLowerCase())
        };
      }));
      return jsonResponse({ members }, 200, origin);
    }

    if (body.action === "invite") {
      const email = body.email?.trim().toLowerCase() || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: "有効なメールアドレスを入力してください。" }, 400, origin);
      }
      if (adminEmails.has(email)) {
        return jsonResponse({ error: "管理者自身は招待できません。" }, 400, origin);
      }

      let existingUser: { id: string; email?: string } | null = null;
      let reachedEnd = false;
      for (let page = 1; page <= 100; page++) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        existingUser = data.users.find(user => user.email?.toLowerCase() === email) || null;
        if (existingUser) break;
        if (data.users.length < 1000) {
          reachedEnd = true;
          break;
        }
      }
      if (!existingUser && !reachedEnd) {
        return jsonResponse({ error: "ユーザー一覧を最後まで確認できませんでした。" }, 503, origin);
      }

      let userId = existingUser?.id || "";
      let invitationSent = false;
      if (!existingUser) {
        const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
          redirectTo: APP_REDIRECT_URL
        });
        if (error) throw error;
        userId = data.user?.id || "";
        invitationSent = true;
      }
      if (!userId) throw new Error("招待ユーザーを確認できませんでした。");

      const { data: membership, error: membershipError } = await supabase
        .from("household_members")
        .select("user_id")
        .eq("household_id", HOUSEHOLD_ID)
        .eq("user_id", userId)
        .maybeSingle();
      if (membershipError) throw membershipError;
      if (membership) {
        return jsonResponse({ error: "このアカウントはすでに家族メンバーです。" }, 409, origin);
      }

      const { error: insertError } = await supabase.from("household_members").insert({
        household_id: HOUSEHOLD_ID,
        user_id: userId
      });
      if (insertError) throw insertError;

      return jsonResponse({ email, invitationSent }, 200, origin);
    }

    if (body.action === "remove") {
      const userId = body.user_id?.trim() || "";
      if (!userId) return jsonResponse({ error: "解除するメンバーを選択してください。" }, 400, origin);

      const { data: target } = await supabase.auth.admin.getUserById(userId);
      if (target.user?.email && adminEmails.has(target.user.email.toLowerCase())) {
        return jsonResponse({ error: "管理者のアクセスはここから解除できません。" }, 403, origin);
      }

      const { data: removed, error } = await supabase
        .from("household_members")
        .delete()
        .eq("household_id", HOUSEHOLD_ID)
        .eq("user_id", userId)
        .select("user_id");
      if (error) throw error;
      if (!removed?.length) return jsonResponse({ error: "対象の家族メンバーが見つかりません。" }, 404, origin);
      return jsonResponse({ ok: true }, 200, origin);
    }

    return jsonResponse({ error: "対応していない操作です。" }, 400, origin);
  } catch (error) {
    console.error("manage-household-members:", error);
    return jsonResponse({ error: "家族ログインの処理に失敗しました。" }, 500, origin);
  }
});
