// Dev packs access: hides where the packs being written (through MCP's pack authoring tools) are kept. Each is its
// text files by path, one value per pack in a KeyValueStorage (IndexedDB on the web, the app data folder on the
// desktop), so writing one never touches the person's disk.
import type { KeyValueStorage } from "../../contracts/platform";

export interface DevPackStore {
  /** The ids of the dev packs, in order. */
  list(): Promise<string[]>;
  get(packId: string): Promise<Record<string, string> | undefined>;
  /** Replaces the pack's files as a whole. */
  put(packId: string, files: Record<string, string>): Promise<void>;
}

const PREFIX = "pack/";

export function createDevPackStore(storage: KeyValueStorage): DevPackStore {
  return {
    async list() {
      return (await storage.keys())
        .filter((key) => key.startsWith(PREFIX))
        .map((key) => key.slice(PREFIX.length))
        .sort();
    },
    get: async (packId) => (await storage.get(PREFIX + packId)) as Record<string, string> | undefined,
    put: (packId, files) => storage.set(PREFIX + packId, files),
  };
}
