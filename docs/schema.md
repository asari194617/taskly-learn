# 教材スキーマと Atlas

MySQL 8.4 の InnoDB を使用します。文字列は UTF-8（utf8mb4）、公開 ID は大文字と小文字を区別する ASCII です。学習記録は Taskly Auth のユーザー ID（`sub`）に紐づけます。Learn の DB に解答本文、名前、メールアドレスは保存しません。

## 科目を増やす

| テーブル | 1 行の意味 | 一意性 |
| --- | --- | --- |
| `subjects` | 科目 | `id` と `position` がそれぞれ一意 |
| `units` | 科目内の単元 | `id` が一意、`(subject_id, position)` が一意 |
| `questions` | 単元内の問題。`required` は必修フラグ | `id` が一意、`(unit_id, position)` が一意 |
| `answers` | 一つの正解例 | 主キーは `(question_id, position)`。同じ問題の同一解答を重複登録できない |

科目、単元、問題、解答は順に 1 対多の外部キーで結びます。親の削除は依存行がある間拒否されます。親 ID と表示順の複合キーは親から子を取得する索引も兼ねます。並べ替えても ID は変えず、廃止した問題の ID を再利用しないでください。

解答は 500 字以内で、`position = 0` が模範解答、正の値が別解です。主キーで模範解答の重複を拒否し、全マイグレーション適用後に模範解答が欠けていないことを CI で検査します。別科目の追加は同じ 4 表への挿入で行えます。

`questions.format` は出題形式で、既定値は従来の英作文を表す `writing` です。`passage` は問題の前提となる文章です。`grammar` と `reading` は選択式で、表示順に並べた選択肢の文字列を `options` に入れます。正解の選択肢と同じ文字列を模範解答に登録してください。教科を問わず、選択式の問題に `general_choice = TRUE` を指定すると、画面は日本語の「選択問題」として表示し、誤答時に解説を表示します。`rewrite`、`composition`、`translation` は記述式です。

`units.vocabulary` は単元の重要語を表示順に並べた JSON 配列です。各項目の `term` に英語、`meaning` に日本語の意味、任意の `forms` に複数形や活用形を入れます。同じ英語を大文字・小文字だけ変えて重複登録しないでください。用語集がない単元は空配列か `NULL` を指定できます。

## 教科カードと図版

- 教科カードの色は `subjects.theme`（`teal` または `blue`）、教科選択のアイコンは `subjects.icon`（`book` または `activity`）で指定します。省略時は `teal` と `book` です。
- カードの背景イラストは `subjects.artwork`、演習の図版は `questions.figure_src` に[登録済みの図版識別子](../web/src/lib/lesson-diagrams.ts)を指定します。既存の教材や端末に保存された教材との互換性のため、識別子には `/lesson-media/step-first-order.webp` のような形式を使います。演習の図版には `questions.figure_alt` で内容が伝わる代替テキストを付けます。いずれも任意です。
- 図版は [Rust の描画コード](../web/wasm/diagrams/src/figures.rs)で定義し、WebAssembly で描画します。新しい図版を追加する場合は描画コード、識別子の登録、教材の SQL を同じ PR に含めます。明暗テーマとオフラインの両方で確認してください。
- 教科を追加する場合は、教科・単元・問題・模範解答を登録する SQL を追加します。既存の出題形式と表示設定を使う場合は、この教材データを通常のリリースで反映できます。

## アカウントと学習記録

