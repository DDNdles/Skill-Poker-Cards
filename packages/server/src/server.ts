import http from "node:http";
import type { AddressInfo } from "node:net";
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
}

export interface RunningSkillPokerServer {
  readonly app: express.Express;
  readonly httpServer: http.Server;
  readonly gameServer: Server;
  readonly registry: RoomCodeRegistry;
  readonly port: number;
  readonly baseHttpUrl: string;
  readonly baseWsUrl: string;
  shutdown(): Promise<void>;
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

  const httpServer = http.createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
  });

  gameServer.define("skill_poker", SkillPokerRoom, { config: roomConfig });

  const requestedPort = options?.port ?? Number(process.env.PORT ?? 2567);
  const host = options?.host ?? process.env.HOST ?? "127.0.0.1";

  await gameServer.listen(requestedPort, host);
  const address = httpServer.address() as AddressInfo | null;
  const actualPort = address?.port ?? requestedPort;
  const connectHost = host === "0.0.0.0" ? "127.0.0.1" : host;

  return {
    app,
    httpServer,
    gameServer,
    registry,
    port: actualPort,
    baseHttpUrl: `http://${connectHost}:${actualPort}`,
    baseWsUrl: `ws://${connectHost}:${actualPort}`,
    async shutdown() {
      await gameServer.gracefullyShutdown(false);
    },
  };
}
