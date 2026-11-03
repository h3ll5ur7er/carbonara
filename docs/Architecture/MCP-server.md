# MCP server

The desktop app runs an MCP server, so any MCP client (Claude Desktop, Claude Code and others) can read and edit your factories and help you build packs. The aim is that "create a steel smelting setup that produces 2 full yellow belts" just works.

The MCP server is a **client** in the [[Architecture]] sense: it calls the same managers the UI calls, and nothing else.

[TOC]

## How it's built

- The server is the crate [[crates/mcp]] (Rust, `rmcp` 3.8), which the Tauri shell runs. It serves Streamable HTTP on `127.0.0.1` with a per-install token. `carbonara mcp` is a stdio bridge in the same binary for clients that only launch stdio servers. A settings panel offers one-click "copy config" snippets for common clients.
- Each tool call is forwarded to the client's connector and from there, as an ordinary RPC call, to the managers in the backend worker. If the app isn't running, tools return a clear error.

```mermaid
sequenceDiagram
  participant C as MCP client
  participant S as stdio bridge (carbonara mcp)
  participant H as HTTP server (crates/mcp, in the Tauri shell)
  participant W as Webview: MCP bridge (src/client/features/mcp)
  participant M as Managers (backend worker)
  C->>S: tools/call (stdio clients only)
  S->>H: tools/call + Bearer token
  C->>H: tools/call + Bearer token (HTTP clients)
  H->>W: {id, tool, manager, method, args} (MessageBridge)
  W->>W: permission check, "active" → tab on screen, "AI: " label
  W->>M: RPC {manager, method, args} through the connector
  M-->>W: value
  W-->>H: {id, ok, value: the tool's view} or {id, ok: false, error}
  H-->>C: tool result (an error result when refused or failed)
```

### The crate

| Piece | What it does |
| --- | --- |
| `Manifest` | The tools, resources and prompts of [[crates/mcp/manifest.json]], embedded at build time |
| `CarbonaraServer<B: Bridge>` | The MCP handler: lists tools, resources and prompts; forwards tool calls and tool-backed resources through the bridge. Failures come back as tool results with `isError`, so the model reads why |
| `Bridge`, `BridgeCall` | `call({tool, manager, method, args}) → Result<Value, BridgeError>`; `Unavailable` when nothing answers, `Failed` when the app refused or a manager failed |
| `MessageBridge` | A `Bridge` over a message pipe: sends `{id, tool, manager, method, args}` and resolves the call when `answer({id, ok, value \| error})` arrives; gives up after 120 s |
| `serve_http` | Binds `127.0.0.1:<port>` (0 = any free port) and serves `/mcp`. Requests need `Authorization: Bearer <token>` (401 otherwise); the `Host` must be loopback (no DNS rebinding) and a request with an `Origin` header is refused (no web pages) |
| `Token` | 256 random bits, created once per install and stored readable by the user only |
| `Connection` | `{url, token}` in a file the app writes when the server starts, so the stdio bridge finds it |
| `run_stdio` | The stdio bridge: an MCP server on stdin/stdout that forwards every request to the HTTP server named in the connection file, connecting lazily and again after the app restarts. `carbonara-mcp-stdio <connection file>` runs it alone, for development and tests |

### Plugging it into the desktop shell

The desktop shell (`src/shells/tauri/`) wires both ends; it's done in [[src/shells/tauri/src-tauri/src/mcp.rs]] and [[src/shells/tauri/main.tsx]] ([[Architecture/Desktop#MCP server]]). In Rust, at startup:

```rust
let config = app.path().app_config_dir()?;
let token = carbonara_mcp::Token::load_or_create(&config.join("mcp-token"))?;
let bridge = Arc::new(carbonara_mcp::MessageBridge::new({
    let app = app.handle().clone();
    move |call| app.emit("mcp-call", call).map_err(|error| error.to_string())
}));
let manifest = Arc::new(carbonara_mcp::Manifest::bundled()?);
let server = carbonara_mcp::serve_http(manifest, bridge.clone(), 41736, token.clone()).await?;
carbonara_mcp::Connection { url: server.url(), token: token.as_str().into() }
    .write(&config.join("mcp.json"))?;
// A command the webview calls with each answer:
#[tauri::command] fn mcp_answer(bridge: State<Arc<MessageBridge>>, answer: serde_json::Value) { bridge.answer(answer); }
```

