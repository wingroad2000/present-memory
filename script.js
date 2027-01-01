const SUPABASE_URL = "https://rihhavbjhkazmnzoxxza.supabase.co";
const SUPABASE_KEY = "sb_publishable_d5_M_Uho9g7wWT92oxYAfA__1yST3gb";
const HOUSEHOLD_ID = "b16a6558-f9b0-4472-b7d6-eae3c8bea8ac";
const REDIRECT_URL = "https://wingroad2000.github.io/present-memory/";
const FAMILY_FUNCTION_URL = SUPABASE_URL + "/functions/v1/manage-household-members";
const BUCKET = "present-photos";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let people = [];
let gifts = [];
let currentUser = null;
let householdId = null;
let editingGiftId = null;
let loading = false;
let giftSort = { key: "date", direction: "desc" };

const $ = id => document.getElementById(id);

function makeId() {
  return crypto.randomUUID();
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function personName(id) {
  return people.find(p => p.id === id)?.name || "未登録";
}

function switchTab(tabName) {
  document.querySelectorAll(".tab").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === tabName);
  });

  document.querySelectorAll("#mainApp .panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === tabName);
  });

  if (tabName === "family" && currentUser) {
    loadFamilyMembers();
  }
}

async function callFamilyManagement(payload) {
  const { data: { session } } = await client.auth.getSession();
  if (!session?.access_token) throw new Error("ログイン状態を確認してください。");

  const response = await fetch(FAMILY_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + session.access_token
    },
    body: JSON.stringify(payload)
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "家族ログイン設定を読み込めませんでした。");
  return result;
}

