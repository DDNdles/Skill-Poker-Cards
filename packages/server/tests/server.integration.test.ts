import { Client as ColyseusClient, type Room as ClientRoom } from "colyseus.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideJudithThorn,
  decidePallasTraps,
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

    // 5. Host fills seat 2 with AI and starts match -> enters hero_intro until all 3 confirm!
    hostRoom.send("fill_ai_and_start", {});
    await host.waitFor((p) => p.snapshot.phase === "hero_intro");
    await guest.waitFor((p) => p.snapshot.phase === "hero_intro");
    hostRoom.send("confirm_intro", {});
    guestRoom.send("confirm_intro", {});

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
    await handle.waitFor((p) => p.snapshot.phase === "hero_intro");
    room.send("confirm_intro", {});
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

      if (snap.phase === "hero_intro" && !snap.introConfirmed[0]) {
        reconnectedRoom.send("confirm_intro", {});
      } else if (
        snap.phase === "bidding" &&
        snap.bidEligibleSeats.includes(0) &&
        snap.bids[0] === null
      ) {
        reconnectedRoom.send("place_bid", { bid: decideBid(snap) });
      } else if (snap.phase === "landlord_reveal") {
        reconnectedRoom.send("confirm_landlord", {});
      } else if (snap.phase === "doubling" && snap.currentSeat === 0) {
        reconnectedRoom.send("choose_double", { factor: decideDouble(snap) });
      } else if (snap.phase === "decree_setup" && snap.currentSeat === 0) {
        reconnectedRoom.send("choose_decree", { decreeId: decideCharlesDecree(snap) });
      } else if (snap.phase === "trap_setup" && snap.currentSeat === 0) {
        reconnectedRoom.send("confirm_traps", { cardIds: decidePallasTraps(snap) });
      } else if (snap.phase === "pending_resolve" && snap.pendingResolve?.canAct) {
        if (snap.pendingResolve.kind === "bluff_challenge") {
          reconnectedRoom.send("challenge_bluff", { challenge: decideBluffChallenge(snap).challenge });
        } else if (snap.pendingResolve.kind === "judith_thorn") {
          reconnectedRoom.send("judith_thorn", { choice: decideJudithThorn(snap).choice });
        } else {
          const decision = decideCaesarReaction(snap);
          if (decision.action === "cut") {
            reconnectedRoom.send("caesar_cut", { removeCardIds: decision.removeCardIds });
          } else {
            reconnectedRoom.send("reaction_pass", {});
          }
        }
      } else if (snap.phase === "turn_play" && snap.currentSeat === 0) {
        const action = decideTurnAction(snap);
        if (action.type === "rachel_draw") {
          reconnectedRoom.send("rachel_draw", {});
        } else if (action.type === "rachel_pick") {
          reconnectedRoom.send("rachel_pick", { cardIds: action.cardIds });
        } else if (action.type === "switch_decree") {
          reconnectedRoom.send("switch_decree", { decreeId: action.decreeId });
        } else if (action.type === "play_cards") {
          reconnectedRoom.send("play_cards", { cardIds: action.cardIds, options: action.options });
        } else {
          reconnectedRoom.send("pass", {});
        }
      }

      await new Promise((r) => setTimeout(r, 35));
    }

    expect(handle.latest?.snapshot.phase).toBe("round_end");
    expect(handle.latest?.snapshot.settlement).not.toBeNull();

    // Verify in-room character switch during round_end without leaving the match!
    reconnectedRoom.send("select_character", { characterId: "joker_red" });
    const switched = await handle.waitFor((p) => p.snapshot.seats[0].characterId === "joker_red");
    expect(switched.snapshot.phase).toBe("round_end");
    expect(switched.snapshot.seats[0].characterId).toBe("joker_red");
    reconnectedRoom.send("rematch", {});
    const round2 = await handle.waitFor((p) => p.snapshot.roundNumber === 2);
    expect(round2.snapshot.seats[0].characterId).toBe("joker_red");
  }, 25_000);

  it("executes Charles decree_setup and Rachel lead collage draw/pick over live WebSocket", async () => {
    runningServer = await createSkillPokerServer({
      port: 0,
      roomConfig: {
        aiThinkDelayMs: 20,
        landlordRevealMs: 80,
        decreeSetupTimeoutMs: 5_000,
        trapSetupTimeoutMs: 5_000,
        turnTimeoutMs: 5_000,
        bidTimeoutMs: 5_000,
      },
    });

    const client = new ColyseusClient(runningServer.baseWsUrl);
    const charlesRoom = await client.create("skill_poker", {
      mode: "create",
      playerName: "房主查理",
      characterId: "h_k_charles",
      seed: 12345,
    });
    openRooms.push(charlesRoom);
    const charles = new TestClientHandle(charlesRoom);
    const init = await charles.waitFor((p) => p.roomInfo.roomCode.length === 6);

    const lookupRes = await fetch(`${runningServer.baseHttpUrl}/rooms/code/${init.roomInfo.roomCode}`);
    const lookupBody = (await lookupRes.json()) as { roomId: string };
    const rachelRoom = await client.joinById(lookupBody.roomId, {
      playerName: "访客拉结",
      characterId: "d_q_rachel",
    });
    openRooms.push(rachelRoom);
    const rachel = new TestClientHandle(rachelRoom);
    await rachel.waitFor((p) => p.roomInfo.mySeat === 1);

    charlesRoom.send("fill_ai_and_start", {});
    await charles.waitFor((p) => p.snapshot.phase === "hero_intro");
    await rachel.waitFor((p) => p.snapshot.phase === "hero_intro");
    charlesRoom.send("confirm_intro", {});
    rachelRoom.send("confirm_intro", {});

    await charles.waitFor((p) => p.snapshot.phase === "bidding");
    await rachel.waitFor((p) => p.snapshot.phase === "bidding");
    // Simultaneous bidding: Seat 0 bids 0, Seat 1 (Rachel) bids 6 (seat 2 AI bids simultaneously -> Rachel wins or ties->runoff)
    charlesRoom.send("place_bid", { bid: 0 });
    rachelRoom.send("place_bid", { bid: 6 });

    // If seat 2 AI also bid 6 and triggered a runoff, keep bidding 6 for Rachel until landlord decided
    const bidDeadline = Date.now() + 6_000;
    while (rachel.latest?.snapshot.phase === "bidding" && Date.now() < bidDeadline) {
      if (rachel.latest.snapshot.bidEligibleSeats.includes(1) && rachel.latest.snapshot.bids[1] === null) {
        rachelRoom.send("place_bid", { bid: 6 });
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    // Complete doubling phase (in case AI won random tiebreak after 2 runoffs, let all pending humans double!)
    const dblDeadline = Date.now() + 6_000;
    while (charles.latest?.snapshot.phase !== "decree_setup" && Date.now() < dblDeadline) {
      const cSnap = charles.latest?.snapshot;
      const rSnap = rachel.latest?.snapshot;
      if (cSnap?.phase === "doubling" && cSnap.currentSeat === 0) {
        charlesRoom.send("choose_double", { factor: 1 });
      }
      if (rSnap?.phase === "doubling" && rSnap.currentSeat === 1) {
        rachelRoom.send("choose_double", { factor: 2 });
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    const decreeSnap = await charles.waitFor((p) => p.snapshot.phase === "decree_setup");
    expect(decreeSnap.snapshot.currentSeat).toBe(0);
    const mySkill = decreeSnap.snapshot.seats[0].skillState;
    expect(mySkill.kind).toBe("charles");
    if (mySkill.kind !== "charles") throw new Error("expected charles");
    expect(mySkill.offeredDecrees).toHaveLength(3);

    // Anti-cheat: Rachel cannot see Charles's offeredDecrees before he picks
    const rachelDecreeView = await rachel.waitFor((p) => p.snapshot.phase === "decree_setup");
    expect(
      rachelDecreeView.snapshot.seats[0].skillState.kind === "charles" &&
        rachelDecreeView.snapshot.seats[0].skillState.offeredDecrees,
    ).toEqual([]);

    const chosenDecree = mySkill.offeredDecrees[0]!;
    charlesRoom.send("choose_decree", { decreeId: chosenDecree });

    // Wait for landlord's turn_play (if Rachel is landlord, test rachel_draw/pick; if AI won random 6x tiebreak, verify activeDecrees!)
    const playSnap = await rachel.waitFor((p) => p.snapshot.phase === "turn_play");
    expect(playSnap.snapshot.activeDecrees).toContain(chosenDecree);

    if (playSnap.snapshot.landlordSeat === 1) {
      // Rachel executes rachel_draw over WebSocket
      rachelRoom.send("rachel_draw", {});
      const drawn = await rachel.waitFor((p) => {
        const sk = p.snapshot.seats[1].skillState;
        return sk.kind === "rachel" && sk.draftPool.length === 3;
      });
      const rSkill = drawn.snapshot.seats[1].skillState;
      if (rSkill.kind !== "rachel") throw new Error("expected rachel");

      // Pick 1 card & play it immediately
      const pickedId = rSkill.draftPool[0]!.id;
      rachelRoom.send("rachel_pick", { cardIds: [pickedId] });
      await rachel.waitFor((p) => {
        const sk = p.snapshot.seats[1].skillState;
        return sk.kind === "rachel" && sk.mandatoryCardIds.includes(pickedId);
      });
      rachelRoom.send("play_cards", { cardIds: [pickedId] });
      const afterPlay = await rachel.waitFor((p) => p.snapshot.tableCards.some((c) => c.id === pickedId));
      expect(afterPlay.snapshot.tableCards[0]?.id).toBe(pickedId);
    }
  }, 20_000);
});
