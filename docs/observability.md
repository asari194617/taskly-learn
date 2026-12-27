# Taskly Learn API の監視

各連携は個別に設定でき、空欄の場合は送信しません。環境変数の値は配備先で管理します。実際の秘密値や採点リクエストを Issue、PR、ログに貼り付けないでください。

| 環境変数 | 設定 |
| --- | --- |
| `APP_ENV` | `production`、`qa`、`staging`。その他は `development` として集計 |
| `LEARN_REVISION` | 配備時に設定する40桁のコミット SHA。Sentry のリリースに使用 |
| `SENTRY_DSN` | API 用プロジェクトの DSN |
| `DD_DOGSTATSD_URL` | `unix:///var/run/datadog/dsd.socket`。ホストのソケットディレクトリをコンテナにマウントし、実行ユーザーに接続権限を付与 |
| `DISCORD_WEBHOOK_URL` | 運用通知用の Discord Webhook。末尾に `/github` が付いた GitHub 通知用 URL は使用不可 |

## Datadog で確認する項目

[DogStatsD](https://docs.datadoghq.com/extend/dogstatsd/datagram_shell/) に件数 `taskly.learn.events` と処理時間の分布 `taskly.learn.duration_ms` を送ります。タグは `service:taskly-learn`、`env`、`event` です。

| 確認する項目 | event |
| --- | --- |
| 教材取得・採点・死活監視の件数と処理時間 | `http.catalog.ok`、`http.check.ok`、`http.health.ok` と各 `.error` |
| レート制限に達した回数 | `http.rate_limited`、`grading.rate_limited` |
| 模範解答・別解・明白な誤答による判定数 | `grading.exact`、`grading.alternative`、`grading.reject` |
| AI 判定数と判定保留数 | `grading.ai`、`grading.unavailable` |

例えば `sum:taskly.learn.events{service:taskly-learn,env:production} by {event}.as_count()` でイベントの推移を確認します。1回の解答で HTTP と採点の両方のイベントが記録されるため、解答数には採点イベントだけを使います。HTTP の失敗数には不正入力も含まれます。サーバー障害の切り分けには Sentry を併用してください。

Agent の停止や混雑時には計測値が欠落することがあります。送信待ちの上限は64件です。`DogStatsD delivery failed` が出る場合はマウント先とソケットの権限を確認します。Agent の復旧後は次のイベントから再開します。

## 障害の切り分け

[Sentry](https://docs.sentry.io/platforms/go/usage/) は `service:taskly-learn` と環境で絞り込みます。障害種別ごとに集約し、生の例外、リクエスト、学習者の解答、IP、問題文は添付しません。

| 障害種別 | 最初に確認する項目 |
| --- | --- |
| `health_failed` | MariaDB の稼働、接続数、API からの疎通 |
| `catalog_failed`、`lookup_failed` | 直近の Atlas 適用結果、DB 接続、教材の整合性 |
| `grading_unavailable` | Cohere、DeepInfra、OpenAI の利用可否、タイムアウト、API キーの設定有無 |
| `internal_error` | 直前のリリースと API の稼働状態 |

`APP_ENV=production` のときだけ [Discord Embed](https://docs.discord.com/developers/resources/webhook) を非同期で送ります。同一プロセス・同一障害種別につき5分に1回までです。通知エラー時は再送せず、HTTP ステータスまたは固定の警告文をログに残します。API 自体が停止すると通知できないため、外部からの死活監視も併用してください。

`go test -race ./internal/observe` でローカルの HTTP サーバーと Unix ソケットを使って送信形式、機密情報の除外、通知抑制、終了処理を検証できます。実際の通知先には送信しません。

## ブラウザの監視

配備時に公開 DSN があれば Sentry に例外の分類と発生位置を送信します。Datadog RUM 用の公開設定があればページの表示性能と教材取得・採点 API の応答時間を計測します。リプレイや操作の自動収集は無効です。公開設定の名前は[配備手順](deploy.md)を参照してください。
