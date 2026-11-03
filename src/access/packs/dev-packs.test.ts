import { describe, expect, it } from "vitest";
import { createMemoryKeyValueStorage } from "../../utilities/memory-key-value";
import { createDevPackStore } from "./dev-packs";

describe("the dev pack store", () => {
  it("keeps each dev pack's files under its id, and lists the ids in order", async () => {
    const store = createDevPackStore(createMemoryKeyValueStorage());
    await store.put("zeta", { "manifest.yaml": "id: zeta" });
    await store.put("alpha", { "manifest.yaml": "id: alpha", "README.md": "# Alpha" });
    expect(await store.list()).toEqual(["alpha", "zeta"]);
    expect(await store.get("alpha")).toEqual({ "manifest.yaml": "id: alpha", "README.md": "# Alpha" });
  });

  it("replaces a pack's files as a whole", async () => {
    const store = createDevPackStore(createMemoryKeyValueStorage());
    await store.put("a", { "manifest.yaml": "one", "README.md": "x" });
    await store.put("a", { "manifest.yaml": "two" });
    expect(await store.get("a")).toEqual({ "manifest.yaml": "two" });
  });

  it("knows nothing of packs it doesn't keep", async () => {
    expect(await createDevPackStore(createMemoryKeyValueStorage()).get("nope")).toBeUndefined();
  });

  it("survives on the storage it is given", async () => {
    const storage = createMemoryKeyValueStorage();
    await createDevPackStore(storage).put("a", { "manifest.yaml": "id: a" });
    expect(await createDevPackStore(storage).get("a")).toEqual({ "manifest.yaml": "id: a" });
  });
});
