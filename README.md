# Taskly Learn

科学技術英語の英作文を練習できます。授業の7単元に合わせたオリジナルの必修28問、追加41問を収録しています。各問にヒント、模範解答、別解と解説があります。間違えた問題だけの復習と、過去7日間の学習記録にも対応します。

[学習を始める](https://learn.taskly.iy0306.com) ・ [教材 API](https://api.learn.taskly.iy0306.com/api/catalog) ・ [貢献方法](CONTRIBUTING.md) ・ [脆弱性の報告](SECURITY.md)

![科学技術英語の単元一覧](screenshots/course.png)

## コンポーネントから始める

Node.js は `.nvmrc` の版を使用します。画面の変更は `web/src/components` に部品とストーリーを追加してから進めます。

```sh
cd web
npm ci
npx playwright install chromium
npm run storybook
```

[Storybook](http://localhost:6006) で状態、操作、アクセシビリティを確認できます。

## ローカルで学習する

リポジトリのルートで次を実行します。MariaDB に Atlas が初期データを投入します。

```sh
LEARN_API_PORT=3473 docker compose up -d --build --wait
cd web
npm ci
npm run build
node tests/e2e/serve.mjs
```

[学習画面](http://127.0.0.1:3472) を開きます。確認後はサーバーを停止し、ルートで `docker compose down` を実行します。MariaDB のボリュームは保持されます。

## 教材と採点

- Next.js の静的出力を Workers Static Assets に配備します。Worker が教材取得と採点を Go API に中継します。[管理画面](docs/admin-ui.md)と管理 API は Cloudflare Access で保護します。学習画面と管理画面は端末の明暗設定に追従します。
- MariaDB の科目、単元、問題、解答候補を外部キーで関連付けます。解答の表示順0が模範解答です。科目を追加すると科目切り替えが現れます。問題 ID はブラウザ内の記録にも使うので再利用しないでください。
- 連続する空白と文末のピリオドを正規化し、全候補と照合します。明白な非解答を除きます。単語の重なりが少ない言い換えを見逃すことがあります。
- 判定の余地があるときにだけ、問題文・解答候補・入力した英文を選択したモデルに送信します。40文字以内の短い言い換えは Cohere の Tiny Aya Global、100文字以内の一般的な構文の違いは DeepInfra の Qwen3 30B-A3B、101文字以上の長文や数量・否定などを含む複雑な解答は GPT-6 Luna の Fast mode で判定します。`COHERE_API_KEY`、`DEEPINFRA_API_KEY`、`OPENAI_API_KEY` はサーバーだけに設定します。
- 短文・構文用のキーがない場合は、利用できるモデルを選びます。DeepInfra が残高不足（HTTP 402）で推論を拒否した場合に限り、同じ解答を GPT に送り、10分間 DeepInfra を休止します。タイムアウトや正誤不明の場合は保留し、記録に加算しません。アプリは解答本文を保存せず、問題ごとの正誤・解答回数と日付をブラウザに保存します。

## 検証

Go の版は `go.mod` を参照してください。E2E が API と静的サーバーを起動するため、手動サーバーを停止しポート3472、3473を空けておきます。

```sh
docker compose up -d --wait db
docker compose run --rm atlas
export TEST_DATABASE_DSN='learn:learn_dev@tcp(127.0.0.1:13306)/learn?parseTime=true&charset=utf8mb4'
gofmt -l cmd internal integration
go vet ./cmd/... ./internal/... ./integration/...
go test -race -skip Integration -cover ./cmd/... ./internal/...
go test -race -run Integration -coverpkg=./internal/api,./internal/store ./internal/... ./integration/...
cd web
npm run lint && npm run format:check && npm run typecheck
npm run test:unit && npm run test:integration
npm run build:storybook && npm run test:storybook
COVERAGE=1 npm run build
DATABASE_DSN="$TEST_DATABASE_DSN" npm run test:e2e
```

PR ごとに各区分で80%以上を要求します。Go はステートメント、E2E はブラウザ実行行、Web と Storybook は行・文・関数・分岐を測定します。全ストーリーの実行と axe 検査の合格も必須です。E2E 用ビルドは計測用ソースマップを含むため、配信用には再ビルドします。

[スキーマの変更](docs/schema.md) ・ [本番デプロイ](docs/deploy.md) ・ [監視](docs/observability.md) ・ [ホストの構成と復旧](deploy/README.md)