`carbonara mcp` (the subcommand) calls `carbonara_mcp::run_stdio(config.join("mcp.json"))` and nothing else: it must not open a window.

In the webview, once, after creating the connector and before rendering:

```ts
attachMcpShell({
  connector,
  transport: {
    send: (answer) => void invoke("mcp_answer", { answer }),
    listen: (listener) => void listen("mcp-call", (event) => listener(event.payload)),
  },
  // For the copy-config snippets: { url: server.url(), token, command: std::env::current_exe() }
  connection: await invoke("mcp_connection"),
});
```

`attachMcpShell` ([[src/client/features/mcp/host.tsx]]) starts the bridge ([[src/client/features/mcp/bridge.ts]]); `McpHost`, which the live app renders, tells it which tab is on screen. The web app never calls it, so it has no MCP.
- **Tools are generated from the manager contracts** (DRY): each MCP-exposed manager method carries a description, its zod schema becomes the tool's input schema, and it belongs to a permission group.
- **Edits go through the normal command pipeline:** each tool call becomes one undo step, labelled "AI: …" in the history panel.
- **Proposals instead of surprises:** generative tools don't change the document directly. `plan_production` makes a proposal, which opens in the app's planner card as a ghost on its document's tab, with its summary (machines, raw inputs, power) and *Accept*, *Adjust* and *Discard*, exactly like the person's own plans ([[Architecture/Planning#Proposals]]). The model accepts it with `apply_proposal` only when the *Edit* group is on; otherwise the person decides in the app.
- **Permissions:** read-only by default. The *Edit* and *Pack authoring* groups are switched on separately in settings. An activity panel lists every call.

## Tools

A tool is a manager method with `mcp` metadata in [[src/contracts/managers.ts]]: its tool name, permission group, description and, optionally, a **view**. `pnpm mcp:tools` ([[tools/mcp-tools.ts]]) turns every such method into an entry of [[crates/mcp/manifest.json]], with the JSON Schema of the method's zod arguments as the tool's input schema, and the Rust server embeds that file. A new manager method becomes a tool by adding the metadata and running `pnpm mcp:tools`; `pnpm check` fails while the committed manifest is out of date.

A view ([[src/client/features/mcp/views.ts]]) is the part of the method's value the tool answers with, so one method can back several focused tools and large answers stay small enough for a model: `get_totals` and `get_diagnostics` both call `analysis.getResults`. Every tool that takes a `documentId` also accepts `"active"`, the document on screen.

| Group | Tool | Calls | |
| --- | --- | --- | --- |
| Read | `list_documents` | `workspace.listDocuments` | |
| Read | `get_graph` | `editing.getDocument`, view `graph` | Every node, edge and position; graphs over 200 nodes come back as counts per kind, recipe and item |
| Read | `get_totals` | `analysis.getResults`, view `totals` | Raw inputs and buildings |
| Read | `get_diagnostics` | `analysis.getResults`, view `diagnostics` | Deficits, surpluses, overflows, missed pins, errors |
| Read | `list_packs` | `packs.listPacks` | |
| Read | `get_pack_data` | `packs.getPackData` | Items, recipes, buildings, logistics, resources: the ids `edit_graph` needs |
| Read | `convert_rate` | `planning.convertRate` | "2 full yellow belts" or "1800 per_minute" in items per second (the unit of every other tool), and in the document's unit |
| Plan | `plan_production` | `planning.planProduction` | A proposal for target rates, with its id: the commands that build it, a preview solve and a summary ([[Architecture/Planning]]). The person sees it as a ghost in the app |
| Plan | `compare_recipes` | `planning.compareRecipes` | The recipes that make an item, compared by what a plan with each one costs |
| Edit | `edit_graph` | `editing.apply` | Any batch of [[src/contracts/commands.ts]] commands, as one undo step |
| Edit | `apply_proposal` | `editing.applyProposal` | Accepts a proposal by id, as one undo step; says so when the person discarded it or a newer plan replaced it |
| Edit | `undo` | `editing.undo` | |
| Read | `list_dev_packs` | `authoring.listDevPacks` | The packs being written, with their files |
| Read | `read_pack_file` | `authoring.readPackFile` | |
| Read | `validate_pack` | `authoring.validatePack` | Every problem as `file:line:column: what is wrong`, or what the pack holds |
| Pack authoring | `scaffold_pack` | `authoring.scaffoldPack` | A valid, empty dev pack to fill in |
| Pack authoring | `write_pack_file` | `authoring.writePackFile` | Creates or replaces a whole file |
| Pack authoring | `delete_pack_file` | `authoring.deletePackFile` | |
| Pack authoring | `install_dev_pack` | `authoring.installDevPack` | Validates, then installs it as a `.cpack` would be |

Still to come, each with the manager method it needs: `search_catalog` and `get_recipe` (a catalog query on the packs manager, for packs too large for `get_pack_data`), `explain_node` (analysis), `auto_arrange` ([[CARB-49]]), `replace_recipe` ([[CARB-53]]), `create_document` (so a client can start a factory with a pack it installed) and `export_dev_pack` (a dev pack as a `.cpack` to share) ([[CARB-142]]). Dev packs in folders on the person's disk, which an editor and git can see, are [[CARB-72]]. `get_pack_schema` and `get_plugin_api_docs` became resources. `create_subgraph` needs no tool of its own: collapsing, expanding and renaming subgraphs are commands (`collapse`, `expand`, `renameBlueprint`), so `edit_graph` does it ([[CARB-39]]).

**One edit tool, not one per command.** `edit_graph` takes any batch of commands rather than separate `add_nodes`, `connect` and `set_node_fields` tools: the command union is the single source of truth for edits, so new commands reach MCP clients without touching the generator; a production line (nodes plus the edges between them) stays one undo step, as each tool call should be; and the JSON Schema of the union documents every command for the model. The cost is one large input schema.

**Resources** (in the manifest): the JSON Schemas of pack manifests, pack data and documents; the plugin API (the text of [[src/contracts/plugin.ts]]); and `carbonara://documents/active`, which the server answers by calling `get_graph` for the active document. **Prompts:** `design_production_line(item, rate)` and `create_pack(game)`.

## Pack authoring

[[CARB-141]]. A client writes a new game's pack in the app: `scaffold_pack` starts a **dev pack**, `write_pack_file` fills in its manifest, data, starters, plugin, README and credits, `validate_pack` checks it as the packs engine reads packs, and `install_dev_pack` puts it in the pack library, so the person can start factories with it and the planning tools can use it. The `create_pack` prompt walks a client through it.

- **Where dev packs live:** in the app's storage (`carbonara-dev-packs`, one value per pack: its text files by path), through the dev packs access ([[src/access/packs/dev-packs.ts]]); the authoring manager ([[src/managers/authoring.ts]]) holds the use cases and the packs engine scaffolds ([[src/engines/packs/scaffold.ts]]) and validates. Writing a dev pack never touches the person's disk.
- **Which files:** text only, where the packs engine reads them: `manifest.yaml`, `README.md`, `CREDITS.md`, `data/*.yaml`, `starters/*.yaml` and `plugin/*.js` (the schema's `DevPackPath` says so to the client). The plugin is one JavaScript module, as installed plugins are; it runs in the plugin sandbox like any installed pack's. Icons can't be written yet.
- **Installing again** after a change replaces the installed pack (or stands in for the built-in pack with its id) and announces `packsChanged`. Open factories on that pack solve again at once with the new data, and the client loads the pack's data again, so the person sees each change without touching the factory.
- **Permissions:** listing, reading and validating are *Read*: harmless. Scaffolding, writing, deleting and installing need *Pack authoring*.

A test session with the desktop app in a container (Xvfb, a scripted Streamable HTTP client) wrote a Dyson Sphere Program pack this way, now the test game `test-packs/dyson-sphere-program` ([[Architecture/Game packs#Test packs]]): 176 items, 23 buildings, 167 recipes from FactorioLab's data, and a plugin for proliferators (extra products or speedup, the spray it uses, the extra power). It planned green circuits correctly, and a change to a building's speed reached the open factory on install. [[tools/mcp-authoring.test.ts]] runs a smaller session in CI: refused until allowed, a wrong building id found at its line, fixed, installed, and planned with.

## Permissions and activity

*AI access and activity* (command palette, `Mod+Shift+A`; [[src/client/features/mcp/access-dialog.tsx]]) has a switch per group, the copy-config snippets for Claude Code, Claude Desktop and other clients, and the activity log.

| Group | Default | Allows |
| --- | --- | --- |
| Read | On | Looking at open factories, their results and the game packs |
| Plan | Off | Planning production lines as proposals |
| Edit | Off | Changing factories, one undoable step per call |
| Pack authoring | Off | Writing packs in the app (dev packs) and installing them |

- **The webview's bridge enforces them**, not the Rust server. The switches and the log live in the app, and every call from either transport passes the bridge, so it is the one place to check; the server stays a stateless forwarder. Tools of a switched-off group are still listed: a call is refused with a message that tells the model to ask the person to switch the group on, which needs no "tools changed" notifications.
- **Every call is logged** ([[src/client/features/mcp/access.ts]]): tool, group, document, when, how it ended (done, failed, refused) and why. The log keeps the latest 200 calls.
- **"AI: …" labels:** a method that takes a `label` (today `editing.apply` and `editing.applyProposal`, behind `edit_graph` and `apply_proposal`) gets the model's label prefixed with `AI: `, or `AI: Edit` without one, so the undo history shows which steps the AI made.
- **Why `apply_proposal` is an *Edit* tool:** it changes the factory without the person's click, which is what switching *Edit* on allows. *Plan* promises the opposite: proposals only, nothing changes until someone accepts. With *Plan* alone the model proposes and the person accepts or discards in the app; `apply_proposal` is refused and tells the model to ask for *Edit*.
- The switches live in memory, like the theme: every start of the app is read-only again until a preferences store can persist them.

## Example

"Steel, 2 full yellow belts":

1. `convert_rate({ amount: 2, unit: "full yellow belts" })` finds that a yellow belt carries 15/s in the Factorio pack, so the target is 30/s = 1800 steel/min.
2. `plan_production({ steel-plate: 30/s }, { buildings: ["steel-furnace"] })` returns a proposal (`proposal-1`) next to the existing factory: 480 steel furnaces (240 smelting iron plate, 240 making steel; 960 stone furnaces without the preference) and 9000 iron ore/min, laid out by the layout engine. It opens in the app as a ghost with its summary card.
3. You click *Accept*, or the model calls `apply_proposal({ proposalId: "proposal-1", label: "Steel for 2 yellow belts" })`; the undo history reads "AI: Steel for 2 yellow belts".

[[tools/mcp-scenario.test.ts]] runs this session against the real managers, the Factorio pack and the solver: a scripted client sends every call as the server does, through the bridge and its permissions. The app's planner follows the proposals as in the live app. It checks that planning and accepting are refused until allowed, that the proposal opens in the planner card on the factory's tab, that the accepted line solves without diagnostics and matches the proposal (480 steel furnaces, 150 iron ore/s), that accepting twice adds nothing, and that one undo, labelled "Undo AI: …", removes it; and, in a second session, that the model is told when the person discarded the proposal. It plans with the real planner, excluding the Space Age recipes (asteroid crushing and foundry casting use fewer raw items).

## Security

- Bound to `127.0.0.1` only, with a per-install token.
- Read-only by default; edit and authoring tools need separate opt-in.
- No tool writes files: pack authoring writes dev packs in the app's own storage.
- Every call is logged and every edit is undoable.

## Web version

Browsers can't host an MCP server, so the web app has no MCP in v1. A companion relay is a possible later addition.