- `question_progress` は利用者と問題の組ごとに、直近の正誤と累積正解数を保持します。復習対象は直近の解答が不正解の問題です。
- `question_daily` は同じ組と日本時間の日付ごとに解答数を保持します。日付は1970年1月1日からの日数です。同期した解答は、提出時点の日本時間の日付に加算します。直近の正誤には、最後に確定した採点結果を使います。採点確定時に両方の表を同じトランザクションで更新し、複数端末の解答を加算します。採点保留時は更新しません。
- `question_attempts` は利用者・問題・試行 ID（UUID v4）ごとに採点結果と採点方法、確定日時を上の更新と同じトランザクションで保存します。解答本文とそのハッシュは残しません。Web は同じ演習で通信失敗後に同じ解答を再送する場合のみ同じ `attemptId` を使い、解答を変えて送信した場合や復習開始時は新しく発行します。確定済みの試行では最初の採点結果と最新の学習履歴を返します。試行 ID のない旧クライアントの送信は従来どおり個別に数えます。
- オフライン解答は提出から7日間同期できます。採点レシートは確定から8日間保持し、再送で解答が重複計上されるのを防ぎます。保持期間を過ぎたレシートは古い順に少量ずつ削除します。試行の削除で学習履歴は消えません。
- `grading_cache` は正規化した記述式解答、問題文、解答候補、採点言語、AI モデルと指示をもとに、サーバーの秘密鍵で生成した照合キーと確定済みの正誤、日時を保存します。利用者 ID や解答本文を保存せず、判定を利用者間で共有します。30日を超えた判定は照合から除外し、新しい判定を保存する際に古い順に少量ずつ削除します。
- `learn_sessions` はセッション ID のハッシュ、暗号化した OAuth トークンとユーザー ID、有効期限を保持します。ログアウト時に該当するセッションを削除しても、学習記録は残ります。

## 変更を検証する

1. 適用済み SQL は変更せず、`migrations/` に既存の最大バージョンより大きい `YYYYMMDDHHMM_name.sql` を追加します。名前は英小文字、数字、アンダースコアを使います。
2. リポジトリのルートで次のコマンドを実行し、更新した `atlas.sum` を SQL とともに PR に含めます。Compose では `/migrations` が読み取り専用のため、チェックサムを更新するときだけ同じディレクトリを `/hash-input` に書き込み可能な状態でマウントします。

```bash
docker compose run --rm --no-deps -v "$PWD/migrations:/hash-input:rw" atlas \
  migrate hash --dir file:///hash-input
```

3. PR と同じ検証をローカルで行う場合は、Docker を起動して次のコマンドを実行します。

```bash
base=$(mktemp -d)
git archive origin/main migrations | tar -x -C "$base"
bash scripts/schema-plan.sh "$base/migrations" migrations "$base/plan.txt"
cat "$base/plan.txt"
```

初回で `origin/main` に `migrations/` がない場合は `git archive` の行を省きます。検証には一時 DB を使い、終了時にコンテナを破棄します。

## PR から本番まで

`Schema plan` では、過去の SQL の書き換えと途中への差し込みを拒否し（MySQL 移行での `202612280001` の `TEXT` 既定値構文の変更を除く）、Atlas でチェックサムを検証します。一時 DB に PR のベースを再現し、仮マージ後の SQL を `atlas migrate apply --dry-run` で確認してから同じ DB に適用します。計画は GitHub Actions の `atlas-plan` 成果物に 30 日間保存します。

通常の PR は検証結果と計画をコメントし、長い計画は成果物へリンクします。フォークと Dependabot では、既定ブランチ上の [workflow_run](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) が PR とコミットの一致を確認してから結果と計画へのリンクだけを投稿します。書き込み側でフォークのコードや成果物を読み込みません。

この計画が示すのはベースからの差分です。実際の本番 DB との手動変更による差分までは検出しません。本番用の権限は PR に渡さず、マージされた `main` のリリースで対象 DB の適用履歴に従って [Atlas の版管理マイグレーション](https://atlasgo.io/versioned/apply) を実行します。デプロイ結果は対象 PR に記録します。

MySQL の [DDL には暗黙のコミット](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html) があるため、適用は `--tx-mode none` を使用します。列削除などの非互換変更は先に依存コードを外し、バックアップの復元を検証してから別 PR にします。中断時は `atlas migrate status` で適用位置と実 DB を照合し、途中まで実行された SQL を確認してから復旧してください。

設計の参考にしたのは、[DB 設計と正規化の整理](https://zenn.dev/yuta0824/articles/61de26ebdc0e6c) と [メドレーの PR ベースの plan / apply 運用](https://developer.medley.jp/entry/2026/12/01/100000/) です。
