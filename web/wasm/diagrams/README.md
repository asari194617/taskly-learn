# Taskly Learn の図描画

`src/figures.rs` が座標・曲線・凡例を計算し、Canvas の描画命令を発行します。ブラウザー側の `web/src/lib/diagram-renderer.ts` が命令を実行します。図の ID は `web/src/lib/lesson-diagrams.ts` の割り当てに対応します。

Rust 1.101.0 と `wasm32-unknown-unknown` ターゲットでビルドします。図を変更したら、`web/` から次を実行し、生成された TypeScript ファイルもコミットします。

```sh
rustup toolchain install 1.101.0 --profile minimal --target wasm32-unknown-unknown
RUSTUP_TOOLCHAIN=1.101.0 node scripts/build-diagrams.mjs
RUSTUP_TOOLCHAIN=1.101.0 node scripts/build-diagrams.mjs --check
```

生成ファイルは JavaScript チャンクに含まれます。通常の Web ビルドには Node.js を使用します。
