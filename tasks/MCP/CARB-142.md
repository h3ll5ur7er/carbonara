---
id: CARB-142
title: Close the gaps of pack authoring through MCP
type: feature
status: backlog
priority: medium
labels: [mcp, packs]
wave: "4"
milestone: "M5 Daily driver"
---

Found in [[CARB-141]], writing a Dyson Sphere Program pack through the desktop app's MCP server. The tools wrote, validated and installed it, but a client had to stop and ask the person at two points, and the result can't leave the app.

- [ ] `create_document`: a client can start a factory with a pack it installed (*Edit*), so it can check its recipes by planning without asking the person to click *New factory*
- [ ] `export_dev_pack`: the dev pack as a `.cpack`, saved where the person chooses (the File access), to share or install elsewhere; today its files have to be read out one by one and built with `carbonara-pack build`
- [ ] Icons in dev packs: a way to write binary files (base64 in `write_pack_file`, or icons from a URL the person allows), within the CARB-31 rules
- [ ] Large data files go whole through `write_pack_file` (the DSP recipes are 60 KB); a tool that adds or replaces entries of a section by id would let a client fix one recipe without sending the file again
