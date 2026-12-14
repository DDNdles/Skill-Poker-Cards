import { Client as ColyseusClient, type Room } from "colyseus.js";
import { z } from "zod";
import type { ClientAction, GameEvent, PlayerViewState } from "@skill-poker/game-core";
import type {
  GameSessionAdapter,
  SessionConnectOptions,
  SessionDispatchOutcome,
  SessionListener,
  SessionRoomInfo,
} from "./types.js";

const RoomLookupSuccessSchema = z.object({
  ok: z.literal(true),
  roomId: z.string().min(1),
  roomCode: z.string(),
});

const RoomLookupErrorSchema = z.object({
  message: z.string().optional(),
});

const RECONNECT_STORAGE_KEY = "skill_poker_reconnect_token";

interface ServerSnapshotPacket {
  readonly snapshot: PlayerViewState;
  readonly roomInfo: SessionRoomInfo;
}

interface ServerEventsPacket {
  readonly events: readonly GameEvent[];
}

interface ServerErrorPacket {
  readonly code: string;
  readonly message: string;
}

function resolveServerUrls(): { readonly wsUrl: string; readonly httpUrl: string } {
  const configured = import.meta.env.VITE_SERVER_URL?.trim();
  const wsUrl = configured && configured.length > 0 ? configured : "ws://localhost:2567";
  const httpUrl = wsUrl.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://");
  return { wsUrl, httpUrl };
}

/**
 * Authoritative multiplayer adapter backed by Colyseus (`packages/server`).
 */
export class ColyseusSessionAdapter implements GameSessionAdapter {
  readonly mode = "online" as const;

  private readonly urls = resolveServerUrls();
  private readonly client = new ColyseusClient(this.urls.wsUrl);
  private room: Room | null = null;
  private listeners = new Set<SessionListener>();
  private lastSnapshot: PlayerViewState | null = null;
  private lastRoomInfo: SessionRoomInfo | null = null;

  async connect(options?: SessionConnectOptions): Promise<void> {
    await this.disconnect();
    const action = options?.action ?? "create";
    const joinPayload = {
      characterId: options?.characterId ?? "lahire",
      playerName: options?.playerName,
    };

    if (action === "reconnect") {
      const token = sessionStorage.getItem(RECONNECT_STORAGE_KEY);
      if (!token) throw new Error("没有可恢复的断线重连凭证");
      this.room = await this.client.reconnect(token);
    } else if (action === "join") {
      const code = options?.roomCode?.trim() ?? "";
      if (!/^[0-9]{6}$/.test(code)) {
        throw new Error("请输入 6 位数字房间号");
      }
      const lookupRes = await fetch(`${this.urls.httpUrl}/rooms/code/${encodeURIComponent(code)}`);
      const rawJson: unknown = await lookupRes.json().catch(() => null);
      if (!lookupRes.ok) {
        const parsedErr = RoomLookupErrorSchema.safeParse(rawJson);
        throw new Error(parsedErr.success ? parsedErr.data.message ?? "未找到对应房间号" : "未找到对应房间号");
      }
      const parsedOk = RoomLookupSuccessSchema.safeParse(rawJson);
      if (!parsedOk.success) {
        throw new Error("服务端返回房间数据格式异常");
      }
      this.room = await this.client.joinById(parsedOk.data.roomId, joinPayload);
    } else if (action === "quick") {
      this.room = await this.client.joinOrCreate("skill_poker", {
        ...joinPayload,
        mode: "quick",
      });
    } else {
      this.room = await this.client.create("skill_poker", {
        ...joinPayload,
        mode: "create",
      });
    }

    this.bindRoom(this.room);
  }

  private bindRoom(room: Room): void {
    try {
      sessionStorage.setItem(RECONNECT_STORAGE_KEY, room.reconnectionToken);
    } catch {
      // Ignore storage quota / private mode failures
    }

    room.onMessage("state_snapshot", (packet: ServerSnapshotPacket) => {
      this.lastSnapshot = packet.snapshot;
      this.lastRoomInfo = packet.roomInfo;
      for (const listener of this.listeners) {
        listener.onSnapshot(packet.snapshot, packet.roomInfo);
      }
    });

    room.onMessage("game_events", (packet: ServerEventsPacket) => {
      for (const listener of this.listeners) {
        listener.onEvents(packet.events);
      }
    });

    room.onMessage("error", (packet: ServerErrorPacket) => {
      for (const listener of this.listeners) {
        listener.onError?.(packet.code, packet.message);
      }
    });

    room.onLeave((code) => {
      // 1000 = normal consented close
      if (code === 1000) {
        try {
          sessionStorage.removeItem(RECONNECT_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      for (const listener of this.listeners) {
        listener.onDisconnected?.(code === 1000 ? "已离开房间" : `连接中断 (${code})`);
      }
    });
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    if (this.lastSnapshot && this.lastRoomInfo) {
      listener.onSnapshot(this.lastSnapshot, this.lastRoomInfo);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispatch(action: ClientAction): Promise<SessionDispatchOutcome> {
    if (!this.room) {
      return { ok: false, code: "NOT_CONNECTED", error: "尚未连接到联机房间" };
    }
    const { type, ...payload } = action;
    this.room.send(type, payload);
    return { ok: true };
  }

  async disconnect(): Promise<void> {
    if (this.room) {
      const current = this.room;
      this.room = null;
      try {
        await current.leave(true);
      } catch {
        // ignore close errors
      }
    }
    try {
      sessionStorage.removeItem(RECONNECT_STORAGE_KEY);
    } catch {
      // ignore
    }
    this.lastSnapshot = null;
    this.lastRoomInfo = null;
  }

  static hasReconnectToken(): boolean {
    try {
      return Boolean(sessionStorage.getItem(RECONNECT_STORAGE_KEY));
    } catch {
      return false;
    }
  }
}
