# SolidWorks MCP Skill

Use this skill when the user asks Codex to create or update a SolidWorks concept model through the local `solidworks-mcp` server.

## When To Use

- Generate a SolidWorks `.sldprt` model from parametric concept dimensions.
- Check whether SolidWorks is open and has an active Part document.
- Save the active SolidWorks part to a project output folder.
- Build a UHPC multi-compartment floating foundation concept model.

## Required State

Before calling the MCP tool:

1. SolidWorks must be running.
2. A Part document must be active.
3. Prefer saving to an ASCII temporary path first, then copying to Chinese project folders.

## Available MCP Tools

- `solidworks_status`
- `create_uhpc_floating_foundation`
- `save_active_part`

## Modeling Guidance

For UHPC floating foundation models:

- Treat bottom plate, side walls, end walls, double-bottom top slab, and internal bulkheads as concrete/UHPC solids.
- Keep compartments as void spaces.
- Put local deck plates at the top elevation only.
- Put equipment blocks, bearing plinth, steel transition frame, and reactor cabin above deck.
- Do not model the floating body as a solid concrete block.

## Known SolidWorks COM Quirks

- Use `SldWorks.Application.32` for SolidWorks 2024.
- VBScript through `cscript.exe` is more reliable than PowerShell/Python COM on the tested machine.
- Direct SolidWorks COM save to Chinese paths may fail. Save to ASCII temp path, then copy.
