// Authoring manager: the use cases of writing a pack in the app, for MCP clients (docs/Architecture/MCP-server.md,
// Pack authoring). Start a dev pack, write its files, check it as the packs engine reads packs, and install it in
// the pack library the way a .cpack goes in, so factories can use it. The dev packs access keeps the files.
import type { DevPackStore } from "../access/packs/dev-packs";
import { sha256 } from "../access/packs/archive";
import type { PackLibrary } from "../access/packs/library";
import type { DevPack, Events, ManagerImplementation, PackValidation } from "../contracts/managers";
import { readPackFiles, type PackContents } from "../engines/packs/files";
import { scaffoldPack } from "../engines/packs/scaffold";
import { fail, type Result } from "../contracts/result";
import { describeIssue } from "../utilities/issues";
import type { EventBus } from "../utilities/events";

export interface AuthoringManagerOptions {
  devPacks: DevPackStore;
  library: PackLibrary;
  bus: EventBus<Events>;
}

export function createAuthoringManager({
  devPacks,
  library,
  bus,
}: AuthoringManagerOptions): ManagerImplementation<"authoring"> {
  async function filesOf(packId: string): Promise<Record<string, string>> {
    const files = await devPacks.get(packId);
    if (files) return files;
    const known = await devPacks.list();
    const which = known.length > 0 ? `the dev packs are ${known.join(", ")}` : "there are no dev packs yet";
    throw new Error(`There is no dev pack '${packId}': ${which}`);
  }

  async function update(packId: string, change: (files: Record<string, string>) => void): Promise<DevPack> {
    const files = { ...(await filesOf(packId)) };
    change(files);
    await devPacks.put(packId, files);
    return listing(packId, files);
  }

  const missing = (packId: string, path: string) => new Error(`The dev pack '${packId}' has no file ${path}`);

  return {
    async listDevPacks() {
      const ids = await devPacks.list();
      return Promise.all(ids.map(async (packId) => listing(packId, await filesOf(packId))));
    },

    async readPackFile({ packId, path }) {
      const content = (await filesOf(packId))[path];
      if (content === undefined) throw missing(packId, path);
      return content;
    },

    async validatePack({ packId }) {
      const read = readPack(await filesOf(packId));
      return read.ok ? { issues: [], counts: counts(read.value) } : { issues: read.error };
    },

    async scaffoldPack({ packId, name, game, rate }) {
      if (await devPacks.get(packId)) throw new Error(`A dev pack '${packId}' exists already`);
      const files = scaffoldPack({ id: packId, name, game, rate });
      await devPacks.put(packId, files);
      return listing(packId, files);
    },

    writePackFile: ({ packId, path, content }) =>
      update(packId, (files) => {
        files[path] = content;
      }),

    deletePackFile: ({ packId, path }) =>
      update(packId, (files) => {
        if (files[path] === undefined) throw missing(packId, path);
        Reflect.deleteProperty(files, path);
      }),

    async installDevPack({ packId }) {
      const files = await filesOf(packId);
      const read = readPack(files);
      if (!read.ok) return { issues: read.error };
      const { manifest, data } = read.value;
      const installed = await library.install({
        manifest,
        data,
        hash: await hashOf(files),
        plugin: files[manifest.plugin] ?? "",
      });
      if (!installed.ok) return { issues: installed.error.map(describeIssue) };
      bus.publish("packsChanged", { packs: await library.list() });
      return { issues: [], counts: counts(read.value), installed: installed.value };
    },
  };
}

function listing(packId: string, files: Record<string, string>): DevPack {
  const paths = Object.keys(files).sort();
  return { packId, files: paths.map((path) => ({ path, size: files[path]?.length ?? 0 })) };
}

/** The pack as the packs engine reads it, with its problems described as file:line:column: what. */
function readPack(files: Record<string, string>): Result<PackContents, string[]> {
  const encoder = new TextEncoder();
  const bytes = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, encoder.encode(text)]));
  const read = readPackFiles(bytes);
  return read.ok ? read : fail(read.error.map(describeIssue));
}

function counts({ data }: PackContents): NonNullable<PackValidation["counts"]> {
  const { items, buildings, recipes, logistics, resources, starters } = data;
  return {
    items: items.length,
    buildings: buildings.length,
    recipes: recipes.length,
    logistics: logistics.length,
    resources: resources.length,
    starters: starters.length,
  };
}

/** A dev pack has no archive: its identity is the SHA-256 of its files, in path order. */
function hashOf(files: Record<string, string>): Promise<string> {
  const ordered = Object.keys(files)
    .sort()
    .map((path) => [path, files[path]]);
  return sha256(new TextEncoder().encode(JSON.stringify(ordered)));
}
