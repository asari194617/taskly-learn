# Taskly Learn の API 配備

GitHub Actions が公開した Linux amd64 バイナリと Atlas のマイグレーションを配備する。フロントエンドの設定と公開手順は [CD](../docs/deploy.md) を参照。

## 初期設定

Linux amd64、systemd、Docker Compose v2.33.1 以降、curl 7.84 以降、git、jq、openssl、flock、GNU tar を使用する。Nginx ゲートウェイは `127.0.0.1:3073`、2つの API は `127.0.0.1:3072` と `127.0.0.1:3075` で待ち受ける。Taskly Dagu は `127.0.0.1:3074` を使用する。Taskly の MySQL 8.4 上に専用の `learn` データベースとユーザーを用意する。Learn は既存の Docker ネットワークから MySQL に接続する。

1. レビュー済みの `compose.production.yaml` と `deploy/` をホストへ送り、親ディレクトリで `sudo bash deploy/install.sh production` を実行する。QA は引数を `qa` にする。設定は `/srv/taskly-learn` に配置される。再実行時もセッション鍵と DB の接続情報を保持する。初回はインストール前に `sudo deploy/provision-mysql.sh <MySQLコンテナ名> <ネットワーク名>` を実行する。本番は `infra-db-1 infra_default`、QA は `taskly-auth-qa-db-1 taskly-auth-qa_default` を指定する。ホスト用スクリプト、Compose、systemd の更新はインストール手順を再実行する。
2. 管理者権限で `/srv/taskly-learn/private/api.env` を編集する。**本番ではタイマーを有効にする前に `LEARN_ADMIN_EMAIL` と `LEARN_ADMIN_SUB` の値を設定する。** Taskly Auth で確認済みの管理者アドレスを使い、`LEARN_ADMIN_SUB` にその利用者の数値 ID も設定する。採点用の `SAKURA_AI_ENGINE_API_KEY` と、切り替え先の `OPENAI_API_KEY` もここに設定する。Sentry と Discord の値も同じファイルで管理する。Datadog の送信先はホストの `/var/run/datadog/dsd.socket`。
3. ホストで生成された `LEARN_ORIGIN_TOKEN` を GitHub の production 環境の同名の Secret に登録する。`LEARN_SESSION_KEY` はセッションの暗号化用にホストで生成する 64 桁の 16 進数であり、Worker や GitHub に渡さない。紛失や変更により既存セッションが使えなくなるため、ホストの秘密情報と一緒に安全に保管する。標準出力、ログ、コマンド引数に値を残さない。
4. 本番では `api.taskly.iy0306.com` の TLS 用 server ブロックだけに `include /srv/taskly-learn/deploy/nginx.conf;` を追加する。元設定を退避し、`sudo nginx -t` が成功したら `sudo systemctl reload nginx` を実行する。
5. 本番に限り `sudo systemctl enable --now taskly-learn.timer` を実行する。`sudo journalctl -u taskly-learn.service` と `curl -fsSi https://api.taskly.iy0306.com/learn/healthz` で、main の SHA と `X-Learn-Revision`、`X-Learn-Deployed-Revision` がすべて一致することを確認する。
6. 初回配備が完了したら、[定期バックアップ](#定期バックアップ)を検証して本番のタイマーを有効にする。

## MariaDB から共用 MySQL への切り替え

1. MySQL 対応版の API を既存の MariaDB 構成で配備する。本番は配備とバックアップのタイマーを停止し、実行中のサービスが終了したことを確認する。旧 Compose、`deploy/`、`private/api.env` は管理者専用のディレクトリへ退避する。
2. 初期設定の手順1で MySQL をプロビジョニングし、ホスト用ファイルを更新する。既存の API が MariaDB で稼働している間に、管理者として次を実行する。

   ```bash
   cd /srv/taskly-learn
   export LEARN_REVISION=$(cat current)
   source deploy/database.sh
   compose run --rm -T --no-deps atlas
   grant_api_writes
   ```

   Atlas は現リリースのスキーマと履歴を MySQL 上に再作成する。`202612280001` の `TEXT` 既定値の構文を MySQL 対応にしたため、MariaDB 側の履歴は旧 DB と移行時ダンプに保全する。
3. Learn の両 API スロットを停止し、レビュー済みの `deploy/copy-mariadb.sh` を root で実行する。スクリプトは元 DB の全体ダンプを保存し、外部キーを有効にしたまま教材、学習記録、採点結果とセッションを1トランザクションでコピーする。両側で各テーブルの件数を確認してから MySQL の API を起動する。
4. `source deploy/gateway.sh` の後、`compose up -d --no-deps --wait "$(read_slot)"` で稼働スロットを再作成する。ゲートウェイと公開ヘルスチェック、教材、採点とセッション、定期バックアップを確認する。本番は両タイマーを再開し、旧 MariaDB コンテナは停止してデータとダンプを保全する。
5. 切り替えが失敗し、MySQL 側への書き込みが始まっていなければ、旧 Compose と設定を戻し、元の MariaDB で API を起動する。MySQL 側への書き込みが始まっている場合は先に MySQL 側をバックアップし、その更新の取り込みなしに旧 DB を再開しない。

## Taskly Auth への切り替え

- Auth 側でクライアント `taskly-learn`、スコープ `taskly:login`、コールバック `https://learn.taskly.iy0306.com/auth/callback` が使用できることを確認する。API コンテナから `https://taskly-auth-api.iy0306.com` への HTTPS 通信が必要。
- 既存ホストでは新リリースの公開前にタイマーを停止し、実行中の配備が完了してから、既存の設定を管理者専用の場所に退避する。上の初期設定を再実行する。インストーラーは従来の管理用トークンを削除し、セッション鍵がまだなければ生成する。鍵の重複や形式不正を検出した場合は元のファイルを保持して停止する。
- Worker からの `/learn/auth/start`、`/learn/auth/callback`、`/learn/auth/logout`、`/learn/auth/session` と `/learn/api/*` は、Go が中継トークンと送信元 IP を検証する。Nginx は Cookie、Origin、X-Learn-Account を渡し、Authorization を破棄する。コールバックのクエリをアクセスログや upstream エラーログに残さない。API と認証応答はキャッシュしない。
- 新しい API と Worker を配備したら、旧 Cloudflare Access の保護ルールと不要な管理用 Secret を整理し、未認証の教材取得と非管理者の管理 API アクセスが拒否されることを確認する。旧 API の復旧時も管理用 Bearer は中継しない。

## 稼働中のホストにゲートウェイを導入する

タイマーを停止し、実行中の配備が終わってから `deploy/install.sh` を実行する。既存 API を稼働させたままゲートウェイを起動し、両方が同じリビジョンを返すことを確認してから公開用 Nginx の設定を設置する。本番では `nginx -t`、`systemctl reload nginx`、公開の `/learn/healthz` の順に確認してタイマーを再開する。QA ではホスト内のゲートウェイに直接接続する。

## 採点の再送に対応するホスト更新

`202612280900_question_attempts.sql` を含む版を初めて配備する前に、タイマーを停止し、配備が完了した状態で初期設定の手順1を再実行して `apply.sh` を更新する。新しい表への権限はマイグレーション適用後に付与される。更新前の API は既存の表を引き続き使用できる。

`202612280902_grading_cache.sql` を含む版を初めて配備する前に、初期設定の手順1を再実行して `deploy/database.sh` を更新する。採点キャッシュへの書き込み権限はマイグレーション適用後に付与される。

## 配備完了を確認するホスト更新

新しい Actions の初回実行前に配備と定期バックアップのタイマーを停止し、両サービスの終了を確認してから初期設定の手順1を再実行する。`compose.production.yaml`、`deploy/apply.sh`、`deploy/backup.sh`、本番の `taskly-learn.service` を更新し、`deployment/` を管理者所有のモード 0755 で用意する。稼働中の API はそのままにして、タイマーを再開する。

次に起動する API から `deployment/` を読み取り専用でマウントする。旧 API は `X-Learn-Revision` だけを返すため、従来の死活監視と候補の起動確認は引き続き使える。新しい Actions は完了ヘッダーのない版の Web 配信に進まない。

## 共有本番ホストでのメモリ保護

共有ホストのスワップとファイルの再読み込みが同じディスクに集中すると、MySQL に接続するセッション照会や死活確認も遅れる。cgroup v2 と Docker の `systemd` cgroup ドライバーを使用する本番ホストでは、API の各スロットに 32 MiB、ゲートウェイに 8 MiB、公開用 Nginx に 32 MiB の `memory.low` を設定する。共用 MySQL のリソース設定は Taskly 側で管理する。カーネルはメモリ回収時にこの範囲を優先して残す。親の `system.slice` の設定は 256 MiB とする。

1. 実行中の配備と定期バックアップを確認し、[初期設定](#初期設定)に従ってレビュー済みの Compose ファイルとホスト用スクリプトを反映する。
2. 本番ホストで `sudo /srv/taskly-learn/deploy/protect-memory.sh` を実行する。Docker コンテナは実行中のものにその場で反映し、次回の起動には Compose の予約を使う。systemd の設定は再起動後にも適用される。
3. ホスト内の `/healthz` が 200、正しい形式の未発行 ID での `/auth/session` が 401 を返すことと、公開側の死活確認とログインへのリダイレクトを確認する。メモリ回収が続く場合は、`sar -W`、`vmstat`、`/proc/pressure/io` と同じ時刻のセッション照会の応答時間を比較する。

元の方針に戻す場合は、以前の Compose ファイルを反映し、`system.slice` と `nginx.service` の `MemoryLow` を適用前の値に戻す。コンテナの以前の予約が正の値なら `docker update --memory-reservation` で復元できる。以前の予約が 0 なら、旧 Compose ファイルでコンテナを再作成すると予約が解除される。ゲートウェイの再作成は停止時間を確保して行う。

## 定常運用

セッション対応版の配備では DB 操作の前に `private/api.env` の管理者 ID を検査する。本番の `LEARN_ADMIN_SUB` は 1 以上 18446744073709551615 以下の十進整数で、符号や先頭のゼロを付けずに 1 回だけ指定する。QA は省略または空欄も可。検査で停止した場合は設定を直し、次回の配備で再試行する。ホストの更新時は `deploy/admin-sub.awk` を含めて初期設定の手順 1 を再実行する。

45 秒間隔で非特権ユーザーが公開リポジトリの main を照合する。GitHub Actions が作成した `learn-<SHA>` タグ、リリースの対象 SHA、アセットの発行者と SHA-256 を検証し、取得後に main を再確認する。取得から配備完了までの systemd の制限時間は10分。サーバー用の SSH 鍵や GitHub トークンを Actions に預ける必要はない。

配備時の Docker 操作はホストに設置した `apply.sh` が行う。処理中はファイルロックを保持し、前回の完了記録を取り除いてから DB をダンプする。Atlas で未適用分を反映した後で、`learn_api` の既存の SELECT 権限に以下の書き込み権限だけを追加する。

| テーブル | 権限 |
| --- | --- |
| `learn.question_progress`、`learn.question_daily` | INSERT、UPDATE |
| `learn.question_attempts`（対応するマイグレーションがある場合） | INSERT、DELETE |
| `learn.grading_cache`（対応するマイグレーションがある場合） | INSERT、UPDATE、DELETE |
| `learn.learn_sessions` | INSERT、UPDATE、DELETE |

空いている側の API を起動し、リビジョンと、ホスト内から中継トークンと送信元 IP を付けて呼ぶ `/internal/ready` の応答 `{"status":"ok"}` を確認する。ゲートウェイを graceful reload してから、同じ検査をゲートウェイ経由で繰り返す。切り替え後は旧ワーカーの処理が終わるまで41秒待って旧 API を停止し、`current` を更新する。切り替え検査に失敗した場合は旧 API に経路を戻す。公開経路 `/learn/internal/ready` は常に 404 とする。旧版への復旧時など、セッション用マイグレーションを含まないリリースに限り旧版の教材 API で検証する。旧 API が移行中も稼働できるよう、列の削除などは対応コードの配備と分ける。秘密情報を含む `private/`、DB ダンプと Atlas ログを含む `backups/` は管理者のみ参照できる。定期的にディスク使用量と復旧に必要な世代を確認する。

`current` を更新して `needs-recovery` を削除した後、対象 SHA だけを含むファイルを `deployment/complete` に名前変更して配備完了を記録する。`/healthz` は DB と疎通でき、完了記録が自身のリビジョンと一致する場合だけ `X-Learn-Deployed-Revision` を返す。

候補 API の起動時に Docker が仮想ネットワークインターフェース（veth）を名前で一時的に取得できなかった場合は、経路を切り替える前に候補の起動だけをやり直す。95秒の待機枠内で2秒後、さらに4秒後の最大2回まで再試行する。Atlas は再実行しない。その他の起動エラーやヘルスチェック失敗時は再試行せず、復旧用の記録を保持して停止する。

## 定期バックアップ

本番では `taskly-learn-backup.timer` が配備の有無にかかわらず毎日 UTC 00:15、06:15、12:15、18:15 に実行される。正常時に失う可能性がある学習記録を約6時間分に抑え、発見が週末をまたぐ場合に備えて直近28回分（通常約1週間）を保持する。停止中に予定時刻を過ぎた場合はタイマー再開時に1回実行する。ホスト内での保管なので、ホスト自体を失う障害には別途外部保管が必要になる。

1. 既存ホストにも初期設定の `deploy/install.sh` を再適用する。QA は `sudo /srv/taskly-learn/deploy/backup.sh`、本番は `sudo systemctl start taskly-learn-backup.service` で1回実行する。出力と `sudo journalctl -u taskly-learn-backup.service` で保存結果を確認する。
2. `/srv/taskly-learn/backups/scheduled/<UTC日時>-<SHA>.sql.gz` は管理者のみ読める。QA で `gzip -t` による検査後、空の隔離した MySQL 8.4 に `gzip -dc` の出力を読み込ませる。教材と学習記録の件数、Atlas 履歴をダンプ元と照合し、検証用 DB を片付ける。ダンプには認証関連のデータが含まれるため、共有やログへの出力は避ける。
3. 本番で `sudo systemctl enable --now taskly-learn-backup.timer` を実行し、`systemctl list-timers taskly-learn-backup.timer` で次回の予定を確認する。復旧作業時は配備と定期バックアップの両タイマーを停止し、各サービスの終了を確認する。作業後に両方を再開する。

定期処理は配備ロックを最長10分待ち、`needs-recovery` がある場合は停止する。成功したダンプを完全に展開して検査後、定期分だけを世代管理する。配備前のダンプや Atlas ログは対象外とする。失敗時はサービスのログ、ディスク空き容量と DB の状態を調べ、復旧後に手順1の単発実行で補う。手動で取得した定期分も1回に数える。

## QA の検証

QA の仮想 CPU は AVX に対応しないため、`compose.qa.yaml` で Atlas Community 1.4.4 を指定する。本番、開発、CI は 1.4.8 を使う。QA はゲートウェイを使い、ホストの公開用 Nginx とタイマーの設定を省略する。管理者メールの初期値は無作為に生成した `.invalid` ドメインのアドレスとなる。Linux amd64 の `learn` と `migrations/` を管理者所有のステージングディレクトリに置き、`sudo /srv/taskly-learn/deploy/apply.sh <40桁のリビジョン> <ステージングの絶対パス>` を実行する。接続確認にはホスト内で `curl -fsSi http://127.0.0.1:3073/healthz` を使う。

## 障害時

1. 本番では `sudo systemctl stop taskly-learn.timer taskly-learn-backup.timer` で両タイマーを止め、実行中の処理が終了したことを確認する。管理者で `/srv/taskly-learn` に移り、`needs-recovery` がある場合は対象 SHA、直前の SHA、適用前バックアップを確認する。`backups/<対象SHA>.atlas.log` で障害箇所を調べる。新しい Web の配信後は `attemptId` に対応する API を維持する。旧 API だけに戻すと新しい画面からの採点が失敗する。
2. MySQL の DDL は途中まで確定する場合がある。自動で逆方向の変更を行わない。対象 SHA を `LEARN_REVISION` に設定し、`source deploy/database.sh` の後、`compose run --rm --no-deps atlas migrate status --config=file:///atlas.hcl --env=release --dir=file:///migrations` で適用状況を調べる。
3. 修正用マイグレーションを優先する。復元が必要な場合は現状を別に保全し、退避した gzip の整合性を `gzip -t` で確認する。空の隔離 DB に展開して教材件数と Atlas 履歴を検証し、API を停止してから復旧済み DB に切り替える。部分適用された DB へそのままダンプを上書きすると新規テーブルが残る恐れがある。
4. 中断後は `routing/active.conf`、`current`、ゲートウェイの `X-Learn-Revision` を照合する。直前の API を起動する場合は `LEARN_REVISION` に直前の SHA を指定し、`compose up -d --no-deps --wait <api または api-next>` を使う。経路を手動で戻した場合はゲートウェイの設定を `nginx -t` で検証して reload し、ゲートウェイ経由で接続とデータを確認する。
5. ゲートウェイと `/internal/ready`、DB の適用状況を確認し、切り替えから41秒以上待って旧スロットを停止する。稼働中のリビジョンを `current` に反映し、`needs-recovery` があれば `backups/` に移す。完了記録だけが欠けている場合も、以上が済んだことを確認してから `install -m 0644 current deployment/complete.new && mv -T deployment/complete.new deployment/complete` で復旧する。次に適用する修正版を確認し、両タイマーを再開する。
