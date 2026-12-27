# 管理画面

`/admin` は教材、判定件数、AI の設定、API のバージョンを確認する読み取り専用の画面です。判定件数は応答した API サーバーの起動時からの累計です。AI の「設定済み」は API キーが登録されていることを示します。モデルへの疎通確認は行いません。

## 配信とアクセス

[配備手順](deploy.md)の Secret を設定し、Cloudflare Access で `/admin` とその静的出力、および `/api/admin` を保護します。許可対象のメールアドレスや鍵は公開ファイルに記載しないでください。

Next.js が生成する `out/admin.html` には集計データを含めません。初回表示と「更新」操作で同一オリジンの `GET /api/admin` を呼びます。Worker が Access の署名、宛先、利用者を確認し、Go API への中継時に専用の認証情報を付けます。セッションが切れた場合は画面を再読み込みしてください。「ログアウト」は Access のログアウト先に移動します。

## 実装と確認

[Spindle の原則](https://spindle.ameba.design/principles/)に沿って「更新」を主操作にし、権限不足や通信障害を文章で伝えます。設定状況はアイコンと文字で示します。[Spindle UI](https://github.com/openameba/spindle/tree/main/packages/spindle-ui) の Button、LinkButton、Table と対応する CSS を個別に読み込みます。[Spindle Tokens](https://github.com/openameba/spindle/tree/main/packages/spindle-tokens) で書体と画面幅別の余白を指定し、公式カラーパレットを OS の明暗設定に合わせて切り替えます。アイコンには Lucide を使います。

`web/` で `npm ci` 後、`npm run storybook` の「Admin / 運用状況」で通常・空・取得中・失敗時を確認できます。`npm run test:storybook` で両テーマの操作とアクセシビリティを、`npm run test:integration` で取得処理を検証します。本番では未認証のアクセスが保護されることと、認証後の集計表示、更新、ログアウトを確認してください。
