# TUI Image Editor MCP Server

`tui-image-editor-mcp` は [Toast UI ImageEditor](https://github.com/nhn/tui.image-editor) を ChatGPT の Apps SDK/MCP コネクタとして呼び出せるようにするシンプルな Node.js サーバーです。モデルがツールを呼び出すと、ChatGPT クライアント側に tui.image-editor のフル機能 UI がウィジェットとして埋め込まれ、画像の読み込み・編集・エクスポートをそのまま行えます。

## セットアップ

```bash
cd /Users/higataiyu/画像編集ツール/tui-image-editor-mcp
npm install
```

> すでに `npm install` を実行済みの場合はこのステップは不要です。

## 実行方法

```bash
npm run start
```

- デフォルトで `http://localhost:8787/mcp` (SSE) と `http://localhost:8787/mcp/messages` (POST) を公開します。
- `PORT` 環境変数を指定すれば任意のポートに変更できます。

サーバー起動後のログ例:

```
tui.image-editor MCP server is ready
  SSE stream: GET http://localhost:8787/mcp
  Message post endpoint: POST http://localhost:8787/mcp/messages?sessionId=...
```

## ChatGPT への接続手順

1. ChatGPT の「設定 > 開発者向け設定 > コネクタを追加」に進みます。
2. MCP URL として `http://localhost:8787/mcp` を設定し、POST エンドポイント `http://localhost:8787/mcp/messages` も登録します。
3. コネクタ名や説明を任意で入力し、保存します。
4. 新しい会話で「その他 > コネクタを追加」から先ほどの MCP を有効化すると、`tui-image-editor` ツールが利用可能になります。

外部ネットワークからアクセスさせたい場合は `ngrok http 8787` のようなトンネルを張り、発行された公開 URL を ChatGPT の MCP URL に設定してください。

## 使い方

- ツール名: `tui-image-editor`
- オプション引数: `imageUrl` (https スキーマの画像 URL) を指定すると、その画像を読み込んだ状態でウィジェットが開きます。
- ウィジェット内からは以下の操作が可能です。
  - 任意 URL / ローカルファイルから画像を取り込み
  - 編集内容を PNG でダウンロード
  - PNG の Data URL を ChatGPT に自動送信 (同時にクリップボードにもコピー)
  - `locale` 引数は将来的なローカライズ用のプレースホルダです

## ディレクトリ構成

```
tui-image-editor-mcp/
├─ package.json           # npm スクリプトと依存パッケージ
├─ src/
│  └─ server.mjs          # MCP サーバー本体 (SSE + POST)
└─ widgets/
   └─ tui-image-editor.html  # ChatGPT に埋め込まれる tui.image-editor のHTML
```

## ライセンスと依存

- このプロジェクト自体は MIT ライセンスです。
- ウィジェット内で読み込んでいるライブラリは [nhn/tui.image-editor](https://github.com/nhn/tui.image-editor) の CDN ビルド (fabric.js / tui.code-snippet / tui.color-picker など) を利用しています。各ライブラリのライセンスに従ってください。
