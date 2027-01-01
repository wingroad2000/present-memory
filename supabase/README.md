# 家族ログイン管理のデプロイ

この機能は、Supabase Edge Function `manage-household-members` を使います。管理者のメールアドレスは公開リポジトリに保存しません。

## Supabase側で行う設定

1. Supabase CLIでこのリポジトリのEdge Functionをデプロイします。
2. Edge FunctionのSecret `HOUSEHOLD_ADMIN_EMAILS` に、管理者のGoogleログイン用メールアドレスを設定します。複数人ならカンマ区切りです。
3. SupabaseのAuthentication > URL Configurationで、`https://wingroad2000.github.io/present-memory/` がRedirect URLの許可リストに入っていることを確認します。

Supabaseが自動提供する `SUPABASE_URL` と `SUPABASE_SERVICE_ROLE_KEY` を使用します。Service Role KeyをブラウザーやGitHubに保存しないでください。

## 動作

管理者だけがメンバー一覧・メール招待・メンバー解除を実行できます。登録済みSupabaseアカウントは家族に追加し、未登録アカウントにはSupabase Authの招待メールを送信します。解除は家族グループのメンバーシップだけを削除します。