async function loadFamilyMembers() {
  const area = $("familyMembers");
  const message = $("familyMessage");
  area.innerHTML = '<p class="empty">読み込み中…</p>';

  try {
    const result = await callFamilyManagement({ action: "list" });
    if (!result.members || !result.members.length) {
      area.innerHTML = '<p class="empty">家族メンバーが見つかりません。</p>';
      return;
    }

    area.innerHTML = result.members.map(member => {
      const action = member.isAdmin
        ? '<span class="family-admin-badge">管理者</span>'
        : '<button class="delete-button family-remove-button" data-remove-member="' + escapeHTML(member.user_id) + '">解除</button>';
      return '<div class="family-member"><span class="family-member-email">' +
        escapeHTML(member.email || "メールアドレスを確認できません") +
        '</span>' + action + '</div>';
    }).join("");

    area.querySelectorAll("[data-remove-member]").forEach(button => {
      button.addEventListener("click", async () => {
        const member = result.members.find(item => item.user_id === button.dataset.removeMember);
        if (!member || !confirm((member.email || "このメンバー") + "の家族グループ利用を解除しますか？")) return;

        button.disabled = true;
        try {
          await callFamilyManagement({ action: "remove", user_id: member.user_id });
          message.textContent = "家族グループから解除しました。";
          await loadFamilyMembers();
        } catch (error) {
          message.textContent = error.message;
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    area.innerHTML = "";
    message.textContent = error.message;
  }
}

async function inviteFamilyMember() {
  const input = $("familyInviteEmail");
  const button = $("familyInviteButton");
  const email = input.value.trim().toLowerCase();
  const message = $("familyMessage");

  if (!email || !input.validity.valid) {
    message.textContent = "有効なGoogleメールアドレスを入力してください。";
    return;
  }

  button.disabled = true;
  message.textContent = "招待を処理しています…";

  try {
    const result = await callFamilyManagement({ action: "invite", email });
    input.value = "";
    message.textContent = result.invitationSent
      ? email + " に招待メールを送りました。"
      : email + " は登録済みのため、家族グループに追加しました。アプリのリンクを共有してください。";
    await loadFamilyMembers();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function showMessage(message) {
  $("accountMessage").textContent = message;
}

function showLoggedOut() {
  currentUser = null;
  householdId = null;
  people = [];
  gifts = [];

  $("loginStatus").textContent = "ログインしていません";
  $("loginButton").hidden = false;
  $("logoutButton").hidden = true;
  $("account").hidden = false;
  $("mainApp").hidden = true;
  showMessage("Googleアカウントでログインしてください。");
}

async function login() {
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: REDIRECT_URL
    }
  });

  if (error) {
    alert("ログインを開始できませんでした：" + error.message);
  }
}

async function logout() {
  const { error } = await client.auth.signOut();

  if (error) {
    alert("ログアウトできませんでした：" + error.message);
    return;
  }

  showLoggedOut();
}

async function handleSession(session) {
  console.log("Present Memory セッション確認:", !!session, !!session?.user);

  if (!session?.user) {
    showLoggedOut();
    return;
  }

  currentUser = session.user;

  $("loginStatus").textContent =
    "ログイン中：" + (currentUser.email || "Googleアカウント");

  $("loginButton").hidden = true;
  $("logoutButton").hidden = false;

  try {
    const { data: membership, error } = await client
      .from("household_members")
      .select("household_id")
      .eq("user_id", currentUser.id)
      .eq("household_id", HOUSEHOLD_ID)
      .maybeSingle();

    if (error) throw error;

    if (!membership) {
      householdId = null;
      $("account").hidden = false;
      $("mainApp").hidden = true;
      showMessage("このGoogleアカウントはまだ家族グループに登録されていません。管理者に登録を依頼してください。");
      return;
    }

    householdId = membership.household_id;
    $("account").hidden = true;
    $("mainApp").hidden = false;
    showMessage("家族グループに接続しました。");

    await migrateLocalDataIfNeeded();
    await refreshData();

  } catch (error) {
    console.error(error);
    $("account").hidden = false;
    $("mainApp").hidden = true;
    showMessage("接続エラー：" + error.message);
  }
}

async function refreshData() {
  if (!householdId) return;

  const [peopleResult, giftsResult] = await Promise.all([
    client
      .from("people")
      .select("*")
      .eq("household_id", householdId)
      .order("created_at"),
    client
      .from("gifts")
      .select("*")
      .eq("household_id", householdId)
      .order("gift_date", { ascending: false })
  ]);

  if (peopleResult.error) throw peopleResult.error;
  if (giftsResult.error) throw giftsResult.error;

  people = (peopleResult.data || []).map(p => ({
    id: p.id,
    name: p.name
  }));

  gifts = await Promise.all((giftsResult.data || []).map(async g => {
    let photo = "";

    if (g.photo_path) {
      const { data, error } = await client.storage
        .from(BUCKET)
        .createSignedUrl(g.photo_path, 3600);

      if (!error && data) photo = data.signedUrl;
    }

    return {
      id: g.id,
      name: g.gift_name,
      giverId: g.giver_person_id,
      receiverId: g.person_id,
      date: g.gift_date || "",
      price: g.price || "",
      memo: g.comment || "",
      photo,
      photoPath: g.photo_path || ""
    };
  }));

  renderAll();
}

function renderAll() {
  $("giftCount").textContent = gifts.length;
  $("peopleCount").textContent = people.length;

  renderPeople();
  renderSelects();
  renderPersonFilter();
  renderGifts();
}

function renderPersonFilter() {
  const filter = $("personFilter");
  const selected = filter.value;

  filter.innerHTML =
    '<option value="">すべての人物</option>' +
    people.map(p =>
      `<option value="${escapeHTML(p.id)}">${escapeHTML(p.name)}</option>`
    ).join("");

  if (people.some(p => p.id === selected)) {
    filter.value = selected;
  }
}

function renderSelects() {
  const options = people.map(person =>
    `<option value="${escapeHTML(person.id)}">${escapeHTML(person.name)}</option>`
  ).join("");

  ["giver", "receiver"].forEach(id => {
    const select = $(id);
    const previous = select.value;

    select.innerHTML =
      '<option value="">選択してください</option>' + options;

    if (people.some(p => p.id === previous)) {
      select.value = previous;
    }
  });
}

function renderPeople() {
  const area = $("peopleList");

  if (!people.length) {
    area.innerHTML = '<p class="empty">人物がまだ登録されていません。</p>';
    return;
  }

  area.innerHTML = people.map(person => `
    <div class="person-card">
      <strong>${escapeHTML(person.name)}</strong>
      <button class="delete-button" data-delete-person="${escapeHTML(person.id)}">
        削除
      </button>
    </div>
  `).join("");

  area.querySelectorAll("[data-delete-person]").forEach(button => {
    button.addEventListener("click", async () => {
      const id = button.dataset.deletePerson;

      if (gifts.some(g => g.giverId === id || g.receiverId === id)) {
        alert("この人物はプレゼント履歴で使用中のため削除できません。");
        return;
      }

      if (!confirm("この人物を削除しますか？")) return;

      const { error } = await client
        .from("people")
        .delete()
        .eq("id", id)
        .eq("household_id", householdId);

      if (error) {
        alert("削除できませんでした：" + error.message);
        return;
      }

      await refreshData();
    });
  });
}

function compareGiftValues(a, b, key) {
  const valueFor = gift => {
    if (key === "date") return gift.date || "";
    if (key === "name") return gift.name || "";
    if (key === "giver") return personName(gift.giverId);
    if (key === "receiver") return personName(gift.receiverId);
    if (key === "price") return gift.price === "" || gift.price == null ? null : Number(gift.price);
    return "";
  };

  const left = valueFor(a);
  const right = valueFor(b);
  if (left == null || left === "" || right == null || right === "") return null;

  if (key === "price") return left - right;
  return String(left).localeCompare(String(right), "ja", {
    numeric: true,
    sensitivity: "base"
  });
}

function renderGifts() {
  const keyword = $("searchInput").value.trim().toLowerCase();
  const personId = $("personFilter").value;
  const relation = $("relationFilter").value;

  const filtered = gifts.filter(g => {
    const text = [
      g.name,
      g.memo,
      personName(g.giverId),
      personName(g.receiverId)
    ].join(" ").toLowerCase();

    if (!text.includes(keyword)) return false;
    if (personId && relation === "given" && g.giverId !== personId) return false;
    if (personId && relation === "received" && g.receiverId !== personId) return false;
    if (
      personId &&
      relation === "all" &&
      g.giverId !== personId &&
      g.receiverId !== personId
    ) return false;

    return true;
  });

  filtered.sort((a, b) => {
    const result = compareGiftValues(a, b, giftSort.key);
    if (result == null) {
      const valueFor = gift => {
        if (giftSort.key === "price") return gift.price;
        if (giftSort.key === "date") return gift.date;
        if (giftSort.key === "name") return gift.name;
        if (giftSort.key === "giver") return personName(gift.giverId);
        return personName(gift.receiverId);
      };
      const aValue = valueFor(a);
      const bValue = valueFor(b);
      const aEmpty = aValue == null || aValue === "";
      const bEmpty = bValue == null || bValue === "";
      return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
    }
    return giftSort.direction === "asc" ? result : -result;
  });

  const area = $("giftList");
  if (!filtered.length) {
    area.innerHTML = '<p class="empty">該当するプレゼント記録がありません。</p>';
    return;
  }

  const sortHeader = (key, label) => {
    const active = giftSort.key === key;
    const arrow = active ? (giftSort.direction === "asc" ? "▲" : "▼") : "↕";
    const sortLabel = active
      ? (giftSort.direction === "asc" ? "昇順" : "降順")
      : "並べ替え";
    return `<button class="sort-button" type="button" data-sort="${key}" aria-label="${label}で${sortLabel}" aria-pressed="${active}">${label}<span aria-hidden="true">${arrow}</span></button>`;
  };

  area.innerHTML = `
    <div class="gift-table-scroll" role="region" aria-label="プレゼント履歴一覧（横にスクロールできます）" tabindex="0">
      <table class="gift-table">
        <thead>
          <tr>
            <th scope="col" aria-sort="${giftSort.key === "date" ? (giftSort.direction === "asc" ? "ascending" : "descending") : "none"}">${sortHeader("date", "日付")}</th>
            <th scope="col" aria-sort="${giftSort.key === "name" ? (giftSort.direction === "asc" ? "ascending" : "descending") : "none"}">${sortHeader("name", "プレゼント名")}</th>
            <th scope="col" aria-sort="${giftSort.key === "giver" ? (giftSort.direction === "asc" ? "ascending" : "descending") : "none"}">${sortHeader("giver", "贈った人")}</th>
            <th scope="col" aria-sort="${giftSort.key === "receiver" ? (giftSort.direction === "asc" ? "ascending" : "descending") : "none"}">${sortHeader("receiver", "もらった人")}</th>
            <th scope="col" aria-sort="${giftSort.key === "price" ? (giftSort.direction === "asc" ? "ascending" : "descending") : "none"}">${sortHeader("price", "金額")}</th>
            <th scope="col">メモ</th>
            <th scope="col">写真・操作</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(g => `
            <tr>
              <td>${escapeHTML(g.date || "日付なし")}</td>
              <th scope="row">${escapeHTML(g.name)}</th>
              <td>${escapeHTML(personName(g.giverId))}</td>
              <td>${escapeHTML(personName(g.receiverId))}</td>
              <td class="gift-price">${g.price !== "" && g.price != null ? Number(g.price).toLocaleString("ja-JP") + "円" : "—"}</td>
              <td class="gift-memo">${g.memo ? escapeHTML(g.memo) : "—"}</td>
              <td class="gift-actions">
                ${g.photo ? `<a class="photo-link" href="${escapeHTML(g.photo)}" target="_blank" rel="noopener noreferrer">写真を見る</a>` : ""}
                <button class="table-action" data-edit="${escapeHTML(g.id)}">編集</button>
                <button class="table-action delete-button" data-delete="${escapeHTML(g.id)}">削除</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  area.querySelectorAll("[data-sort]").forEach(button => {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      if (giftSort.key === key) {
        giftSort.direction = giftSort.direction === "asc" ? "desc" : "asc";
      } else {
        giftSort = { key, direction: "asc" };
      }
      renderGifts();
    });
  });

  area.querySelectorAll("[data-delete]").forEach(button => {
    button.addEventListener("click", async () => {
      const gift = gifts.find(g => g.id === button.dataset.delete);
      if (!gift || !confirm("このプレゼント記録を削除しますか？")) return;

      const { error } = await client
        .from("gifts")
        .delete()
        .eq("id", gift.id)
        .eq("household_id", householdId);

      if (error) {
        alert("削除できませんでした：" + error.message);
        return;
      }

      if (gift.photoPath) {
        await client.storage.from(BUCKET).remove([gift.photoPath]);
      }

      await refreshData();
    });
  });

  area.querySelectorAll("[data-edit]").forEach(button => {
    button.addEventListener("click", () => {
      const gift = gifts.find(g => g.id === button.dataset.edit);
      if (!gift) return;

      editingGiftId = gift.id;
      $("giftName").value = gift.name || "";
      $("giver").value = gift.giverId || "";
      $("receiver").value = gift.receiverId || "";
      $("giftDate").value = gift.date || "";
      $("giftPrice").value = gift.price || "";
      $("giftMemo").value = gift.memo || "";
      $("giftPhoto").value = "";
      $("saveGift").textContent = "変更を保存";

      switchTab("add");
      window.scrollTo(0, 0);
    });
  });
}

async function uploadPhoto(file, giftId) {
  const path = `${householdId}/${giftId}.jpg`;

  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, file, {
      contentType: file.type || "image/jpeg",
      upsert: true
    });

  if (error) throw error;
  return path;
}

async function saveGift() {
  if (loading) return;

  const name = $("giftName").value.trim();

  if (!name) {
    alert("プレゼント名を入力してください。");
    return;
  }

  if (!$("giver").value || !$("receiver").value) {
    alert("贈った人ともらった人を選択してください。");
    return;
  }

  const file = $("giftPhoto").files[0];

  if (file && !file.type.startsWith("image/")) {
    alert("画像ファイルを選択してください。");
    return;
  }

  loading = true;
  $("saveGift").disabled = true;

  try {
    const oldGift = gifts.find(g => g.id === editingGiftId);
    const giftId = editingGiftId || makeId();
    let photoPath = oldGift?.photoPath || "";

    if (file) {
      photoPath = await uploadPhoto(file, giftId);
    }

    const record = {
      id: giftId,
      user_id: currentUser.id,
      household_id: householdId,
      gift_name: name,
      person_id: $("receiver").value,
      giver_person_id: $("giver").value,
      gift_date: $("giftDate").value || null,
      price: $("giftPrice").value ? Number($("giftPrice").value) : null,
      comment: $("giftMemo").value.trim(),
      photo_path: photoPath || null
    };

    let result;

    if (editingGiftId) {
      result = await client
        .from("gifts")
        .update(record)
        .eq("id", giftId)
        .eq("household_id", householdId);
    } else {
      result = await client.from("gifts").insert(record);
    }

    if (result.error) throw result.error;

    resetGiftForm();
    await refreshData();
    switchTab("gifts");
    alert("プレゼントを保存しました！");
  } catch (error) {
    console.error(error);
    alert("保存できませんでした：" + error.message);
  } finally {
    loading = false;
    $("saveGift").disabled = false;
  }
}

function resetGiftForm() {
  editingGiftId = null;
  $("giftName").value = "";
  $("giver").value = "";
  $("receiver").value = "";
  $("giftDate").value = new Date().toISOString().slice(0, 10);
  $("giftPrice").value = "";
  $("giftMemo").value = "";
  $("giftPhoto").value = "";
  $("saveGift").textContent = "プレゼントを保存";
}

async function addPerson() {
  const name = $("personName").value.trim();

  if (!name) {
    alert("名前を入力してください。");
    return;
  }

  if (people.some(p => p.name === name)) {
    alert("同じ名前がすでに登録されています。");
    return;
  }

  const { error } = await client.from("people").insert({
    id: makeId(),
    user_id: currentUser.id,
    household_id: householdId,
    name
  });

  if (error) {
    alert("人物を追加できませんでした：" + error.message);
    return;
  }

  $("personName").value = "";
  await refreshData();
  alert("人物を追加しました！");
}

function openLocalDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("PresentMemoryDB", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readLocalStore(database, storeName) {
  return new Promise((resolve, reject) => {
    if (!database.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }

    const tx = database.transaction(storeName, "readonly");
    const request = tx.objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function uploadLocalPhoto(dataUrl, giftId) {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;

  const blob = await (await fetch(dataUrl)).blob();
  const path = `${householdId}/${giftId}.jpg`;

  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, blob, {
      contentType: blob.type || "image/jpeg",
      upsert: true
    });

  if (error) throw error;
  return path;
}

async function migrateLocalDataIfNeeded() {
  const { count: peopleCount, error: peopleError } = await client
    .from("people")
    .select("*", { count: "exact", head: true })
    .eq("household_id", householdId);

  if (peopleError) throw peopleError;

  const { count: giftsCount, error: giftsError } = await client
    .from("gifts")
    .select("*", { count: "exact", head: true })
    .eq("household_id", householdId);

  if (giftsError) throw giftsError;

  if ((peopleCount || 0) + (giftsCount || 0) > 0) return;

  let database;

  try {
    database = await openLocalDB();
    const localPeople = await readLocalStore(database, "people");
    const localGifts = await readLocalStore(database, "gifts");

    if (!localPeople.length && !localGifts.length) return;

    const confirmed = confirm(
      `このiPhoneに以前のデータが見つかりました。\n人物 ${localPeople.length}件、プレゼント ${localGifts.length}件です。\n写真も含めて家族共有クラウドへ移行しますか？`
    );

    if (!confirmed) return;

    const idMap = new Map();

    for (const person of localPeople) {
      const newId = makeId();
      idMap.set(person.id, newId);

      const { error } = await client.from("people").insert({
        id: newId,
        user_id: currentUser.id,
        household_id: householdId,
        name: person.name
      });

      if (error) throw error;
    }

    for (const gift of localGifts) {
      const newGiftId = makeId();
      const photoPath = await uploadLocalPhoto(gift.photo, newGiftId);

      const { error } = await client.from("gifts").insert({
        id: newGiftId,
        user_id: currentUser.id,
        household_id: householdId,
        gift_name: gift.name,
        person_id: idMap.get(gift.receiverId) || null,
        giver_person_id: idMap.get(gift.giverId) || null,
        gift_date: gift.date || null,
        price: gift.price ? Number(gift.price) : null,
        comment: gift.memo || "",
        photo_path: photoPath
      });

      if (error) throw error;
    }

    alert("以前のデータをクラウドへ移行しました！");
  } catch (error) {
    console.error(error);
    alert("データ移行でエラーが発生しました：" + error.message);
    alert("元のiPhone内のデータは削除していません。");
  } finally {
    if (database) database.close();
  }
}

async function exportData() {
  try {
    const data = {
      app: "Present Memory",
      version: 2,
      exportedAt: new Date().toISOString(),
      people,
      gifts: gifts.map(g => ({
        ...g,
        photo: "",
        photoPath: g.photoPath
      }))
    };

    const blob = new Blob(
      [JSON.stringify(data, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "present-memory-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    alert("バックアップを作成できませんでした：" + error.message);
  }
}

async function importData() {
  alert("クラウド版の復元機能は、既存データを誤って上書きしないよう、次の段階で追加します。");
}

function startApp() {
  showLoggedOut();

  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => handleSession(session), 0);
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      showMessage("ログイン状態を確認できませんでした：" + error.message);
      return;
    }

    handleSession(data.session);
  });
}

function initializeApp() {
  document.querySelectorAll(".tab").forEach(button => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });

  $("searchInput").addEventListener("input", renderGifts);
  $("personFilter").addEventListener("change", renderGifts);
  $("relationFilter").addEventListener("change", renderGifts);

  $("loginButton").addEventListener("click", login);
  $("logoutButton").addEventListener("click", logout);
  $("saveGift").addEventListener("click", saveGift);
  $("addPerson").addEventListener("click", addPerson);
  $("exportData").addEventListener("click", exportData);
  $("importData").addEventListener("click", importData);
  $("familyInviteButton").addEventListener("click", inviteFamilyMember);

  startApp();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeApp);
} else {
  initializeApp();
}
