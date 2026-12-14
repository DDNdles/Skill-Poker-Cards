import { Client as ColyseusClient, type Room as ClientRoom } from "colyseus.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  decideBid,
  decideCaesarReaction,
  decideTurnAction,
  type PlayerViewState,
} from "@skill-poker/game-core";
import { createSkillPokerServer, type RunningSkillPokerServer } from "../src/server.js";

interface SnapshotPacket {
  snapshot: PlayerViewState;
  roomInfo: {
    roomCode: string;
    roomId: string;
    hostSeat: number;
    mySeat: number;
    waitingForPlayers: boolean;
    humanCount: number;
  };
}

interface ErrorPacket {
  code: string;
  message: string;
}

class TestClientHandle {
  latest: SnapshotPacket | null = null;
  errors: ErrorPacket[] = [];
  private waiters: Array<(pkt: SnapshotPacket) => void> = [];
  private errorWaiters: Array<(err: ErrorPacket) => void> = [];

  constructor(public room: ClientRoom) {
    this.bindRoom(room);
  }

  bindRoom(room: ClientRoom): void {
    this.room = room;
    room.onMessage("state_snapshot", (pkt: SnapshotPacket) => {
      this.latest = pkt;
      const pending = this.waiters.splice(0);
      for (const resolve of pending) resolve(pkt);
    });
    room.onMessage("game_events", () => {
      // Observed by client runtime
    });
    room.onMessage("error", (err: ErrorPacket) => {
      this.errors.push(err);
      const pending = this.errorWaiters.splice(0);
      for (const resolve of pending) resolve(err);
    });
  }

  async waitFor(
    predicate: (pkt: SnapshotPacket) => boolean,
    timeoutMs = 10_000,
  ): Promise<SnapshotPacket> {
    if (this.latest && predicate(this.latest)) return this.latest;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      const pkt = await new Promise<SnapshotPacket>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(
            new Error(
              `Timed out waiting for snapshot condition. Last phase=${this.latest?.snapshot.phase}`,
            ),
          );
        }, Math.max(10, remaining));
        this.waiters.push((next) => {
          clearTimeout(timer);
          resolve(next);
        });
      });
      if (predicate(pkt)) return pkt;
    }
    throw new Error("Timed out waiting for snapshot");
  }

  async waitForError(timeoutMs = 4000): Promise<ErrorPacket> {
    const existing = this.errors.shift();
    if (existing) return existing;
    return new Promise<ErrorPacket>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for error packet")), timeoutMs);
      this.errorWaiters.push((err) => {
        clearTimeout(timer);
        resolve(err);
      });
    });
  }
}

let runningServer: RunningSkillPokerServer | null = null;
const openRooms: ClientRoom[] = [];

afterEach(async () => {
  for (const room of openRooms.splice(0)) {
    try {
      if (room.connection.isOpen) {
        await Promise.race([
          room.leave(true),
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ]);
      }
    } catch {
      // ignore cleanup errors
    }
  }
  if (runningServer) {
    await runningServer.shutdown();
    runningServer = null;
  }
});

