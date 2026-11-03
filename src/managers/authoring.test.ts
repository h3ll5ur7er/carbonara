import { describe, expect, it } from "vitest";
import { createDevPackStore } from "../access/packs/dev-packs";
import { createPackLibrary } from "../access/packs/library";
import type { Events, PackInfo } from "../contracts/managers";
import { createEventBus } from "../utilities/events";
import { createMemoryKeyValueStorage } from "../utilities/memory-key-value";
import { createAuthoringManager } from "./authoring";

const loadModule = (source: string) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`);

function setup() {
  const bus = createEventBus<Events>();
  const announced: PackInfo[][] = [];
  bus.subscribe("packsChanged", ({ packs }) => announced.push(packs));
  const library = createPackLibrary({ builtIns: [], storage: createMemoryKeyValueStorage(), loadModule });
  const devPacks = createDevPackStore(createMemoryKeyValueStorage());
  return { authoring: createAuthoringManager({ devPacks, library, bus }), library, announced };
}

const ITEMS = `units: { rate: per_minute }
items:
  - { id: iron-ore, name: Iron Ore, form: solid }
  - { id: iron-ingot, name: Iron Ingot, form: solid }
`;
const BUILDINGS = "buildings:\n  - { id: smelter, name: Arc Smelter }\n";
const RECIPES = `recipes:
  - { id: iron-ingot, buildings: [smelter], time: 1, in: { iron-ore: 1 }, out: { iron-ingot: 1 } }
`;

async function smelting() {
  const context = setup();
  const { authoring } = context;
  await authoring.scaffoldPack({ packId: "dsp", name: "Dyson Sphere Program", rate: "per_minute" });
  await authoring.writePackFile({ packId: "dsp", path: "data/items.yaml", content: ITEMS });
  await authoring.writePackFile({ packId: "dsp", path: "data/buildings.yaml", content: BUILDINGS });
  await authoring.writePackFile({ packId: "dsp", path: "data/recipes.yaml", content: RECIPES });
  return context;
}

describe("the authoring manager", () => {
  it("scaffolds a dev pack and lists it with its files", async () => {
    const { authoring } = setup();
    const pack = await authoring.scaffoldPack({ packId: "dsp", name: "Dyson Sphere Program", rate: "per_second" });
    expect(pack.packId).toBe("dsp");
    expect(pack.files.map((file) => file.path)).toContain("manifest.yaml");
    expect(await authoring.listDevPacks({})).toEqual([pack]);
    expect(await authoring.readPackFile({ packId: "dsp", path: "manifest.yaml" })).toContain("id: dsp");
  });

  it("won't scaffold over a dev pack that exists", async () => {
    const { authoring } = setup();
    await authoring.scaffoldPack({ packId: "dsp", name: "A", rate: "per_second" });
    await expect(authoring.scaffoldPack({ packId: "dsp", name: "B", rate: "per_second" })).rejects.toThrow(
      "A dev pack 'dsp' exists already",
    );
  });

  it("writes, replaces and deletes files, keeping them in path order", async () => {
    const { authoring } = setup();
    await authoring.scaffoldPack({ packId: "dsp", name: "A", rate: "per_second" });
    await authoring.writePackFile({ packId: "dsp", path: "data/a-more.yaml", content: "items: []\n" });
    const written = await authoring.writePackFile({ packId: "dsp", path: "data/a-more.yaml", content: "items: [] \n" });
    expect(written.files.find((file) => file.path === "data/a-more.yaml")?.size).toBe(11);
    expect(written.files.map((file) => file.path)).toEqual([...written.files.map((file) => file.path)].sort());
    const deleted = await authoring.deletePackFile({ packId: "dsp", path: "data/a-more.yaml" });
    expect(deleted.files.map((file) => file.path)).not.toContain("data/a-more.yaml");
  });

  it("says which dev packs exist when one isn't there, and which file isn't", async () => {
    const { authoring } = setup();
    await expect(authoring.readPackFile({ packId: "nope", path: "manifest.yaml" })).rejects.toThrow(
      "There is no dev pack 'nope'",
    );
    await authoring.scaffoldPack({ packId: "dsp", name: "A", rate: "per_second" });
    await expect(authoring.readPackFile({ packId: "dsp", path: "data/x.yaml" })).rejects.toThrow(
      "The dev pack 'dsp' has no file data/x.yaml",
    );
    await expect(authoring.deletePackFile({ packId: "dsp", path: "data/x.yaml" })).rejects.toThrow(
      "The dev pack 'dsp' has no file data/x.yaml",
    );
  });

  it("validates a pack and counts what it holds", async () => {
    const { authoring } = await smelting();
    expect(await authoring.validatePack({ packId: "dsp" })).toEqual({
      issues: [],
      counts: { items: 2, buildings: 1, recipes: 1, logistics: 0, resources: 0, starters: 0 },
    });
  });

  it("points at the file, line and column of each problem", async () => {
    const { authoring } = await smelting();
    await authoring.writePackFile({
      packId: "dsp",
      path: "data/recipes.yaml",
      content: `recipes:\n  - { id: iron-ingot, buildings: [smelter], time: 1, in: { iron-ore: 1 }, out: { steel: 1 } }\n`,
    });
    const { issues, counts } = await authoring.validatePack({ packId: "dsp" });
    expect(counts).toBeUndefined();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/^data\/recipes\.yaml:2:\d+: .*steel/);
  });

  it("installs a valid dev pack in the library, and says the packs changed", async () => {
    const { authoring, library, announced } = await smelting();
    const result = await authoring.installDevPack({ packId: "dsp" });
    expect(result.issues).toEqual([]);
    expect(result.installed).toMatchObject({ manifest: { id: "dsp" }, builtIn: false });
    expect((await library.get("dsp"))?.data.recipes.map((recipe) => recipe.id)).toEqual(["iron-ingot"]);
    expect(announced.at(-1)?.map((info) => info.manifest.id)).toEqual(["dsp"]);
  });

  it("installs the new version after a change, as a new hash", async () => {
    const { authoring, library } = await smelting();
    const first = await authoring.installDevPack({ packId: "dsp" });
    await authoring.writePackFile({
      packId: "dsp",
      path: "data/buildings.yaml",
      content: "buildings:\n  - { id: smelter, name: Smelter, speed: 2 }\n",
    });
    const second = await authoring.installDevPack({ packId: "dsp" });
    expect(second.installed?.hash).not.toBe(first.installed?.hash);
    expect((await library.get("dsp"))?.data.buildings[0]?.speed).toBe(2);
  });

  it("installs nothing while the pack has problems, and says what they are", async () => {
    const { authoring, library, announced } = await smelting();
    await authoring.writePackFile({ packId: "dsp", path: "manifest.yaml", content: "id: dsp\n" });
    const result = await authoring.installDevPack({ packId: "dsp" });
    expect(result.installed).toBeUndefined();
    expect(result.issues[0]).toMatch(/^manifest\.yaml:1:1: name/);
    expect(await library.list()).toEqual([]);
    expect(announced).toEqual([]);
  });

  it("reports a plugin that doesn't load as a problem of its file", async () => {
    const { authoring } = await smelting();
    await authoring.writePackFile({ packId: "dsp", path: "plugin/index.js", content: "export default 42;" });
    const result = await authoring.installDevPack({ packId: "dsp" });
    expect(result.installed).toBeUndefined();
    expect(result.issues[0]).toMatch(/^plugin\/index\.js: /);
  });
});
