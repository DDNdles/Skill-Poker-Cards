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
      roundLimit: 10,
      startingChips: 2000,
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
      roundLimit: 20,
      startingChips: -300,
      characterId: "caesar",
    });
    openRooms.push(guestRoom);
    const guest = new TestClientHandle(guestRoom);
    const guestInit = await guest.waitFor((p) => p.roomInfo.mySeat === 1);
    expect(guestInit.roomInfo.humanCount).toBe(2);
    expect(guestInit.snapshot.roundLimit).toBe(10);
    expect(guestInit.snapshot.seats[0].score).toBe(2000);
    expect(guestInit.snapshot.seats[1].score).toBe(-300);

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

    // 5. Host fills seat 2 with AI and starts match -> enters hero_draft (3 random heroes per seat) -> hero_intro -> bidding!
    hostRoom.send("fill_ai_and_start", {});
    const hostDraft = await host.waitFor((p) => p.snapshot.phase === "hero_draft");
    expect(hostDraft.snapshot.seats[1].score).toBe(-300);
    const guestDraft = await guest.waitFor((p) => p.snapshot.phase === "hero_draft");
    expect(hostDraft.snapshot.myDraftOptions).toHaveLength(3);
    expect(guestDraft.snapshot.myDraftOptions).toHaveLength(3);
    expect(new Set(hostDraft.snapshot.myDraftOptions).size).toBe(3);
    expect(new Set(guestDraft.snapshot.myDraftOptions).size).toBe(3);

    hostRoom.send("pick_draft_hero", { characterId: hostDraft.snapshot.myDraftOptions[0] });
    guestRoom.send("pick_draft_hero", { characterId: guestDraft.snapshot.myDraftOptions[0] });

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

  it("continues past a departing player, then closes the match after five settlements", async () => {
    runningServer = await createSkillPokerServer({
      port: 0,
      roomConfig: { aiThinkDelayMs: 15, landlordRevealMs: 2000 },
    });
    const client = new ColyseusClient(runningServer.baseWsUrl);
    const host = new TestClientHandle(await client.create("skill_poker", { roundLimit: 5, seed: 345 }));
    openRooms.push(host.room);
    const guest = new TestClientHandle(await client.joinById(host.room.roomId, { roundLimit: 10 }));
    openRooms.push(guest.room);
    await host.waitFor(p => p.roomInfo.humanCount === 2);
    host.room.send("fill_ai_and_start", {});
    for (let i = 1; i <= 5; i++) {
      const players = i === 1 ? [host, guest] : [host];
      for (const player of players) {
        const draft = await player.waitFor(p => p.snapshot.phase === "hero_draft" && p.snapshot.roundNumber === i);
        expect(draft.snapshot.roundLimit).toBe(5);
        player.room.send("pick_draft_hero", { characterId: draft.snapshot.myDraftOptions[0] });
      }
      for (const player of players) {
        await player.waitFor(p => p.snapshot.phase === "hero_intro");
        player.room.send("confirm_intro", {});
      }
      for (const player of players) {
        await player.waitFor(p => p.snapshot.phase === "bidding");
        player.room.send("place_bid", { bid: player === host ? 6 : 0 });
      }
      // Respond to any tied bids without depending on which hero the AI picked.
      while (true) {
        const { snapshot } = await host.waitFor(p => p.snapshot.phase === "landlord_reveal" ||
          (p.snapshot.bidTieRound > 0 && p.snapshot.bidEligibleSeats.includes(0) && p.snapshot.bids[0] === null));
        if (snapshot.phase === "landlord_reveal") break;
        host.room.send("place_bid", { bid: 0 });
        await host.waitFor(p => p.snapshot.phase !== "bidding" || p.snapshot.bids[0] !== null ||
          p.snapshot.bidTieRound !== snapshot.bidTieRound);
      }
      host.room.send("surrender", {});
      await host.waitFor(p => p.snapshot.phase === "round_end");
      host.room.send("rematch", {});
      if (i === 1) {
        await guest.waitFor(p => p.snapshot.phase === "round_end" && p.snapshot.seats[0].ready);
        await guest.room.leave(true);
      }
    }
    expect((await host.waitForError()).code).toBe("MATCH_FINISHED");
    expect(host.latest?.snapshot.phase).toBe("round_end");
    expect(host.latest?.snapshot.roundNumber).toBe(5);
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
    const draftPkt = await handle.waitFor((p) => p.snapshot.phase === "hero_draft");
    expect(draftPkt.snapshot.myDraftOptions).toHaveLength(3);
    room.send("pick_draft_hero", { characterId: draftPkt.snapshot.myDraftOptions[0] });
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

      if (snap.phase === "hero_draft" && snap.myDraftPick === null && snap.myDraftOptions[0]) {
        reconnectedRoom.send("pick_draft_hero", { characterId: snap.myDraftOptions[0] });
      } else if (snap.phase === "hero_intro" && !snap.introConfirmed[0]) {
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

    // Rematch starts Round 2 with a fresh 3-hero random draft!
    reconnectedRoom.send("rematch", {});
    const round2 = await handle.waitFor((p) => p.snapshot.roundNumber === 2 && p.snapshot.phase === "hero_draft");
    expect(round2.snapshot.myDraftOptions).toHaveLength(3);
    expect(new Set(round2.snapshot.myDraftOptions).size).toBe(3);
  }, 25_000);

  it("auto-picks a draft hero when the 30s hero_draft timer expires", async () => {
    runningServer = await createSkillPokerServer({
      port: 0,
      roomConfig: {
        heroDraftTimeoutMs: 250,
        aiThinkDelayMs: 20,
        landlordRevealMs: 80,
        turnTimeoutMs: 5_000,
        bidTimeoutMs: 5_000,
      },
    });

    const client = new ColyseusClient(runningServer.baseWsUrl);
    const room = await client.create("skill_poker", {
      mode: "create",
      playerName: "超时自动选将玩家",
      seed: 4242,
    });
    openRooms.push(room);
    const handle = new TestClientHandle(room);
    await handle.waitFor((p) => p.roomInfo.roomCode.length === 6);

    room.send("fill_ai_and_start", {});
    const draftPkt = await handle.waitFor((p) => p.snapshot.phase === "hero_draft");
    const expectedFallback = draftPkt.snapshot.myDraftOptions[0];
    expect(expectedFallback).toBeDefined();

    // Do NOT click pick_draft_hero -> server timer auto-picks and enters hero_intro!
    const introPkt = await handle.waitFor((p) => p.snapshot.phase === "hero_intro", 5_000);
    expect(introPkt.snapshot.seats[0].characterId).toBe(expectedFallback);
  }, 10_000);

  it("completes multi-human hero_draft, bidding, doubling, and turn_play over live WebSocket", async () => {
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
    const hostRoom = await client.create("skill_poker", {
      mode: "create",
      playerName: "房主玩家",
      seed: 12345,
    });
    openRooms.push(hostRoom);
    const host = new TestClientHandle(hostRoom);
    const init = await host.waitFor((p) => p.roomInfo.roomCode.length === 6);

    const lookupRes = await fetch(`${runningServer.baseHttpUrl}/rooms/code/${init.roomInfo.roomCode}`);
    const lookupBody = (await lookupRes.json()) as { roomId: string };
    const guestRoom = await client.joinById(lookupBody.roomId, {
      playerName: "访客玩家",
    });
    openRooms.push(guestRoom);
    const guest = new TestClientHandle(guestRoom);
    await guest.waitFor((p) => p.roomInfo.mySeat === 1);

    hostRoom.send("fill_ai_and_start", {});
    const hostDraft = await host.waitFor((p) => p.snapshot.phase === "hero_draft");
    const guestDraft = await guest.waitFor((p) => p.snapshot.phase === "hero_draft");
    const hostHero = hostDraft.snapshot.myDraftOptions[0]!;
    const guestHero = guestDraft.snapshot.myDraftOptions[0]!;
    hostRoom.send("pick_draft_hero", { characterId: hostHero });
    guestRoom.send("pick_draft_hero", { characterId: guestHero });

    const hostIntro = await host.waitFor((p) => p.snapshot.phase === "hero_intro");
    await guest.waitFor((p) => p.snapshot.phase === "hero_intro");
    expect(hostIntro.snapshot.seats[0].characterId).toBe(hostHero);
    expect(hostIntro.snapshot.seats[1].characterId).toBe(guestHero);
    hostRoom.send("confirm_intro", {});
    guestRoom.send("confirm_intro", {});

    await host.waitFor((p) => p.snapshot.phase === "bidding");
    await guest.waitFor((p) => p.snapshot.phase === "bidding");
    hostRoom.send("place_bid", { bid: 0 });
    guestRoom.send("place_bid", { bid: 6 });

    const bidDeadline = Date.now() + 6_000;
    while (guest.latest?.snapshot.phase === "bidding" && Date.now() < bidDeadline) {
      if (guest.latest.snapshot.bidEligibleSeats.includes(1) && guest.latest.snapshot.bids[1] === null) {
        guestRoom.send("place_bid", { bid: 6 });
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    const playDeadline = Date.now() + 8_000;
    while (host.latest?.snapshot.phase !== "turn_play" && Date.now() < playDeadline) {
      const hSnap = host.latest?.snapshot;
      const gSnap = guest.latest?.snapshot;
      if (hSnap?.phase === "doubling" && hSnap.currentSeat === 0) hostRoom.send("choose_double", { factor: 1 });
      if (gSnap?.phase === "doubling" && gSnap.currentSeat === 1) guestRoom.send("choose_double", { factor: 2 });
      if (hSnap?.phase === "decree_setup" && hSnap.currentSeat === 0) {
        hostRoom.send("choose_decree", { decreeId: decideCharlesDecree(hSnap) });
      }
      if (gSnap?.phase === "decree_setup" && gSnap.currentSeat === 1) {
        guestRoom.send("choose_decree", { decreeId: decideCharlesDecree(gSnap) });
      }
      if (hSnap?.phase === "trap_setup" && hSnap.currentSeat === 0) {
        hostRoom.send("confirm_traps", { cardIds: decidePallasTraps(hSnap) });
      }
      if (gSnap?.phase === "trap_setup" && gSnap.currentSeat === 1) {
        guestRoom.send("confirm_traps", { cardIds: decidePallasTraps(gSnap) });
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    const playSnap = await guest.waitFor((p) => p.snapshot.phase === "turn_play");
    expect(playSnap.snapshot.phase).toBe("turn_play");
    expect(playSnap.snapshot.landlordSeat).not.toBeNull();
  }, 20_000);
});
