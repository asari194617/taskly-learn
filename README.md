# Taskly Learn

科学技術英語を練習できます。授業に沿った英作文7単元に加え、期末対策では構文・文法、英語への書き換え、短い技術英作文、技術英文の読解・和訳を扱います。全11単元の演習に、英単語の日本語の意味を選ぶ問題を2問ずつ組み込んでいます。単語問題を含め、オリジナルの必修55問と追加60問を収録しています。各問にヒントがあり、採点結果には模範解答を表示します。間違えた問題は正解するまで復習します。過去7日間の学習記録も確認できます。

制御工学IBでは、Python の基礎から時間応答、ボード線図、ナイキストの安定判別、磁気浮上系までを全12単元で練習できます。グラフやブロック線図を使った選択問題48問（必修36問、追加12問）に解説が付きます。

電磁気学ⅡBでは、電流と抵抗から磁気力、磁場の発生、電磁誘導、自己インダクタンスまでを全8単元で学べます。選択問題56問（必修40問、追加16問）に、考え方を紹介する短い説明とヒント、解答後の解説が付きます。

次の3教科には、それぞれ10単元・60問（必修40問、追加20問）があります。各単元の最初は図を読み取る問題です。解く前に考え方とヒントを確認でき、答え合わせでは式の立て方や結果の意味を振り返れます。

