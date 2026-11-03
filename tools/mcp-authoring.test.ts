// Writing a pack through MCP (docs/Architecture/MCP-server.md, Pack authoring) as a scripted session, end to end
// on the TypeScript side: the scripted client sends each call as the Rust server does, through the webview's bridge
// and its permissions, to the real authoring, packs, workspace and planning managers, the pack library and the
// solver. The client starts a dev pack, writes a small smelting chain, fixes what validation finds, installs it,
// and plans with it in a factory the person opens.
import { readFileSync } from "node:fs";
import ELK from "elkjs/lib/elk.bundled.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createDevPackStore } from "../src/access/packs/dev-packs";
import { createPackLibrary } from "../src/access/packs/library";
import { createMemoryProposalStore } from "../src/access/proposals/memory";
import { createPreferenceStore } from "../src/access/preferences/preferences";
import { createMcpAccess } from "../src/client/features/mcp/access";
import { startMcpBridge } from "../src/client/features/mcp/bridge";
import type { DocumentStore, OpenDocument } from "../src/contracts/access";
import {
  managers as contracts,
  type DevPack,
  type DevPackInstall,
  type Events,
  type PackInfo,
  type PackValidation,
  type Proposal,
} from "../src/contracts/managers";
import type { Result } from "../src/contracts/result";
import type { Request, Response } from "../src/contracts/rpc";
import { loadSolver } from "../src/engines/solver";
import { createAuthoringManager } from "../src/managers/authoring";
import { createPacksManager } from "../src/managers/packs";
import { createPlanningManager } from "../src/managers/planning";
import { createWorkspaceManager } from "../src/managers/workspace";
import { createEventBus } from "../src/utilities/events";
import { createMemoryKeyValueStorage } from "../src/utilities/memory-key-value";
import { connect, createDispatcher, type Transport } from "../src/utilities/rpc";
import { buildManifest } from "./mcp-tools";

/** Node imports data URLs; the app loads an installed plugin from a Blob URL in its sandbox. */
const loadModule = (source: string) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`);

function memoryDocuments(): DocumentStore {
  const open = new Map<string, OpenDocument>();
  return {
    list: () =>
      [...open.values()].map(({ document, version }) => ({
        id: document.id,
        name: document.name,
        packId: document.pack.id,
        version,
      })),
    get: (documentId) => open.get(documentId),
    put(document) {
      const stored = { document, version: (open.get(document.id)?.version ?? 0) + 1 };
      open.set(document.id, stored);
      return stored;
    },
    remove: (documentId) => void open.delete(documentId),
    recent: () => [],
    takeRecent: () => undefined,
  };
}

/** Carbonara with no packs installed, its MCP bridge, and a scripted client that talks to it like the server. */
function carbonara() {
  const bus = createEventBus<Events>();
  const documents = memoryDocuments();
  const proposals = createMemoryProposalStore();
  const library = createPackLibrary({ builtIns: [], storage: createMemoryKeyValueStorage(), loadModule });
  let nextId = 1;
  const newId = () => `id-${nextId++}`;
  const dispatch = createDispatcher(contracts, {
    workspace: createWorkspaceManager({
      documents,
      packs: library,
      preferences: createPreferenceStore(createMemoryKeyValueStorage()),
      events: bus,
      newId,
    }),
    packs: createPacksManager({ library, bus }),
    planning: createPlanningManager({ documents, packs: library, proposals, events: bus, layout: new ELK() }),
    authoring: createAuthoringManager({ devPacks: createDevPackStore(createMemoryKeyValueStorage()), library, bus }),
  });
  const backendListeners: ((message: unknown) => void)[] = [];
  const backend = connect(contracts, {
    send: (message) =>
      void dispatch(message as Request).then((response) => backendListeners.forEach((listener) => listener(response))),
    listen: (listener) => backendListeners.push(listener),
  });

  const access = createMcpAccess();
  let activeTab: string | null = null;
  let toBridge: (message: unknown) => void = () => undefined;
  const answers = new Map<number, (response: Response) => void>();
  const shell: Transport = {
    send: (message) => answers.get((message as Response).id)?.(message as Response),
    listen: (listener) => (toBridge = listener),
  };
  startMcpBridge({ transport: shell, contracts, backend, activeDocumentId: () => activeTab, access });

  const manifest = buildManifest(contracts);
  let nextCall = 1;
  const client = {
    call: async <T = unknown>(
      tool: string,
      args: object = {},
    ): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
      const entry = manifest.tools.find(({ name }) => name === tool);
      if (!entry) throw new Error(`The server has no tool ${tool}`);
      const id = nextCall++;
      const response = await new Promise<Response>((resolve) => {
        answers.set(id, resolve);
        toBridge({ id, tool, manager: entry.manager, method: entry.method, args });
      });
      return response.ok
        ? { ok: true, value: JSON.parse(JSON.stringify(response.value)) as T }
        : { ok: false, error: response.error.message };
    },
  };
  return {
    client,
    access,
    /** The person opens a new factory with a pack in a tab. */
    async openFactory(name: string, packId: string) {
      const info = await backend.workspace.createDocument({ name, packId });
      activeTab = info.id;
      return info;
    },
  };
}

function expectOk<T>(answer: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!answer.ok) throw new Error(`Expected a value, got: ${answer.error}`);
  return answer.value;
}

const ITEMS = `units: { rate: per_minute }
items:
  - { id: iron-ore, name: Iron Ore, form: solid }
  - { id: iron-ingot, name: Iron Ingot, form: solid }
  - { id: gear, name: Gear, form: solid }
