// The test packs (test-packs/README.md): games Carbonara doesn't ship, kept valid as the pack format moves on.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeIssue } from "../../src/utilities/issues";
import { packFolder } from "./build";
import { findPackFolders } from "./vite-plugin";

const loadModule = (source: string) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`);
const folders = findPackFolders("test-packs", false);

describe("the test packs", () => {
  it("are there, and none of them ships with the app", () => {
    expect(folders.map((folder) => folder.split("/").at(-1))).toContain("dyson-sphere-program");
    const shipped = findPackFolders("packs", true).map((folder) => folder.split("/").at(-1));
    for (const folder of folders) expect(shipped).not.toContain(folder.split("/").at(-1));
  });

  it.each(folders)("%s builds, validates and loads its plugin", async (folder) => {
    const built = await packFolder(folder);
    if (!built.ok) throw new Error(built.error.map(describeIssue).join("\n"));
    const { manifest } = built.value.contents;
    const plugin = await loadModule(readFileSync(join(folder, manifest.plugin), "utf8"));
    expect(plugin.default.id).toBe(manifest.id);
  });
});
