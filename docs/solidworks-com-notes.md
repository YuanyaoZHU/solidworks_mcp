# SolidWorks COM Notes

This project intentionally drives SolidWorks through `cscript.exe` and VBScript.

Why:

- `SldWorks.Application.32` worked reliably on the tested SolidWorks 2024 installation.
- PowerShell and Python could obtain the COM object, but method calls failed with `TYPE_E_ELEMENTNOTFOUND`.
- SolidWorks `SaveAs3` was unreliable when saving directly to Chinese paths, so the MCP saves to an ASCII temporary path first, then copies the file to the requested output path.

Known working environment:

- SolidWorks 2024 SP2.0
- COM ProgID: `SldWorks.Application.32`
- Revision number observed: `32.2.0`
- Windows Script Host: `cscript.exe`

Recommended workflow:

1. Open SolidWorks.
2. Create or open a Part document.
3. Use the MCP tool `create_uhpc_floating_foundation`.
4. Review the generated concept model in SolidWorks.
5. Save/rename manually if needed.

Model scope:

- Concept model only.
- Uses rectangular plates and walls to express a UHPC multi-compartment box floating foundation.
- Not a construction drawing, class-approved model, or final structural design.
