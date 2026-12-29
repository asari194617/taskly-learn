# 本番デプロイ

[Deploy production](../.github/workflows/deploy.yml) は保護した `main` へのマージで起動します。実行中の配備は中断せず、リリース公開前と Workers 配信前に最新の `main` と対象 SHA を照合します。複数のマージが続く場合、先行する変更も最新の SHA に含まれます。

## 公開先

- 学習画面は `https://learn.taskly.iy0306.com`、管理画面は同じホストの `/admin` で配信します。
- 教材の取得は `GET https://api.learn.taskly.iy0306.com/api/catalog`、採点は同じ API ホストで `POST /api/check` を使います。監視用に `GET /healthz` を使用できます。
- `/login` から Taskly Auth の認可コードフロー（PKCE S256）を開始します。公開クライアント `taskly-learn`、スコープ `taskly:login`、リダイレクト URI `https://learn.taskly.iy0306.com/auth/callback`、再開 URI `https://learn.taskly.iy0306.com/auth/start?restart=1` を登録します。
- Learn のセッション Cookie は Secure、HttpOnly、SameSite=Lax で学習画面と API ホストに送ります。セッションは最長30日です。Worker は必要な Cookie のみを中継し、API は Taskly Auth で利用者を確認します。ログアウトは同一オリジンの POST で行います。
- API ホストは学習画面のオリジンだけに認証情報付き CORS を許可します。採点時に `X-Learn-Account` とセッションの利用者を照合し、別アカウントに切り替わっていた場合は記録を拒否します。管理画面は同一オリジンの管理 API を呼びます。

## 初回設定

[ホストの初期設定](../deploy/README.md)を済ませ、GitHub の `production` 環境は `main` だけに配備を許可します。Cloudflare のトークンには対象アカウントの Worker とカスタムドメインの配備に必要な権限を付与します。

| 登録場所 | 名前 | 内容 |
| --- | --- | --- |
| production の Secret | `CLOUDFLARE_API_TOKEN` | Cloudflare CLI 用 API トークン |
| production の Variable | `CLOUDFLARE_ACCOUNT_ID` | 対象アカウント |
| production の Secret | `LEARN_ORIGIN_TOKEN` | API ホストと共有するランダムな値。Workers の Secret として配信 |
| ホストの `private/api.env` | `LEARN_SESSION_KEY` | セッション暗号化用の鍵。インストール時に生成 |
| ホストの `private/api.env` | `LEARN_ADMIN_EMAIL`、`LEARN_ADMIN_SUB` | 管理者の確認済みメールアドレスと Taskly ユーザー ID |
| ホストの `private/api.env` | `SAKURA_AI_ENGINE_API_KEY`、`OPENAI_API_KEY` | 採点の優先プロバイダーと切り替え先のAPIキー |
| production の Variable | `NEXT_PUBLIC_SENTRY_DSN` | ブラウザ用の公開 DSN |
| production の Variable | `NEXT_PUBLIC_DD_APPLICATION_ID`、`NEXT_PUBLIC_DD_CLIENT_TOKEN`、`NEXT_PUBLIC_DD_SITE` | ブラウザ用の Datadog RUM 設定 |
| リポジトリの Secret | `DISCORD_WEBHOOK_URL` | 本番障害通知用の Discord Webhook。API の[監視設定](observability.md)と同じ形式で、末尾に `/github` やクエリを付けない |

`NEXT_PUBLIC_` が付く値はビルドしたファイルから読み取れます。監視用の秘密鍵、採点の API キー、DB パスワードは配備先ホストで管理します。[監視の設定](observability.md)も参照してください。

## 配備の流れ

1. `api` ジョブが Go の Linux amd64 バイナリ、バージョン付き SQL、`atlas.sum` をまとめます。公開リリース `learn-<SHA>` にアーカイブと SHA-256 を添付します。公開リリースに秘密や授業資料の原本を含めないでください。
2. 本番ホストの `taskly-learn.timer` がリリースを取得し、最新のコミット、タグ、配布元、アーカイブのダイジェストを確認します。ホスト側で Atlas の適用を終えてから API を切り替えます。Actions に本番の SSH 鍵や DB 接続情報は不要です。
3. Actions は約12分を上限に `/learn/healthz` を確認します。DB と疎通でき、稼働中の `X-Learn-Revision` と配備完了後の `X-Learn-Deployed-Revision` が両方とも対象 SHA と一致する応答を2回連続で確認すると Web 配信に進みます。旧 API の停止や `current` の更新が完了しなければ Web 配信は停止します。PR に報告する Atlas の適用確認はこの完了記録を根拠とし、差分なしも含みます。SQL の個々の実行結果はホストのログで確認できます。
4. `web` ジョブは Next.js と Worker の成果物を API と同じ SHA のリリースに保管します。先に新旧の静的ファイルを両方の Worker バージョンに載せ、旧画面を100%配信したまま新版を0%で検証します。新版を10%、50%、100%の順に増やし、各段階でログイン HTML、noindex、両版の JavaScript と画面遷移データ、認証、API 死活、採点のプリフライトを確認します。検査に失敗した場合は旧画面に配信を戻します。現在と直近3回分のビルドを配信し、開いたタブは読み込んだ版の画面遷移データを取得します。初回だけ直前に成功した本番配備のソースから移行用の旧画面をビルドします。
5. API と Workers の配備が完了した場合だけ、`production` ジョブが GitHub の本番配備履歴に対象 SHA を記録します。初回移行時に旧画面のリビジョンを取得できない場合も、この履歴で直近の Web 配備の成功を確認します。
6. `report` ジョブが対象 PR に結果とログへのリンクを追加します。API または Workers の配備に失敗した場合だけ Discord に通知します。キャンセルやスキップだけの場合は通知しません。

新しいコミットが `main` に入り、古い版の配備を中止した場合は、PR と実行サマリーに `superseded` と記録します。判定したジョブは正常終了し、未実行の配備処理と `production` ジョブはスキップされます。ワークフロー全体は成功と表示されますが、本番配備履歴にこの版は追加されず、Discord にも通知しません。

API の配備待ちでは別の版が正常に稼働し、配備完了も確認できる場合に限ってこの判定を行います。Workers の段階配信中は先に旧版へ配信を戻します。ビルド失敗、API の異常、Workers のロールバック失敗は、その後に `main` が更新されても失敗として扱い、通知します。

## 障害時

- API の配備を確認できない場合、ホストで `sudo journalctl -u taskly-learn.service -n 100` を確認します。DB に一部だけ反映された変更がある場合は、再試行の前に反映済みの内容を確認してください。
- Workers 配信で失敗した場合は、先に API の更新が完了している可能性があります。既存の画面との互換性を保てるよう、列の追加と削除は段階的に行います。
- 一時的な障害の復旧後は、最新の `main` に対応する Actions の失敗ジョブを再実行できます。既存の API 成果物を照合し、配布済みの Web 成果物を再利用します。
- Workers の再実行時は、1つのバージョンが100%の配信を受け持つことを確認します。配信が分割されたままの場合は処理が停止するため、Cloudflare の Deployments で互換アセットを含む旧画面の版を100%に戻してから再実行します。対象の SHA がすでに100%配信されている場合も、公開済みの成果物を検証し、トリガー設定を再適用します。
- 恒久的な修正は PR で行い、適用済み SQL は編集せず新たなマイグレーションを追加します。
