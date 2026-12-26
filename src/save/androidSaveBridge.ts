/**
 * Wave 23 (Thea): Capacitor Native Android Filesystem Save Bridge with clean Web fallback.
 * Zero static @capacitor/filesystem imports -> 100% clean Web/Vite build!
 * Preserves HMAC-SHA-256 SignedSaveEnvelope 1:1.
 */
export type SaveSlotType = "autosave" | "manual";

export type SaveBackendKind =
  | "capacitor-documents"
  | "capacitor-data"
  | "web-localstorage"
  | "none";

export interface SaveWriteResult {
  ok: boolean;
  backend: SaveBackendKind;
  pathOrKey: string;
  error?: string;
}

export interface SaveReadResult {
  ok: boolean;
  backend: SaveBackendKind;
  rawJson: string | null;
  pathOrKey: string;
  error?: string;
}

interface CapacitorFilesystemPluginLike {
  writeFile(opts: {
    path: string;
    data: string;
    directory?: "DOCUMENTS" | "DATA";
    encoding?: "utf8";
    recursive?: boolean;
  }): Promise<{ uri?: string }>;
  readFile(opts: {
    path: string;
    directory?: "DOCUMENTS" | "DATA";
    encoding?: "utf8";
  }): Promise<{ data: string | Blob }>;
  deleteFile?(opts: {
    path: string;
    directory?: "DOCUMENTS" | "DATA";
  }): Promise<void>;
}

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPluginLike;
  };
}

export const ANDROID_SAVE_DIR = "WintermallDR4";

export const ANDROID_SAVE_PATHS: Readonly<Record<SaveSlotType, string>> = {
  autosave: `${ANDROID_SAVE_DIR}/autosave.wmdr4.json`,
  manual: `${ANDROID_SAVE_DIR}/manual.wmdr4.json`,
};

export function webStorageKey(playerId: string, slotType: SaveSlotType): string {
  return `wintermall_dr4_v2_${playerId}_${slotType}`;
}

export function getCapacitorFilesystem(): CapacitorFilesystemPluginLike | null {
  const cap = (globalThis as { Capacitor?: CapacitorGlobalLike }).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) {
    return null;
  }
  const fs = cap.Plugins?.Filesystem;
  if (!fs || typeof fs.writeFile !== "function" || typeof fs.readFile !== "function") {
    return null;
  }
  return fs;
}

export function isAndroidSaveBridgeActive(): boolean {
  return getCapacitorFilesystem() !== null;
}

async function normalizeReadData(data: string | Blob): Promise<string> {
  if (typeof data === "string") return data;
  return data.text();
}

function writeLocalStorageSafe(key: string, value: string): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function readLocalStorageSafe(key: string): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function writeSignedSaveRaw(
  playerId: string,
  slotType: SaveSlotType,
  signedJson: string
): Promise<SaveWriteResult> {
  const lsKey = webStorageKey(playerId, slotType);
  const nativePath = ANDROID_SAVE_PATHS[slotType];
  const fs = getCapacitorFilesystem();

  if (fs) {
    try {
      await fs.writeFile({
        path: nativePath,
        data: signedJson,
        directory: "DOCUMENTS",
        encoding: "utf8",
        recursive: true,
      });
      writeLocalStorageSafe(lsKey, signedJson);
      return { ok: true, backend: "capacitor-documents", pathOrKey: nativePath };
    } catch {
      try {
        await fs.writeFile({
          path: nativePath,
          data: signedJson,
          directory: "DATA",
          encoding: "utf8",
          recursive: true,
        });
        writeLocalStorageSafe(lsKey, signedJson);
        return { ok: true, backend: "capacitor-data", pathOrKey: nativePath };
      } catch (err) {
        const cached = writeLocalStorageSafe(lsKey, signedJson);
        return {
          ok: cached,
          backend: cached ? "web-localstorage" : "none",
          pathOrKey: cached ? lsKey : nativePath,
          error: err instanceof Error ? err.message : "NATIVE_WRITE_FAILED",
        };
      }
    }
  }

  const ok = writeLocalStorageSafe(lsKey, signedJson);
  return {
    ok,
    backend: ok ? "web-localstorage" : "none",
    pathOrKey: lsKey,
    error: ok ? undefined : "LOCALSTORAGE_UNAVAILABLE",
  };
}

export async function readSignedSaveRaw(
  playerId: string,
  slotType: SaveSlotType
): Promise<SaveReadResult> {
  const lsKey = webStorageKey(playerId, slotType);
  const nativePath = ANDROID_SAVE_PATHS[slotType];
  const fs = getCapacitorFilesystem();

  if (fs) {
    for (const dir of ["DOCUMENTS", "DATA"] as const) {
      try {
        const res = await fs.readFile({
          path: nativePath,
          directory: dir,
          encoding: "utf8",
        });
        const rawJson = await normalizeReadData(res.data);
        if (rawJson && rawJson.length > 0) {
          return {
            ok: true,
            backend: dir === "DOCUMENTS" ? "capacitor-documents" : "capacitor-data",
            rawJson,
            pathOrKey: nativePath,
          };
        }
      } catch {
        // Fallback to next backend
      }
    }
  }

  const cached = readLocalStorageSafe(lsKey);
  if (cached) {
    return {
      ok: true,
      backend: "web-localstorage",
      rawJson: cached,
      pathOrKey: lsKey,
    };
  }

  return {
    ok: false,
    backend: "none",
    rawJson: null,
    pathOrKey: fs ? nativePath : lsKey,
    error: "SLOT_EMPTY",
  };
}

export async function exportSignedSaveBundle(
  playerId: string,
  slotType: SaveSlotType
): Promise<{ ok: boolean; filename: string; json: string | null; backend: SaveBackendKind }> {
  const res = await readSignedSaveRaw(playerId, slotType);
  return {
    ok: res.ok && res.rawJson !== null,
    filename: `${slotType}.wmdr4.json`,
    json: res.rawJson,
    backend: res.backend,
  };
}

export async function importSignedSaveBundle(
  playerId: string,
  slotType: SaveSlotType,
  rawJson: string
): Promise<SaveWriteResult> {
  return writeSignedSaveRaw(playerId, slotType, rawJson);
}
