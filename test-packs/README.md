# Test packs

Packs that Carbonara doesn't ship: test games for trying add-ons (plugins, tools, MCP clients) against a real game's size and rules. Only `packs/` is bundled into the app; nothing here is. `tools/pack-cli/test-packs.test.ts` checks that each one still builds and validates.

Install one by building it and dropping the `.cpack` on the app:

```bash
pnpm carbonara-pack build test-packs/dyson-sphere-program   # dist/packs/dyson-sphere-program-0.1.0.cpack
```

| Pack                   | What it's for                                                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dyson-sphere-program` | Dyson Sphere Program 0.10: 176 items, 167 recipes, technologies as unlocks, and a plugin for proliferators. Written through the MCP pack authoring tools ([[CARB-141]]) |