| 教科（長岡高専・2026年度シラバス） | 学習内容 |
| --- | --- |
| [電気回路ⅡB](https://syllabus.kosen-k.go.jp/Pages/PublicSyllabus?department_id=14&lang=ja&school_id=16&subject_id=0072&year=2023) | スイッチを入れた直後と十分時間がたった後を比べ、ラプラス変換で過渡応答を求めます。周期波のフーリエ級数から非周期波のフーリエ変換へ進み、回路の出力を考えます。 |
| [応用数学ⅠB](https://syllabus.kosen-k.go.jp/Pages/PublicSyllabus?department_id=14&lang=ja&school_id=16&subject_id=0085&year=2023) | 等高線と接平面から偏微分や極値の意味を学びます。二重積分では領域の切り方、積分順序、座標変換を選び、面積や体積を求めます。 |
| [物理学ⅠB](https://syllabus.kosen-k.go.jp/Pages/PublicSyllabus?department_id=14&lang=ja&school_id=16&subject_id=0091&year=2023) | 仕事とエネルギー、角運動量の保存条件を調べます。衝突や転がりを例に、重心の運動と重心まわりの運動に分けて考えます。 |

[学習を始める](https://learn.taskly.iy0306.com) ・ [API の概要](https://api.learn.taskly.iy0306.com/) ・ [貢献方法](CONTRIBUTING.md) ・ [脆弱性の報告](SECURITY.md)

## ログインと学習記録

科学技術英語では、単元の演習を始める前に英単語や表現に合う日本語の意味を選びます。間違えた語は、正しい訳を確認して解き直します。すべて正解すると演習に進みます。演習を中断した場合は、同じ科目の単元を開くと、記録に残っている不正解の問題から再開します。演習中は点線の付いた英語にフォーカスするかタップすると、日本語の意味が表示されます。

学習には **Taskly Auth でのログインが必要です**。「Taskly でログイン」を選んでください。同じ Taskly アカウントでログインすると、別の端末でも学習記録と復習対象を共有できます。

通信が途切れても、ログインして教材を読み込んだタブでは学習を続けられます。提出した解答は端末に一時保存され、接続が戻ると自動で採点されます。採点待ちの問題は次へ進めます。結果は学習記録に反映され、誤答は復習に追加されます。オフラインでの再読み込みは直近24時間以内にログインを確認したタブで利用できます。

旧版でブラウザに保存した学習記録は、アカウントに移行しません。共有端末では、学習後に右上のアカウントメニューから「ログアウト」を選んでください。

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

## 教材と採点

- Next.js の静的出力を Workers Static Assets に配備します。Worker は Go API でセッションを確認し、教材の取得と採点を中継します。[管理画面](docs/admin-ui.md)と管理 API は管理者だけが利用できます。本番では Taskly Auth のメールアドレスとユーザー ID の両方が管理者設定と一致する必要があります。学習画面と管理画面は端末の明暗設定に追従します。
- MySQL の科目、単元、問題、解答候補を外部キーで関連付けます。解答の表示順0が模範解答です。科目を追加すると科目切り替えが現れます。問題 ID は学習記録にも使うので再利用しないでください。
- 選択式は選んだ選択肢をサーバーで照合します。記述式は連続する空白と文末の句点やピリオドを整理し、解答候補と照合します。単語の重なりが少ない英語の言い換えを見逃すことがあります。
- 判定の余地があるときにだけ、問題文・解答候補・入力した英作文・和訳をさくらのAI Engineの `gpt-oss-120b` に送信します。さくら側の HTTP 408、429、5xx、通信障害やタイムアウト時は、残り時間と呼び出し枠の範囲で GPT-6 Luna Fast に1回切り替えます。 `SAKURA_AI_ENGINE_API_KEY` と `OPENAI_API_KEY` はサーバーに設定します。
- 同じ問題文と解答候補に対し、空白の連続や文末のピリオドを整理した解答が一致する場合は、30日以内に確定した AI の正誤判定を再利用します。採点結果を再利用した場合も、新しい解答は学習記録に加算します。
- モデルが正誤を判定できない場合や、採点結果を取得できない場合は保留し、記録に加算しません。提出した解答本文は採点できるまでブラウザに一時保存します。サーバーのデータベースには保存しません。ユーザー ID と問題 ID ごとに、直近の正誤、累計正解数、日本時間の日別解答回数を MySQL に記録します。

## ローカルで検証する

Node.js は `.nvmrc`、Go は `go.mod` の版を使います。Docker Compose を起動できる環境で、リポジトリのルートから次を実行します。Atlas がテスト用の MySQL にスキーマと教材を適用します。

```sh
docker compose up -d --wait db
docker compose run --rm atlas
export TEST_DATABASE_DSN='learn:learn_dev@tcp(127.0.0.1:13306)/learn?parseTime=true&charset=utf8mb4'
cd web
npm ci
npx playwright install chromium
COVERAGE=1 npm run build
DATABASE_DSN="$TEST_DATABASE_DSN" npm run test:e2e -- --headed
```

Playwright が静的サーバーと Go API をポート 3472、3473 で起動し、終了時に停止します。認証にはテスト専用の利用者を使い、ログイン、学習、管理画面の権限、ログアウトをブラウザで確認できます。本番の Taskly アカウントや AI の API キーは不要です。画面を開かずに実行する場合は末尾の `-- --headed` を省略します。

同じシェルで `web/` から次を実行すると、残りのチェックを確認できます。最後にローカルのコンテナを停止します。MySQL の `mysql-data` と旧 MariaDB の `data` ボリュームは保持されます。

```sh
npm run lint && npm run format:check && npm run typecheck
npm run test:unit && npm run test:integration
npm run build:storybook && npm run test:storybook
cd ..
gofmt -l cmd internal integration
go vet ./cmd/... ./internal/... ./integration/...
go build ./cmd/... ./internal/... ./integration/...
go test -race -skip Integration -cover ./cmd/... ./internal/... ./integration/...
go test -count=1 -race -run Integration -coverpkg=./internal/api,./internal/store,./internal/identity ./cmd/... ./internal/... ./integration/...
docker compose down
```

PR ごとに各区分で80%以上を要求します。Go はステートメント、E2E はブラウザ実行行、Web と Storybook は行・文・関数・分岐を測定します。ライト・ダークの各配色で全ストーリーの実行と axe 検査の合格も必須です。E2E 用ビルドは計測用ソースマップを含むため、配信用には再ビルドします。

[スキーマの変更](docs/schema.md) ・ [本番デプロイ](docs/deploy.md) ・ [監視](docs/observability.md) ・ [ホストの構成と復旧](deploy/README.md)