`;
const BUILDINGS = `buildings:
  - { id: arc-smelter, name: Arc Smelter, power: { consume: 0.36 } }
  - { id: assembler-mk1, name: Assembling Machine Mk.I, speed: 0.75, power: { consume: 0.27 } }
`;
/** The gear recipe names the assembler by a wrong id; validation should point at it. */
const RECIPES = `recipes:
  - { id: iron-ingot, buildings: [arc-smelter], time: 1, in: { iron-ore: 1 }, out: { iron-ingot: 1 } }
  - { id: gear, buildings: [assembler], time: 1, in: { iron-ingot: 1 }, out: { gear: 1 } }
`;

beforeAll(async () => {
  await loadSolver(readFileSync(new URL("../src/engines/solver/wasm/solver_bg.wasm", import.meta.url)));
});

describe("Writing a pack through MCP", () => {
  it("scaffolds, fixes, installs and plans with a pack, once the person allows pack authoring", async () => {
    const { client, access, openFactory } = carbonara();

    // Writing is refused until the person switches Pack authoring on; reading is not.
    const refused = await client.call("scaffold_pack", { packId: "dsp", name: "Dyson Sphere Program" });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Pack authoring") });
    expect(expectOk(await client.call<DevPack[]>("list_dev_packs"))).toEqual([]);
    access.allow("authoring", true);

    const scaffolded = expectOk(
      await client.call<DevPack>("scaffold_pack", {
        packId: "dsp",
        name: "Dyson Sphere Program",
        game: { name: "Dyson Sphere Program" },
        rate: "per_minute",
      }),
    );
    expect(scaffolded.files.map(({ path }) => path)).toContain("data/recipes.yaml");

    for (const [path, content] of [
      ["data/items.yaml", ITEMS],
      ["data/buildings.yaml", BUILDINGS],
      ["data/recipes.yaml", RECIPES],
    ] as const) {
      expectOk(await client.call("write_pack_file", { packId: "dsp", path, content }));
    }
    // Only the pack's own files can be written.
    const outside = await client.call("write_pack_file", { packId: "dsp", path: "../evil.js", content: "" });
    expect(outside.ok).toBe(false);

    // Validation points at the wrong building id; installing waits for the fix.
    const checked = expectOk(await client.call<PackValidation>("validate_pack", { packId: "dsp" }));
    expect(checked.issues).toHaveLength(1);
    expect(checked.issues[0]).toMatch(/^data\/recipes\.yaml:3:\d+: .*assembler/);
    expect(
      expectOk(await client.call<DevPackInstall>("install_dev_pack", { packId: "dsp" })).installed,
    ).toBeUndefined();
    const recipes = expectOk(await client.call<string>("read_pack_file", { packId: "dsp", path: "data/recipes.yaml" }));
    expectOk(
      await client.call("write_pack_file", {
        packId: "dsp",
        path: "data/recipes.yaml",
        content: recipes.replace("[assembler]", "[assembler-mk1]"),
      }),
    );

    const installed = expectOk(await client.call<DevPackInstall>("install_dev_pack", { packId: "dsp" }));
    expect(installed.issues).toEqual([]);
    expect(installed.counts).toMatchObject({ items: 3, buildings: 2, recipes: 2 });
    const packs = expectOk(await client.call<PackInfo[]>("list_packs"));
    expect(packs.map((pack) => pack.manifest.id)).toEqual(["dsp"]);

    // The person starts a factory with it; the client plans a gear a second.
    await openFactory("Gears", "dsp");
    access.allow("plan", true);
    const planned = expectOk(
      await client.call<Result<Proposal>>("plan_production", {
        documentId: "active",
        targets: [{ item: "gear", perSecond: 1 }],
      }),
    );
    if (!planned.ok) throw new Error(planned.error.map(({ message }) => message).join("\n"));
    // A gear a second takes 1.33 assemblers at speed 0.75 (2, rounded up per node) and 1 smelter, from 1 ore a second.
    expect(planned.value.summary.buildings).toEqual({ "assembler-mk1": 2, "arc-smelter": 1 });
    expect(planned.value.summary.raw["iron-ore"]).toBeCloseTo(1);
  });
});