describe("SkillPokerServer authoritative multiplayer integration", () => {
  it("supports health check, 6-digit room code join, hidden hand isolation, and Zod invalid payload rejection", async () => {
    runningServer = await createSkillPokerServer({
      port: 0,
      roomConfig: {
        aiThinkDelayMs: 25,
        landlordRevealMs: 120,
        turnTimeoutMs: 15_000,
        bidTimeoutMs: 15_000,
      },
    });

    // 1. Health check
    const healthRes = await fetch(`${runningServer.baseHttpUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ status: "ok", rooms: 0 });

    const client = new ColyseusClient(runningServer.baseWsUrl);

    // 2. Host creates room & receives 6-digit room code
    const hostRoom = await client.create("skill_poker", {
      mode: "create",
      playerName: "房主拉海尔",
      characterId: "lahire",
      seed: 777,
    });
    openRooms.push(hostRoom);
    const host = new TestClientHandle(hostRoom);
    const hostInit = await host.waitFor((p) => p.roomInfo.roomCode.length === 6);
    const roomCode = hostInit.roomInfo.roomCode;
    expect(roomCode).toMatch(/^[0-9]{6}$/);

    // 3. Lookup room by 6-digit code & guest joins
    const lookupRes = await fetch(`${runningServer.baseHttpUrl}/rooms/code/${roomCode}`);
    expect(lookupRes.status).toBe(200);
    const lookupBody = (await lookupRes.json()) as { ok: boolean; roomId: string };
    expect(lookupBody.ok).toBe(true);

    const guestRoom = await client.joinById(lookupBody.roomId, {
      playerName: "访客凯撒",
      characterId: "caesar",
    });
    openRooms.push(guestRoom);
    const guest = new TestClientHandle(guestRoom);
    const guestInit = await guest.waitFor((p) => p.roomInfo.mySeat === 1);
    expect(guestInit.roomInfo.humanCount).toBe(2);

    // 4. Invalid command interception (non-host fill_ai_and_start + invalid Zod payload)
    guestRoom.send("fill_ai_and_start", {});
    const hostOnlyErr = await guest.waitForError();
    expect(hostOnlyErr.code).toBe("HOST_ONLY");

    hostRoom.send("place_bid", { bid: 99 });
    const zodErr = await host.waitForError();
    expect(zodErr.code).toBe("INVALID_PAYLOAD");

    hostRoom.send("play_cards", { cardIds: ["FAKE-CARD-99"] });
    const badCardErr = await host.waitForError();
    expect(badCardErr.code).toBe("INVALID_PAYLOAD");

    // 5. Host fills seat 2 with AI and starts match -> verify hidden hand isolation
    hostRoom.send("fill_ai_and_start", {});
    const hostDealt = await host.waitFor((p) => p.snapshot.phase === "bidding");
    const guestDealt = await guest.waitFor((p) => p.snapshot.phase === "bidding");

    expect(hostDealt.snapshot.myHand).toHaveLength(17);
    expect(guestDealt.snapshot.myHand).toHaveLength(17);

    const hostJson = JSON.stringify(hostDealt.snapshot);
    const guestJson = JSON.stringify(guestDealt.snapshot);
    for (const card of guestDealt.snapshot.myHand) {
      expect(hostJson).not.toContain(`"${card.id}"`);
    }
    for (const card of hostDealt.snapshot.myHand) {
      expect(guestJson).not.toContain(`"${card.id}"`);
    }

    // Health endpoint reflects active room
    const healthAfter = (await (await fetch(`${runningServer.baseHttpUrl}/health`)).json()) as {
      status: string;
      rooms: number;
    };
    expect(healthAfter.rooms).toBe(1);
  }, 20_000);

  it("completes a full online match with AI fill and recovers cleanly from unconsented disconnect", async () => {
    runningServer = await createSkillPokerServer({
      port: 0,
      roomConfig: {
        aiThinkDelayMs: 20,
        landlordRevealMs: 80,
        turnTimeoutMs: 5_000,
        bidTimeoutMs: 5_000,
        responseScheduleMs: [1200, 800, 600],
        animationBufferMs: 50,
        reconnectionSeconds: 10,
      },
    });

    const client = new ColyseusClient(runningServer.baseWsUrl);
    const room = await client.create("skill_poker", {
      mode: "create",
      playerName: "联机测试玩家",
      characterId: "caesar",
      seed: 8888,
    });
    openRooms.push(room);
    const handle = new TestClientHandle(room);
    await handle.waitFor((p) => p.roomInfo.roomCode.length === 6);

    const reconnectToken = room.reconnectionToken;
    room.send("fill_ai_and_start", {});
    await handle.waitFor((p) => p.snapshot.phase === "bidding");

    // Simulate unconsented disconnect (closing underlying WebSocket without consented leave)
    const conn = room.connection as unknown as { ws?: { close: (code?: number) => void } };
    if (conn.ws && typeof conn.ws.close === "function") {
      conn.ws.close(4000);
    } else {
      room.connection.close();
    }

    // Small pause while server hands seat 0 over to conservative AI
    await new Promise((resolve) => setTimeout(resolve, 120));

    // Reconnect using Colyseus reconnectionToken
    const reconnectedRoom = await client.reconnect(reconnectToken);
    openRooms.push(reconnectedRoom);
    handle.bindRoom(reconnectedRoom);
    const restored = await handle.waitFor((p) => p.snapshot.roundNumber >= 1);
    expect(restored.snapshot.seats[0].connected).toBe(true);

    // Play out the rest of the match interactively until round_end
    const deadline = Date.now() + 18_000;
    while (handle.latest?.snapshot.phase !== "round_end" && Date.now() < deadline) {
      const snap = handle.latest?.snapshot;
      if (!snap) {
        await new Promise((r) => setTimeout(r, 30));
        continue;
      }

      if (snap.phase === "bidding" && snap.currentSeat === 0) {
        reconnectedRoom.send("place_bid", { bid: decideBid(snap) });
      } else if (snap.phase === "landlord_reveal") {
        reconnectedRoom.send("confirm_landlord", {});
      } else if (snap.phase === "pending_resolve" && snap.pendingResolve?.canAct) {
        const decision = decideCaesarReaction(snap);
        if (decision.action === "cut") {
          reconnectedRoom.send("caesar_cut", { removeCardIds: decision.removeCardIds });
        } else {
          reconnectedRoom.send("reaction_pass", {});
        }
      } else if (snap.phase === "turn_play" && snap.currentSeat === 0) {
        const action = decideTurnAction(snap);
        if (action.type === "play_cards") {
          reconnectedRoom.send("play_cards", { cardIds: action.cardIds });
        } else {
          reconnectedRoom.send("pass", {});
        }
      }

      await new Promise((r) => setTimeout(r, 35));
    }

    expect(handle.latest?.snapshot.phase).toBe("round_end");
    expect(handle.latest?.snapshot.settlement).not.toBeNull();
  }, 25_000);
});
