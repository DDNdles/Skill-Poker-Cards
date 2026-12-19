import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import cors from "cors";
import express from "express";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { RoomCodeRegistry } from "./roomRegistry.js";
import {
  DEFAULT_ROOM_CONFIG,
  SkillPokerRoom,
  type SkillPokerRoomConfig,
} from "./SkillPokerRoom.js";

export interface CreateServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly roomConfig?: Partial<SkillPokerRoomConfig>;
  readonly clientDistDir?: string;
}

export interface RunningSkillPokerServer {
  readonly app: express.Express;
  readonly httpServer: http.Server;
  readonly gameServer: Server;
  readonly registry: RoomCodeRegistry;
  readonly port: number;
  readonly host: string;
  readonly baseHttpUrl: string;
  readonly baseWsUrl: string;
  readonly servingClient: boolean;
  shutdown(): Promise<void>;
}

const SAME_ORIGIN_BOOT_SCRIPT =
  '<script>window.__SKILL_POKER_ONLINE__="same-origin";</script>';

function injectSameOriginFlag(html: string): string {
  if (html.includes("__SKILL_POKER_ONLINE__")) return html;
  if (html.includes("</head>")) {
    return html.replace("</head>", `  ${SAME_ORIGIN_BOOT_SCRIPT}\n</head>`);
  }
  return `${SAME_ORIGIN_BOOT_SCRIPT}\n${html}`;
}

export async function createSkillPokerServer(
  options?: CreateServerOptions,
): Promise<RunningSkillPokerServer> {
  const registry = new RoomCodeRegistry();
  const roomConfig: SkillPokerRoomConfig = {
    ...DEFAULT_ROOM_CONFIG,
    ...(options?.roomConfig ?? {}),
    registry,
  };

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      rooms: registry.activeCount,
    });
  });

  app.get("/rooms/code/:code", (req, res) => {
    const code = String(req.params.code ?? "").trim();
    const entry = registry.lookupByCode(code);
    if (!entry) {
      res.status(404).json({ ok: false, code: "ROOM_NOT_FOUND", message: "未找到对应 6 位房间号" });
      return;
    }
    res.json({
      ok: true,
      roomId: entry.roomId,
      roomCode: entry.roomCode,
    });
  });

  let servingClient = false;
  if (options?.clientDistDir) {
    const resolvedDist = path.resolve(options.clientDistDir);
    const indexPath = path.join(resolvedDist, "index.html");
    if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
      const sendIndex = (_req: express.Request, res: express.Response): void => {
        const rawHtml = fs.readFileSync(indexPath, "utf8");
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.send(injectSameOriginFlag(rawHtml));
      };
      app.get("/", sendIndex);
      app.get("/index.html", sendIndex);
      app.use(express.static(resolvedDist, { index: false }));
      servingClient = true;
    }
  }

  const httpServer = http.createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
  });

  gameServer.define("skill_poker", SkillPokerRoom, { config: roomConfig }).filterBy(["mode", "roundLimit"]);

  const requestedPort = options?.port ?? Number(process.env.PORT ?? 2567);
  const requestedHost = options?.host ?? process.env.HOST ?? "127.0.0.1";
  let boundHost = requestedHost;

  try {
    await gameServer.listen(requestedPort, requestedHost);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (requestedHost === "::" && (code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT")) {
      boundHost = "0.0.0.0";
      await gameServer.listen(requestedPort, boundHost);
    } else {
      throw err;
    }
  }

  const address = httpServer.address() as AddressInfo | null;
  const actualPort = address?.port ?? requestedPort;
  const connectHost = boundHost === "0.0.0.0" || boundHost === "::" ? "127.0.0.1" : boundHost;

  return {
    app,
    httpServer,
    gameServer,
    registry,
    port: actualPort,
    host: boundHost,
    baseHttpUrl: `http://${connectHost}:${actualPort}`,
    baseWsUrl: `ws://${connectHost}:${actualPort}`,
    servingClient,
    async shutdown() {
      await gameServer.gracefullyShutdown(false);
    },
  };
}
