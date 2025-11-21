import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { URL, fileURLToPath } from "node:url";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
  CallToolRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const WIDGETS_DIR = path.join(ROOT_DIR, "widgets");
const WIDGET_FILE = path.join(WIDGETS_DIR, "tui-image-editor.html");

function readWidgetHtml() {
  if (!fs.existsSync(WIDGET_FILE)) {
    throw new Error(
      `Widget markup not found at ${WIDGET_FILE}. Make sure the HTML file exists.`
    );
  }
  return fs.readFileSync(WIDGET_FILE, "utf8");
}

const widgetHtml = readWidgetHtml();

const widget = {
  id: "tui-image-editor",
  title: "TUI Image Editor",
  templateUri: "ui://widget/tui-image-editor.html",
  invoking: "画像エディタを準備中…",
  invoked: "tui.image-editorを表示しました",
  html: widgetHtml,
  responseText: "tui.image-editorを起動しました！",
};

const widgetDescriptorMeta = {
  "openai/outputTemplate": widget.templateUri,
  "openai/toolInvocation/invoking": widget.invoking,
  "openai/toolInvocation/invoked": widget.invoked,
  "openai/widgetAccessible": true,
  "openai/resultCanProduceWidget": true,
};

function widgetInvocationMeta() {
  return {
    "openai/toolInvocation/invoking": widget.invoking,
    "openai/toolInvocation/invoked": widget.invoked,
  };
}

const imageUrlSchema = z
  .string()
  .trim()
  .url({ message: "imageUrlはhttp(s)スキーマのURLで指定してください" })
  .optional();

const toolInputParser = z
  .object({
    imageUrl: imageUrlSchema,
    locale: z.string().trim().min(2).optional(),
  })
  .strip();

const toolInputSchema = {
  type: "object",
  properties: {
    imageUrl: {
      type: "string",
      description:
        "初期表示する画像のURL（httpsのみ）。未指定の場合は空のキャンバスが開きます。",
    },
    locale: {
      type: "string",
      description: "UIをローカライズしたい場合に使う任意のロケールコード。",
    },
  },
  additionalProperties: false,
};

const tools = [
  {
    name: widget.id,
    title: widget.title,
    description:
      "tui.image-editorをChatGPT内に埋め込み、画像編集・エクスポートを行います。",
    inputSchema: toolInputSchema,
    _meta: widgetDescriptorMeta,
    annotations: {
      destructiveHint: false,
      openWorldHint: false,
      readOnlyHint: false,
    },
  },
];

const resources = [
  {
    uri: widget.templateUri,
    name: widget.title,
    description: "tui.image-editor widget markup",
    mimeType: "text/html+skybridge",
    _meta: widgetDescriptorMeta,
  },
];

const resourceTemplates = [
  {
    uriTemplate: widget.templateUri,
    name: widget.title,
    description: "tui.image-editor widget markup",
    mimeType: "text/html+skybridge",
    _meta: widgetDescriptorMeta,
  },
];

function createTuiServer() {
  const server = new Server(
    {
      name: "tui-image-editor-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    }
  );

  server.setRequestHandler(
    ListResourcesRequestSchema,
    async (_request) => ({
      resources,
    })
  );

  server.setRequestHandler(
    ReadResourceRequestSchema,
    async (request) => {
      if (request.params.uri !== widget.templateUri) {
        throw new Error(`Unknown resource: ${request.params.uri}`);
      }

      return {
        contents: [
          {
            uri: widget.templateUri,
            mimeType: "text/html+skybridge",
            text: widget.html,
            _meta: widgetDescriptorMeta,
          },
        ],
      };
    }
  );

  server.setRequestHandler(
    ListResourceTemplatesRequestSchema,
    async (_request) => ({
      resourceTemplates,
    })
  );

  server.setRequestHandler(
    ListToolsRequestSchema,
    async (_request) => ({
      tools,
    })
  );

  server.setRequestHandler(
    CallToolRequestSchema,
    async (request) => {
      if (request.params.name !== widget.id) {
        throw new Error(`Unknown tool: ${request.params.name}`);
      }

      const args = toolInputParser.parse(request.params.arguments ?? {});

      const message = args.imageUrl
        ? `指定された画像(${args.imageUrl})を読み込んだ状態でエディタを開きます。`
        : "新規キャンバスでtui.image-editorを開きます。";

      return {
        content: [
          {
            type: "text",
            text: message,
          },
        ],
        structuredContent: {
          imageUrl: args.imageUrl ?? null,
          locale: args.locale ?? null,
        },
        _meta: widgetInvocationMeta(),
      };
    }
  );

  return server;
}

const sessions = new Map();
const ssePath = "/mcp";
const postPath = "/mcp/messages";

async function handleSseRequest(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const server = createTuiServer();
  const transport = new SSEServerTransport(postPath, res);
  const sessionId = transport.sessionId;

  console.log(`Session started: ${sessionId}`);

  sessions.set(sessionId, { server, transport });

  transport.onclose = async () => {
    const session = sessions.get(sessionId);
    if (session) {
      sessions.delete(sessionId);
      // サーバーを閉じるが、無限ループを防ぐためsession削除後に実行
      await server.close();
    }
  };

  transport.onerror = (error) => {
    console.error("SSE transport error", error);
  };

  try {
    await server.connect(transport);
  } catch (error) {
    sessions.delete(sessionId);
    console.error("Failed to start SSE session", error);
    if (!res.headersSent) {
      res.writeHead(500).end("Failed to establish SSE connection");
    }
  }
}

async function handlePostMessage(req, res, url) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type");

  console.log(`[POST] ${url.pathname}${url.search}`);

  const sessionId = url.searchParams.get("sessionId");

  if (!sessionId) {
    console.warn("Missing sessionId in POST /mcp/messages");
    res.writeHead(400).end("Missing sessionId query parameter");
    return;
  }

  const session = sessions.get(sessionId);

  if (!session) {
    console.warn(`Unknown session for id=${sessionId}`);
    res.writeHead(404).end("Unknown session");
    return;
  }

  try {
    await session.transport.handlePostMessage(req, res);
  } catch (error) {
    console.error("Failed to process message", error);
    if (!res.headersSent) {
      res.writeHead(500).end("Failed to process message");
    }
  }
}

const port = Number(process.env.PORT ?? 8787);

const httpServer = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Missing URL");
    return;
  }

  // ngrok経由の場合も正しく処理できるように、プロトコルを判定
  const protocol = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host ?? "localhost";
  const url = new URL(req.url, `${protocol}://${host}`);
  
  console.log(`[${req.method}] ${url.pathname} (host: ${host})`);

  if (
    req.method === "OPTIONS" &&
    (url.pathname === ssePath || url.pathname === postPath)
  ) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
    });
    res.end();
    return;
  }

  if (
    req.method === "HEAD" &&
    (url.pathname === ssePath || url.pathname === postPath)
  ) {
    res.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
    });
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === ssePath) {
    await handleSseRequest(res);
    return;
  }

  if (req.method === "POST" && url.pathname === postPath) {
    await handlePostMessage(req, res, url);
    return;
  }

  res.writeHead(404).end("Not Found");
});

httpServer.on("clientError", (err, socket) => {
  console.error("HTTP client error", err);
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

httpServer.listen(port, () => {
  console.log("tui.image-editor MCP server is ready");
  console.log(`  SSE stream: GET http://localhost:${port}${ssePath}`);
  console.log(
    `  Message post endpoint: POST http://localhost:${port}${postPath}?sessionId=...`
  );
});

