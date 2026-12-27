# Taskly Learn の API 配備

GitHub Actions が公開した Linux amd64 バイナリと Atlas のマイグレーションを配備する。フロントエンドの設定と公開手順は [CD](../docs/deploy.md) を参照。

## 初期設定

Linux amd64、systemd、Docker Compose v2.30 以降、curl、git、jq、openssl、flock、GNU tar を使用する。API は `127.0.0.1:3072` だけで待ち受け、MariaDB 11.8 は専用ネットワークのみに接続する。既存サービスの DB や Docker ボリュームを共用しない。

1. レビュー済みの `compose.production.yaml` と `deploy/` をホストへ送り、親ディレクトリで `sudo bash deploy/install.sh production` を実行する。QA は引数を `qa` にする。設定は `/srv/taskly-learn` に配置される。再実行時は既存の秘密情報を保持する。ホスト用スクリプト、Compose、systemd の更新はこの手順で反映する。
2. `private/api.env` に Cohere、DeepInfra、OpenAI、Sentry、Discord の値を設定する。本番ホストで生成した `LEARN_ORIGIN_TOKEN` と `LEARN_ADMIN_TOKEN` を GitHub の production Environment に別々の Secret として登録する。標準出力、ログ、コマンド引数に秘密値を残さない。API は SELECT のみ、Atlas は専用 DB に対する DDL と DML に必要な権限を持つ。Datadog の送信先はホストの `/var/run/datadog/dsd.socket`。
3. 本番では `api.taskly.iy0306.com` の TLS 用 server ブロックだけに `include /srv/taskly-learn/deploy/nginx.conf;` を追加する。元設定を退避し、`sudo nginx -t` が成功したら `sudo systemctl reload nginx` を実行する。`/learn/api/` のリクエストは Worker のトークンと有効な送信元 IP が必要。`/learn/healthz` はリビジョン確認用に公開する。
4. 本番に限り `sudo systemctl enable --now taskly-learn.timer` を実行する。`sudo journalctl -u taskly-learn.service` と `curl -fsSi https://api.taskly.iy0306.com/learn/healthz` で、main の SHA と `X-Learn-Revision` が一致することを確認する。

## 管理画面のアクセス制御

Cloudflare Access の同一アプリで `learn.taskly.iy0306.com/admin*`、`learn.taskly.iy0306.com/api/admin*`、`api.learn.taskly.iy0306.com/api/admin*` を保護する。既存の One-time PIN を選択し、管理者のメールアドレス 1 件だけを許可する。チームドメイン、Audience、許可メールは [CD の設定](../docs/deploy.md) に従って登録する。Nginx は `/learn/api/admin` に限り管理用の Authorization ヘッダーを API に転送する。認証前に管理対象の全経路がログインへ転送され、通常の教材経路ではログインを要求されないことを確認する。

## 定常運用

45 秒間隔で非特権ユーザーが公開リポジトリの main を照合する。GitHub Actions が作成した `learn-<SHA>` タグ、リリースの対象 SHA、アセットの発行者と SHA-256 を検証し、取得後に main を再確認する。サーバー用の SSH 鍵や GitHub トークンを Actions に預ける必要はない。

ホストに設置した `apply.sh` だけが Docker を操作する。処理中はファイルロックを保持し、適用前に DB をダンプする。Atlas で未適用分を反映し、API のリビジョンと教材取得を確認してから `current` を更新する。旧 API が移行中も稼働できるよう、列の削除などは対応コードの配備と分ける。秘密情報を含む `private/`、DB ダンプと Atlas ログを含む `backups/` は管理者のみ参照できる。定期的にディスク使用量と復旧に必要な世代を確認する。

## QA の検証

QA の仮想 CPU は AVX に対応しないため、`compose.qa.yaml` で Atlas Community 1.4.4 を指定する。本番、開発、CI は 1.4.8 を使う。QA は Nginx や公開用タイマーを設定しない。Linux amd64 の `learn` と `migrations/` を管理者所有のステージングディレクトリに置き、`sudo /srv/taskly-learn/deploy/apply.sh <40桁のリビジョン> <ステージングの絶対パス>` を実行する。接続確認にはホスト内で `curl -fsSi http://127.0.0.1:3072/healthz` を使う。

## 障害時

1. 本番では `sudo systemctl stop taskly-learn.timer` で次回取得を止め、実行中の処理が終了したことを確認する。管理者で `/srv/taskly-learn` に移り、`needs-recovery` の対象 SHA、直前の SHA、適用前バックアップを確認する。`backups/<対象SHA>.atlas.log` で障害箇所を調べる。API の確認失敗時は直前の API への復旧を試みる。
2. MariaDB の DDL は途中まで確定する場合がある。自動で逆方向の変更を行わない。対象 SHA を `LEARN_REVISION` に設定し、`docker compose -f compose.production.yaml run --rm --no-deps atlas migrate status --config=file:///atlas.hcl --env=release --dir=file:///migrations` で適用状況を調べる。QA は `-f deploy/compose.qa.yaml` を追加する。
3. 修正用マイグレーションを優先する。復元が必要な場合は現状を別に保全し、退避した gzip の整合性を `gzip -t` で確認する。空の隔離 DB に展開して教材件数と Atlas 履歴を検証し、API を停止してから復旧済み DB に切り替える。部分適用された DB へそのままダンプを上書きすると新規テーブルが残る恐れがある。
4. 直前の API を起動する場合は `LEARN_REVISION` に直前の SHA を指定し、`docker compose -f compose.production.yaml up -d --no-deps --wait api` を実行する。接続とデータ、次に適用する修正版を確認後、`needs-recovery` を `backups/` に移し、タイマーを再開する。
