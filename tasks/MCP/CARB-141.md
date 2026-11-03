---
id: CARB-141
title: Author packs through MCP
type: feature
status: done
priority: high
assignee: h3ll5ur7er
labels: [mcp, packs]
wave: "4"
milestone: "M5 Daily driver"
---

The owner wants to test how well an MCP client can create a new game's data (Dyson Sphere Program first). The MCP server reads packs but can't write one: the authoring tools in [[Architecture/MCP server]] were planned with [[CARB-72]] and never built.

A **dev pack** is a pack in the making, kept in the app's storage as text files (manifest, data, starters, a single-file JavaScript plugin, README, credits). The tools write only there, so they never touch the person's disk. Installing it validates it with the packs engine and puts it in the pack library the way a `.cpack` goes in, plugin sandbox included.

**Done when** an MCP client, once the person switches *Pack authoring* on, can scaffold a pack, write and read its files, validate it with issues that point at file, line and column, and install it so a factory can use it; the desktop app does this end to end in a test session, and the docs say how.

- [x] Packs engine: scaffold a new pack's files; the contract's `DevPackPath` says which files a dev pack may have
- [x] Access: the dev pack store (one value per pack in a `KeyValueStorage`)
- [x] Authoring manager and contract: `list_dev_packs`, `read_pack_file`, `validate_pack` (Read); `scaffold_pack`, `write_pack_file`, `delete_pack_file`, `install_dev_pack` (Pack authoring)
- [x] Wired into the web and desktop backends; `pnpm mcp:tools`; the `create_pack` prompt uses the tools
- [x] A scripted MCP session through the bridge and its permissions (like [[CARB-63]])
- [x] Run the desktop app in a container and author a Dyson Sphere Program pack through its MCP server; report what the tools lack
- [x] Docs: [[Architecture/MCP server]], [[Guides/Pack authoring]]
- [x] Found on the way: installing a pack again didn't reach open factories (the analysis manager kept the old compile, the client its pack data and same-version results); now it does
- [x] What the tools lack goes to [[CARB-142]]
- [x] The pack it wrote is kept as a test game, not shipped: `test-packs/dyson-sphere-program` ([[Architecture/Game packs#Test packs]])
