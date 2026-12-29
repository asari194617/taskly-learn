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
| 学習画面の概要・教材取得・採点・管理画面 | `http.overview.ok`、`http.catalog.ok`、`http.check.ok`、`http.admin.ok` と各 `.error` |
| 死活監視・配備後の教材確認 | `http.health.ok`、`http.ready.ok` と各 `.error` |
| ログイン開始・認証コールバック・ログアウト・セッション確認 | `http.start.ok`、`http.callback.ok`、`http.logout.ok`、`http.session.ok` と各 `.error` |
| レート制限に達した回数 | `http.rate_limited`、`grading.rate_limited` |
| 模範解答・別解・明白な誤答による判定数 | `grading.exact`、`grading.alternative`、`grading.reject` |
| AI 判定数と判定保留数 | `grading.ai`、`grading.unavailable` |

例えば `sum:taskly.learn.events{service:taskly-learn,env:production} by {event}.as_count()` でイベントの推移を確認します。1回の解答で HTTP と採点の両方のイベントが記録されるため、解答数には採点イベントだけを使います。HTTP の失敗数には不正入力や未認証のアクセスも含まれます。

サーバー障害の件数は `sum:taskly.learn.failures{service:taskly-learn,env:production} by {event}.as_count()` で確認します。`event` は下表の障害種別です。例えば採点後に進捗の保存が失敗すると、採点方法に対応するイベントと `http.check.error` が記録され、障害件数の `record_failed` が増えます。Discord の通知抑制中も件数を集計します。

Agent の停止や混雑時には計測値が欠落することがあります。送信待ちの上限は64件です。`DogStatsD delivery failed` が出る場合はマウント先とソケットの権限を確認します。Agent の復旧後は次のイベントから再開します。

## 障害の切り分け

[Sentry](https://docs.sentry.io/platforms/go/usage/) は `service:taskly-learn` と環境で絞り込みます。障害種別ごとに集約し、生の例外、リクエスト、学習者の解答、IP、問題文は添付しません。監視先にはアカウント ID、氏名、認証コード、Cookie、トークンも送りません。

| 障害種別 | 最初に確認する項目 |
| --- | --- |
| `health_failed` | MySQL の稼働、接続数、API からの疎通 |
| `identity_failed` | 認証サービスの稼働状況、接続設定、タイムアウト、セッションテーブルへの読み書き |
| `progress_failed` | 進捗テーブルへの読み取り権限と DB の応答時間 |
| `record_failed` | 進捗テーブルへの書き込み権限、ロック待ち、ストレージ容量 |
| `catalog_failed`、`lookup_failed` | 直近の Atlas 適用結果、DB 接続、教材の整合性 |
| `grading_unavailable` | さくらのAI Engine と OpenAI の利用可否、タイムアウト、API キーの設定状況 |
| `internal_error` | 直前のリリースと API の稼働状態 |

認証コールバックとログアウトでも、認証サービスの障害やセッションの保存・削除失敗を `identity_failed` としてリクエストごとに最大1件記録します。利用者のキャンセルや通常の認証拒否は障害として通知しません。既存セッションの認証拒否後にセッション削除やトークン失効が失敗した場合は、401 応答を維持したまま障害を記録します。トークンの失効処理や期限切れセッションの削除に失敗した場合は、画面遷移が成功していても障害として記録します。

`APP_ENV=production` のときだけ [Discord Embed](https://docs.discord.com/developers/resources/webhook) を非同期で送ります。同一プロセス・同一障害種別につき5分に1回までです。通知エラー時は再送せず、HTTP ステータスまたは固定の警告文をログに残します。API 自体が停止すると通知できないため、外部からの死活監視も併用してください。

`go test -race ./internal/observe` でローカルの HTTP サーバーと Unix ソケットを使って送信形式、機密情報の除外、通知抑制、終了処理を検証できます。実際の通知先には送信しません。

## 画面配信の障害

Workers のログ `Taskly Learn page temporarily unavailable` には、失敗箇所（`session check` または `static assets`）と取得できた HTTP ステータスを記録します。画面の読み取り中に一時的な通信・ゲートウェイ障害が発生した場合は、300ms、1秒、2.5秒の間隔で最大3回再試行します。セッション照会の制限時間は全試行で11秒です。503 が残る場合、ブラウザで同じページを2秒後に一度だけ開き直します。採点の送信と OAuth コールバックは1回ずつ中継します。

## ブラウザの監視

配備時に公開 DSN があれば Sentry に例外の分類と発生位置を送信します。Datadog RUM 用の公開設定があればページの表示性能と、学習画面の概要・教材取得・採点 API の応答時間を計測します。リプレイや操作の自動収集は無効です。公開設定の名前は[配備手順](deploy.md)を参照してください。
