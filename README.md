# solidworks-mcp

MCP server for generating SolidWorks concept models from Codex/OpenClaw through local SolidWorks COM automation.

The first implemented workflow creates a UHPC multi-compartment floating foundation model for a floating microreactor concept. It uses the route that was verified on the local machine:

`MCP -> Node.js -> VBScript -> SolidWorks COM -> .sldprt`

## Tools

- `solidworks_status`
  Checks whether SolidWorks is open, reports version, current document title, document type, and path.

- `create_uhpc_floating_foundation`
  Builds a concept UHPC floating foundation in the current SolidWorks Part document, then saves it to a requested `.sldprt` path.

- `save_active_part`
  Saves the active SolidWorks part through the same safe-path strategy.

## Install

```bash
npm install
```

## Run

```bash
npm start
```

## Codex MCP Config Example

Use an absolute path when registering the server:

```json
{
  "mcpServers": {
    "solidworks": {
      "command": "node",
      "args": [
        "C:\\Users\\zhuyy\\.openclaw\\workspace-study2\\solidworks-mcp\\src\\index.js"
      ]
    }
  }
}
```

## SolidWorks Requirements

Before calling the creation tool:

1. Start SolidWorks 2024.
2. Create a new Part document.
3. Keep the Part document active.

The tested COM ProgID is `SldWorks.Application.32`.

## Important Notes

- This server is Windows-only.
- It does not replace professional SolidWorks modeling.
- The generated model is a concept model for communication, review, screenshots, and early design discussion.
- It deliberately saves first to an ASCII temporary path, then copies to the requested path. This avoids the Chinese-path save issue observed in SolidWorks COM.
- Long model-generation calls can take 1-3 minutes. Configure the MCP client/tool timeout to at least `240000` ms.
- Save operations use SolidWorks `SaveAs3` with copy/silent options so the active document is not renamed to the temporary path.

## Example Tool Arguments

```json
{
  "outputPath": "C:\\Users\\zhuyy\\.openclaw\\workspace-study2\\02-输出成果\\07-浮式基础初步方案\\UHPC_floating_foundation.sldprt",
  "length": 65,
  "beam": 22,
  "depth": 8,
  "bottomThickness": 0.35,
  "wallThickness": 0.45,
  "bulkheadThickness": 0.22,
  "doubleBottomHeight": 1.5,
  "deckThickness": 0.25,
  "reactorCabinLength": 25,
  "reactorCabinBeam": 6,
  "reactorCabinHeight": 6,
  "cleanExisting": true
}
```

## Verified Smoke Tests

On the original development machine:

- `solidworks_status` returned SolidWorks revision `32.2.0`.
- `save_active_part` saved a valid `.sldprt` copy.
- `create_uhpc_floating_foundation` generated a valid `.sldprt` in about 126 seconds.
