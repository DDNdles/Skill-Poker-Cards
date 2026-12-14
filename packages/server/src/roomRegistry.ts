export interface RoomDirectoryEntry {
  readonly roomId: string;
  readonly roomCode: string;
  readonly createdAt: number;
}

export class RoomCodeRegistry {
  private readonly byCode = new Map<string, RoomDirectoryEntry>();
  private readonly byRoomId = new Map<string, string>();

  allocateCode(roomId: string, preferredCode?: string): string {
    if (preferredCode && /^[0-9]{6}$/.test(preferredCode) && !this.byCode.has(preferredCode)) {
      this.register(roomId, preferredCode);
      return preferredCode;
    }
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      if (!this.byCode.has(code)) {
        this.register(roomId, code);
        return code;
      }
    }
    const fallback = String(Date.now()).slice(-6);
    this.register(roomId, fallback);
    return fallback;
  }

  private register(roomId: string, roomCode: string): void {
    this.byCode.set(roomCode, { roomId, roomCode, createdAt: Date.now() });
    this.byRoomId.set(roomId, roomCode);
  }

  lookupByCode(roomCode: string): RoomDirectoryEntry | undefined {
    return this.byCode.get(roomCode.trim());
  }

  releaseByRoomId(roomId: string): void {
    const code = this.byRoomId.get(roomId);
    if (code) {
      this.byCode.delete(code);
      this.byRoomId.delete(roomId);
    }
  }

  get activeCount(): number {
    return this.byRoomId.size;
  }
}

export const defaultRoomRegistry = new RoomCodeRegistry();
