import { describe, expect, it } from "vitest";
import { readPackFiles } from "./files";
import { PACK_FORMAT } from "./format";
import { scaffoldPack } from "./scaffold";

const bytes = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)]));

describe("scaffoldPack", () => {
  it("makes a valid, empty pack with the given id, name and game", () => {
    const files = scaffoldPack({ id: "dyson", name: "Dyson Sphere Program", game: { name: "Dyson Sphere Program" } });
    const pack = readPackFiles(bytes(files));
    expect(pack.ok).toBe(true);
    if (!pack.ok) return;
    expect(pack.value.manifest).toMatchObject({
      id: "dyson",
      name: "Dyson Sphere Program",
      version: "0.1.0",
      game: { name: "Dyson Sphere Program" },
      plugin: "plugin/index.js",
    });
    expect(pack.value.data.items).toEqual([]);
    expect(pack.value.data.recipes).toEqual([]);
  });

  it("asks for this pack format, and the rate unit given", () => {
    const files = scaffoldPack({ id: "dyson", name: "Dyson", rate: "per_minute" });
    const [major, minor] = PACK_FORMAT.split(".");
    expect(files["manifest.yaml"]).toContain(`engine: ^${major}.${minor}`);
    const pack = readPackFiles(bytes(files));
    expect(pack.ok && pack.value.data.units.rate).toBe("per_minute");
  });

  it("has a data file per section, a plugin, a readme and credits", () => {
    expect(Object.keys(scaffoldPack({ id: "a", name: "A" })).sort()).toEqual([
      "CREDITS.md",
      "README.md",
      "data/buildings.yaml",
      "data/items.yaml",
      "data/logistics.yaml",
      "data/recipes.yaml",
      "data/resources.yaml",
      "manifest.yaml",
      "plugin/index.js",
    ]);
  });

  it("quotes names YAML would read as something else", () => {
    const files = scaffoldPack({ id: "a", name: "Yes: No # maybe", game: { name: "true", version: "1.0" } });
    const pack = readPackFiles(bytes(files));
    expect(pack.ok && pack.value.manifest).toMatchObject({
      name: "Yes: No # maybe",
      game: { name: "true", version: "1.0" },
    });
  });
});
