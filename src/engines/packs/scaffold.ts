// A new pack's files: a valid, empty pack to fill in, with a data file per section and a plugin that does nothing.
// Pure: the authoring manager keeps the files as a dev pack (docs/Architecture/MCP-server.md, Pack authoring).
import type { RateUnit } from "../../contracts/pack";
import { PACK_FORMAT } from "./format";

export interface ScaffoldOptions {
  id: string;
  name: string;
  game?: { name: string; version?: string | undefined } | undefined;
  /** The unit the pack's rates (belt capacities) are written in; per second by default. */
  rate?: RateUnit | undefined;
}

/** A string as YAML reads it back exactly: JSON's quoting is valid YAML. */
const quoted = (text: string) => JSON.stringify(text);

export function scaffoldPack({ id, name, game, rate = "per_second" }: ScaffoldOptions): Record<string, string> {
  const [major, minor] = PACK_FORMAT.split(".");
  const gameLine = game
    ? `game: { name: ${quoted(game.name)}${game.version ? `, version: ${quoted(game.version)}` : ""} }\n`
    : "";
  return {
    "manifest.yaml": `id: ${id}
name: ${quoted(name)}
version: 0.1.0
engine: ^${major}.${minor}
${gameLine}data: data/
plugin: plugin/index.js
`,
    // Every file in data/ is merged in name order; the schema is the resource carbonara://schemas/pack-data.json.
    "data/items.yaml": `# Items: { id, name, form: solid | fluid, aliases? }. Rates are written ${rate.replace("_", " ")}.
units: { rate: ${rate} }

items: []
`,
    "data/buildings.yaml": `# Buildings: { id, name, speed? (crafting speed, 1 by default), power?: { consume?, produce? } (MW),
# fields? (settings the plugin reads) }.
buildings: []
`,
    "data/recipes.yaml": `# Recipes: { id, name?, buildings: [building ids, the default first], time (seconds per craft),
# in: { item: amount per craft }, out: { item: amount per craft }, tags?, category?, unlock? }. Headings for the
# recipe browser go in categories: and unlocks: lists of { id, name, section? }.
recipes: []
`,
    "data/logistics.yaml": `# Belts and pipes: { id, name?, carries: solid | fluid, capacity (in the pack's rate unit) }.
logistics: []
`,
    "data/resources.yaml": `# Raw resources: { item, limit? (the most the map yields, in the pack's rate unit), extractors? }.
resources: []
`,
    "plugin/index.js": `// The pack's plugin: one JavaScript module whose default export implements the plugin API
// (carbonara://docs/plugin-api.ts). Only the id is required; add hooks for rules the data can't express.
export default { id: ${quoted(id)} };
`,
    "README.md": `# ${name}

A Carbonara game pack${game ? ` for ${game.name}` : ""}.
`,
    "CREDITS.md": `# Credits

Where the data comes from, and whose permission covers it.
`,
  };
}
