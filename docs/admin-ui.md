# 管理画面

`/admin` は教材、判定件数、AI の設定、API のバージョンを確認する読み取り専用の画面です。判定件数は応答した API サーバーの起動時からの累計です。AI の「設定済み」は API キーが登録されていることを示します。モデルへの疎通確認は行いません。

## アクセスと権限

学習者も管理者も Taskly Auth でログインします。管理者は学習画面右上のアカウントメニューから「管理画面」を開けます。ログイン前に `/admin` を開いた場合は、ログイン後に管理画面に戻ります。権限がない場合は「学習画面に戻る」または「アカウントを変更」を選べます。

本番では [API ホスト](../deploy/README.md) に、管理者のメールアドレスを `LEARN_ADMIN_EMAIL`、同じアカウントの数値ユーザー ID を `LEARN_ADMIN_SUB` として設定します。**どちらも必須**です。Go API は Taskly Auth が返すメールアドレスとユーザー ID の両方を照合します。実際の値やセッション鍵を公開ファイルに含めないでください。

Worker は管理画面の配信前に Go API でセッションと管理者権限を確認します。Next.js の静的出力 `out/admin.html` に集計データは含まれません。初回表示、「更新」操作、画面復帰時に同一オリジンの `GET /api/admin` を呼び、Go API が再度権限を確認します。画面を非表示にするか、認証や権限の確認に失敗すると、表示していた集計を破棄します。

「ログアウト」は `POST /auth/logout` でこの端末の Learn セッションを終了します。学習記録はアカウントに残ります。

## 実装と確認

[Spindle の原則](https://spindle.ameba.design/principles/)に沿って「更新」を主操作にし、権限不足や通信障害を文章で伝えます。設定状況はアイコンと文字で示します。[Spindle UI](https://github.com/openameba/spindle/tree/main/packages/spindle-ui) の Button、LinkButton、Table と対応する CSS を個別に読み込みます。[Spindle Tokens](https://github.com/openameba/spindle/tree/main/packages/spindle-tokens) で書体と画面幅別の余白を指定し、公式カラーパレットを OS の明暗設定に合わせて切り替えます。アイコンには Lucide を使います。

`web/` で `npm ci` 後、`npm run storybook` の「Admin / 運用状況」で通常・空・取得中・失敗時を確認できます。`npm run test:storybook` で両テーマの操作とアクセシビリティを、`npm run test:integration` で取得処理を検証します。[ローカルの E2E](../README.md#ローカルで検証する) では、未ログイン時の誘導、一般利用者のアクセス拒否、管理者の集計表示、更新、ログアウトを確認できます。
