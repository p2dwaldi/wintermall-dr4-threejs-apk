import type { SaveSlotData, SignedSaveEnvelope } from "../types";

const SAVE_VERSION = 2;
const HMAC_SECRET = "WM-DR4-v2.0::CircularMall::KeyedSHA256::SandroWalder-Portable-2File-Integrity";

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalStringify).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + canonicalStringify(obj[k])).join(",") + "}";
}

function bytesToHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Portable 2-file (Autosave + Manual) keyed-SHA-256 tamper-proof save system per player.
 * Uses Web Crypto HMAC-SHA-256 so any modified field or signature is cleanly rejected.
 */
export class SignedSaveSystem {
  private keyPromise: Promise<CryptoKey> | null = null;

  private getKey(): Promise<CryptoKey> {
    if (!this.keyPromise) {
      const enc = new TextEncoder().encode(HMAC_SECRET);
      this.keyPromise = crypto.subtle.importKey(
        "raw",
        enc,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"]
      );
    }
    return this.keyPromise;
  }

  private storageKey(playerId: string, slotType: "autosave" | "manual"): string {
    return `wintermall_dr4_v2_${playerId}_${slotType}`;
  }

  public async sign(data: SaveSlotData): Promise<SignedSaveEnvelope> {
    const key = await this.getKey();
    const payload = new TextEncoder().encode(canonicalStringify(data));
    const sigBuf = await crypto.subtle.sign("HMAC", key, payload);
    return {
      data,
      signature: bytesToHex(sigBuf),
    };
  }

  public async verify(envelope: SignedSaveEnvelope): Promise<boolean> {
    if (!envelope || typeof envelope !== "object" || !envelope.data || typeof envelope.signature !== "string") {
      return false;
    }
    if (!/^[0-9a-f]{64}$/i.test(envelope.signature)) {
      return false;
    }
    const expected = await this.sign(envelope.data);
    // Constant-time string comparison
    const a = expected.signature;
    const b = envelope.signature.toLowerCase();
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  public async saveSlot(data: SaveSlotData): Promise<SignedSaveEnvelope> {
    const normalized: SaveSlotData = {
      ...data,
      version: SAVE_VERSION,
      savedAt: new Date().toISOString(),
    };
    const env = await this.sign(normalized);
    try {
      localStorage.setItem(this.storageKey(data.playerId, data.slotType), JSON.stringify(env));
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
    return env;
  }

  public async loadSlot(
    playerId: string,
    slotType: "autosave" | "manual"
  ): Promise<{ ok: true; data: SaveSlotData } | { ok: false; error: string }> {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.storageKey(playerId, slotType));
    } catch {
      return { ok: false, error: "STORAGE_UNAVAILABLE" };
    }
    if (!raw) return { ok: false, error: "SLOT_EMPTY" };
    return this.importSaveJson(raw, playerId);
  }

  public async exportSlotJson(playerId: string, slotType: "autosave" | "manual"): Promise<string | null> {
    try {
      return localStorage.getItem(this.storageKey(playerId, slotType));
    } catch {
      return null;
    }
  }

  public async importSaveJson(
    jsonText: string,
    expectedPlayerId?: string
  ): Promise<{ ok: true; data: SaveSlotData } | { ok: false; error: string }> {
    let parsed: SignedSaveEnvelope;
    try {
      parsed = JSON.parse(jsonText) as SignedSaveEnvelope;
    } catch {
      return { ok: false, error: "INVALID_JSON" };
    }
    const valid = await this.verify(parsed);
    if (!valid) {
      return { ok: false, error: "TAMPERED_OR_INVALID_SIGNATURE" };
    }
    if (expectedPlayerId && parsed.data.playerId !== expectedPlayerId) {
      return { ok: false, error: "PLAYER_ID_MISMATCH" };
    }
    return { ok: true, data: parsed.data };
  }

  public hasSlot(playerId: string, slotType: "autosave" | "manual"): boolean {
    try {
      return localStorage.getItem(this.storageKey(playerId, slotType)) !== null;
    } catch {
      return false;
    }
  }
}
