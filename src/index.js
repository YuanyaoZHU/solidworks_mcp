#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const tempRoot = join(repoRoot, ".solidworks-mcp-temp");

function ensureTempRoot() {
  mkdirSync(tempRoot, { recursive: true });
}

function writeVbs(name, source) {
  ensureTempRoot();
  const scriptPath = join(tempRoot, name);
  writeFileSync(scriptPath, "\ufeff" + source, "utf16le");
  return scriptPath;
}

function runCscript(scriptPath, timeoutMs = 240000) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      "cscript.exe",
      ["//nologo", scriptPath],
      { windowsHide: true, timeout: timeoutMs },
      (error, stdout, stderr) => {
        const output = `${stdout || ""}${stderr ? `\n${stderr}` : ""}`.trim();
        if (error) {
          error.message = `${error.message}\n${output}`;
          rejectPromise(error);
          return;
        }
        resolvePromise(output);
      },
    );
  });
}

function vbsString(value) {
  return String(value).replace(/"/g, '""');
}

function n(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error(`Invalid numeric value: ${value}`);
  return String(num).replace(",", ".");
}

function asAbsolutePath(p) {
  return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

function parseKeyValueLines(output) {
  const result = {};
  for (const line of output.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx > 0) result[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return result;
}

function statusVbs() {
  return `
On Error Resume Next
Dim sw, model
Set sw = GetObject(, "SldWorks.Application.32")
If Err.Number <> 0 Then
  WScript.Echo "connected=false"
  WScript.Echo "error=" & Err.Description
  WScript.Quit 0
End If
On Error GoTo 0
WScript.Echo "connected=true"
WScript.Echo "revision=" & sw.RevisionNumber
Set model = sw.ActiveDoc
If model Is Nothing Then
  WScript.Echo "hasActiveDoc=false"
Else
  WScript.Echo "hasActiveDoc=true"
  WScript.Echo "title=" & model.GetTitle
  WScript.Echo "docType=" & model.GetType
  WScript.Echo "path=" & model.GetPathName
End If
`;
}

function cleanExistingVbs() {
  return `
Sub CleanExistingConceptFeatures()
  Dim feat, nxt, t, nm, selected
  selected = 0
  Set feat = model.FirstFeature
  Do While Not feat Is Nothing
    Set nxt = feat.GetNextFeature
    t = feat.GetTypeName2
    nm = feat.Name
    If ShouldDeleteFeature(t, nm) Then
      If feat.Select2(True, 0) Then selected = selected + 1
    End If
    Set feat = nxt
  Loop
  If selected > 0 Then model.EditDelete
  model.ClearSelection2 True
  model.ForceRebuild3 False
  WScript.Echo "cleanedFeatures=" & selected
End Sub

Function ShouldDeleteFeature(t, nm)
  ShouldDeleteFeature = False
  If t = "ProfileFeature" Or t = "Extrusion" Or t = "ICE" Then
    ShouldDeleteFeature = True
    Exit Function
  End If
  If t = "RefPlane" Then
    If nm <> "前视基准面" And nm <> "上视基准面" And nm <> "右视基准面" And nm <> "Front Plane" And nm <> "Top Plane" And nm <> "Right Plane" Then
      ShouldDeleteFeature = True
    End If
  End If
End Function
`;
}

function uhpcBuildVbs(params, asciiSavePath) {
  const L = params.length;
  const B = params.beam;
  const D = params.depth;
  const wall = params.wallThickness;
  const bottom = params.bottomThickness;
  const bulk = params.bulkheadThickness;
  const deck = params.deckThickness;
  const dbh = params.doubleBottomHeight;
  const reactorL = params.reactorCabinLength;
  const reactorB = params.reactorCabinBeam;
  const reactorH = params.reactorCabinHeight;

  const xHalf = L / 2;
  const yHalf = B / 2;
  const sideVoidInner = yHalf - Math.max(2.6, wall + 2.2);
  const centralInner = reactorB / 2 + 2.8;
  const reactorZoneHalf = reactorL / 2 + 5;
  const equipmentBoundary = reactorZoneHalf + 3.5;
  const foreAftRoomX = xHalf - 3;

  return `
Option Explicit

Dim sw, model
Set sw = GetObject(, "SldWorks.Application.32")
sw.Visible = True
Set model = sw.ActiveDoc
If model Is Nothing Then
  WScript.Echo "error=No active SolidWorks document. Please open a Part document first."
  WScript.Quit 1
End If
If model.GetType <> 1 Then
  WScript.Echo "error=Active document is not a Part."
  WScript.Quit 1
End If

${params.cleanExisting ? "CleanExistingConceptFeatures" : "WScript.Echo \"cleanedFeatures=0\""}
BuildCorrectedHull
model.ForceRebuild3 False
model.ViewZoomtofit2

Dim savePath, ok
savePath = "${vbsString(asciiSavePath)}"
ok = model.SaveAs3(savePath, 0, 3)
WScript.Echo "saveRequested=" & savePath
WScript.Echo "saveAs3Return=" & ok
WScript.Echo "title=" & model.GetTitle
WScript.Echo "path=" & model.GetPathName
WScript.Echo "done=true"

Sub BuildCorrectedHull()
  AddBox "UHPC_bottom_plate_full", ${n(-xHalf)}, ${n(-yHalf)}, 0, ${n(xHalf)}, ${n(yHalf)}, ${n(bottom)}, False
  AddBox "UHPC_double_bottom_top_slab", ${n(-xHalf + wall)}, ${n(-yHalf + wall)}, ${n(dbh)}, ${n(xHalf - wall)}, ${n(yHalf - wall)}, ${n(dbh + Math.min(0.2, deck))}, False

  AddBox "starboard_outer_wall", ${n(-xHalf)}, ${n(-yHalf)}, 0, ${n(xHalf)}, ${n(-yHalf + wall)}, ${n(D)}, False
  AddBox "port_outer_wall", ${n(-xHalf)}, ${n(yHalf - wall)}, 0, ${n(xHalf)}, ${n(yHalf)}, ${n(D)}, False
  AddBox "aft_end_wall", ${n(-xHalf)}, ${n(-yHalf)}, 0, ${n(-xHalf + wall)}, ${n(yHalf)}, ${n(D)}, False
  AddBox "fore_end_wall", ${n(xHalf - wall)}, ${n(-yHalf)}, 0, ${n(xHalf)}, ${n(yHalf)}, ${n(D)}, False

  AddBox "starboard_collision_inner_wall", ${n(-xHalf + wall)}, ${n(-sideVoidInner - bulk)}, ${n(bottom)}, ${n(xHalf - wall)}, ${n(-sideVoidInner)}, ${n(D)}, False
  AddBox "port_collision_inner_wall", ${n(-xHalf + wall)}, ${n(sideVoidInner)}, ${n(bottom)}, ${n(xHalf - wall)}, ${n(sideVoidInner + bulk)}, ${n(D)}, False

  AddBox "starboard_inner_longitudinal_wall", ${n(-xHalf + wall)}, ${n(-centralInner - bulk)}, ${n(bottom)}, ${n(xHalf - wall)}, ${n(-centralInner)}, ${n(D)}, False
  AddBox "port_inner_longitudinal_wall", ${n(-xHalf + wall)}, ${n(centralInner)}, ${n(bottom)}, ${n(xHalf - wall)}, ${n(centralInner + bulk)}, ${n(D)}, False

  AddBox "bulkhead_aft_equipment_boundary", ${n(-equipmentBoundary)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(-equipmentBoundary + bulk)}, ${n(yHalf - wall)}, ${n(D)}, False
  AddBox "bulkhead_reactor_zone_aft", ${n(-reactorZoneHalf)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(-reactorZoneHalf + bulk)}, ${n(yHalf - wall)}, ${n(D)}, False
  AddBox "bulkhead_reactor_module_aft", ${n(-reactorL / 2)}, ${n(-centralInner)}, ${n(bottom)}, ${n(-reactorL / 2 + bulk)}, ${n(centralInner + bulk)}, ${n(D)}, False
  AddBox "bulkhead_reactor_module_fore", ${n(reactorL / 2 - bulk)}, ${n(-centralInner)}, ${n(bottom)}, ${n(reactorL / 2)}, ${n(centralInner + bulk)}, ${n(D)}, False
  AddBox "bulkhead_reactor_zone_fore", ${n(reactorZoneHalf - bulk)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(reactorZoneHalf)}, ${n(yHalf - wall)}, ${n(D)}, False
  AddBox "bulkhead_fore_equipment_boundary", ${n(equipmentBoundary - bulk)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(equipmentBoundary)}, ${n(yHalf - wall)}, ${n(D)}, False

  AddBox "aft_equipment_mid_wall", ${n(-foreAftRoomX)}, -0.35, ${n(bottom)}, ${n(-equipmentBoundary)}, 0.35, ${n(D)}, False
  AddBox "aft_equipment_trans_wall", ${n(-xHalf + 5.5)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(-xHalf + 5.5 + bulk)}, ${n(yHalf - wall)}, ${n(D)}, False
  AddBox "fore_equipment_mid_wall", ${n(equipmentBoundary)}, -0.35, ${n(bottom)}, ${n(foreAftRoomX)}, 0.35, ${n(D)}, False
  AddBox "fore_equipment_trans_wall", ${n(xHalf - 5.5 - bulk)}, ${n(-yHalf + wall)}, ${n(bottom)}, ${n(xHalf - 5.5)}, ${n(yHalf - wall)}, ${n(D)}, False

  AddBox "aft_local_deck_plate", ${n(-xHalf)}, ${n(-yHalf)}, ${n(D)}, ${n(-reactorZoneHalf)}, ${n(yHalf)}, ${n(D + deck)}, False
  AddBox "fore_local_deck_plate", ${n(reactorZoneHalf)}, ${n(-yHalf)}, ${n(D)}, ${n(xHalf)}, ${n(yHalf)}, ${n(D + deck)}, False
  AddBox "port_side_deck_strip", ${n(-reactorZoneHalf)}, ${n(yHalf - 2)}, ${n(D)}, ${n(reactorZoneHalf)}, ${n(yHalf)}, ${n(D + deck)}, False
  AddBox "starboard_side_deck_strip", ${n(-reactorZoneHalf)}, ${n(-yHalf)}, ${n(D)}, ${n(reactorZoneHalf)}, ${n(-yHalf + 2)}, ${n(D + deck)}, False
  AddBox "central_service_walkway_port", ${n(-reactorZoneHalf)}, ${n(centralInner)}, ${n(D)}, ${n(reactorZoneHalf)}, ${n(centralInner + 1)}, ${n(D + 0.2)}, False
  AddBox "central_service_walkway_starboard", ${n(-reactorZoneHalf)}, ${n(-centralInner - 1)}, ${n(D)}, ${n(reactorZoneHalf)}, ${n(-centralInner)}, ${n(D + 0.2)}, False

  AddBox "local_UHPC_bearing_plinth", ${n(-reactorL / 2 - 1.5)}, ${n(-reactorB / 2 - 1)}, ${n(D)}, ${n(reactorL / 2 + 1.5)}, ${n(reactorB / 2 + 1)}, ${n(D + 0.65)}, False
  AddBox "steel_transition_frame_slab", ${n(-reactorL / 2 - 0.3)}, ${n(-reactorB / 2 - 0.3)}, ${n(D + 0.65)}, ${n(reactorL / 2 + 0.3)}, ${n(reactorB / 2 + 0.3)}, ${n(D + 1)}, False
  AddBox "reactor_cabin_oral_parameter", ${n(-reactorL / 2)}, ${n(-reactorB / 2)}, ${n(D + 1)}, ${n(reactorL / 2)}, ${n(reactorB / 2)}, ${n(D + 1 + reactorH)}, False

  AddBox "aft_cooling_equipment_on_deck", ${n(-xHalf + 3)}, ${n(-yHalf / 2)}, ${n(D + deck)}, ${n(-equipmentBoundary - 2)}, -1.2, ${n(D + deck + 2)}, False
  AddBox "aft_electrical_equipment_on_deck", ${n(-xHalf + 3)}, 1.2, ${n(D + deck)}, ${n(-equipmentBoundary - 2)}, ${n(yHalf / 2)}, ${n(D + deck + 1.5)}, False
  AddBox "fore_maintenance_equipment_on_deck", ${n(equipmentBoundary + 2)}, ${n(-yHalf / 2)}, ${n(D + deck)}, ${n(xHalf - 3)}, -1.2, ${n(D + deck + 1.6)}, False
  AddBox "fore_refueling_service_on_deck", ${n(equipmentBoundary + 2)}, 1.2, ${n(D + deck)}, ${n(xHalf - 3)}, ${n(yHalf / 2)}, ${n(D + deck + 1.6)}, False

  AddMooringPads
End Sub

Sub AddMooringPads()
  AddBox "mooring_pad_A1", ${n(-xHalf - 0.3)}, ${n(yHalf - 0.3)}, ${n(D)}, ${n(-xHalf + 0.3)}, ${n(yHalf + 0.3)}, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A2", -0.3, ${n(yHalf - 0.3)}, ${n(D)}, 0.3, ${n(yHalf + 0.3)}, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A3", ${n(xHalf - 0.3)}, ${n(yHalf - 0.3)}, ${n(D)}, ${n(xHalf + 0.3)}, ${n(yHalf + 0.3)}, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A4", ${n(-xHalf - 0.3)}, -0.3, ${n(D)}, ${n(-xHalf + 0.3)}, 0.3, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A5", ${n(xHalf - 0.3)}, -0.3, ${n(D)}, ${n(xHalf + 0.3)}, 0.3, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A6", ${n(-xHalf - 0.3)}, ${n(-yHalf - 0.3)}, ${n(D)}, ${n(-xHalf + 0.3)}, ${n(-yHalf + 0.3)}, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A7", -0.3, ${n(-yHalf - 0.3)}, ${n(D)}, 0.3, ${n(-yHalf + 0.3)}, ${n(D + 0.4)}, False
  AddBox "mooring_pad_A8", ${n(xHalf - 0.3)}, ${n(-yHalf - 0.3)}, ${n(D)}, ${n(xHalf + 0.3)}, ${n(-yHalf + 0.3)}, ${n(D + 0.4)}, False
End Sub

Sub AddBox(name, x1, y1, z1, x2, y2, z2, mergeResult)
  On Error Resume Next
  Dim depth
  depth = z2 - z1
  If depth <= 0 Then Exit Sub
  model.ClearSelection2 True

  If Abs(z1) < 0.000001 Then
    If Not SelectTopPlane() Then
      WScript.Echo "warning=Cannot select Top Plane for " & name
      Exit Sub
    End If
  Else
    If Not SelectTopPlane() Then
      WScript.Echo "warning=Cannot select Top Plane for offset " & name
      Exit Sub
    End If
    Dim plane
    Set plane = model.FeatureManager.InsertRefPlane(8, CDbl(z1), 0, 0, 0, 0)
    If plane Is Nothing Then
      WScript.Echo "warning=Cannot create offset plane for " & name
      Exit Sub
    End If
    plane.Name = "plane_" & name
    model.ClearSelection2 True
    plane.Select2 False, 0
  End If

  model.SketchManager.InsertSketch True
  model.SketchManager.CreateCornerRectangle CDbl(x1), CDbl(y1), 0, CDbl(x2), CDbl(y2), 0
  model.SketchManager.InsertSketch True

  Dim feat
  Set feat = model.FeatureManager.FeatureExtrusion3(True, False, False, 0, 0, CDbl(depth), 0, False, False, False, False, 0, 0, False, False, False, False, CBool(mergeResult), False, True, 0, 0, False)
  If Err.Number <> 0 Then
    WScript.Echo "warning=Failed feature " & name & ": " & Err.Description
    Err.Clear
  Else
    If feat Is Nothing Then
      WScript.Echo "warning=Feature returned Nothing: " & name
    Else
      feat.Name = name
    End If
  End If
  model.ClearSelection2 True
End Sub

Function SelectTopPlane()
  Dim arr, i
  arr = Array("Top Plane", "上视基准面", "上基准面", "Top", "Plane2", "上视")
  SelectTopPlane = False
  For i = 0 To UBound(arr)
    If model.Extension.SelectByID2(arr(i), "PLANE", 0, 0, 0, False, 0, Nothing, 0) Then
      SelectTopPlane = True
      Exit Function
    End If
  Next
End Function

${cleanExistingVbs()}
`;
}

function saveActivePartVbs(asciiSavePath) {
  return `
On Error Resume Next
Dim sw, model, ok
Set sw = GetObject(, "SldWorks.Application.32")
If Err.Number <> 0 Then
  WScript.Echo "error=" & Err.Description
  WScript.Quit 1
End If
Set model = sw.ActiveDoc
If model Is Nothing Then
  WScript.Echo "error=No active SolidWorks document."
  WScript.Quit 1
End If
ok = model.SaveAs3("${vbsString(asciiSavePath)}", 0, 3)
WScript.Echo "saveRequested=${vbsString(asciiSavePath)}"
WScript.Echo "saveAs3Return=" & ok
WScript.Echo "title=" & model.GetTitle
WScript.Echo "path=" & model.GetPathName
WScript.Echo "done=true"
`;
}

async function saveViaAsciiTemp(vbsSource, outputPath, scriptName) {
  const outAbs = asAbsolutePath(outputPath);
  mkdirSync(dirname(outAbs), { recursive: true });
  ensureTempRoot();
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  const asciiSavePath = join(tempRoot, `${scriptName}-${stamp}.sldprt`);
  const finalVbs = typeof vbsSource === "function" ? vbsSource(asciiSavePath) : vbsSource;
  const scriptPath = writeVbs(`${scriptName}-${stamp}.vbs`, finalVbs);
  const output = await runCscript(scriptPath);
  const info = parseKeyValueLines(output);

  if (!existsSync(asciiSavePath)) {
    throw new Error(`SolidWorks did not create the temporary file.\nScript: ${scriptPath}\nOutput:\n${output}`);
  }

  const size = statSync(asciiSavePath).size;
  if (size < 10000) {
    throw new Error(`Temporary SLDPRT is unexpectedly small (${size} bytes).\nPath: ${asciiSavePath}\nOutput:\n${output}`);
  }

  copyFileSync(asciiSavePath, outAbs);
  const finalSize = statSync(outAbs).size;
  return { output, info, scriptPath, asciiSavePath, outputPath: outAbs, size: finalSize };
}

const server = new McpServer({
  name: "solidworks-mcp",
  version: "0.1.0",
});

server.tool(
  "solidworks_status",
  "Check SolidWorks COM connection, active document, and version.",
  {},
  async () => {
    const scriptPath = writeVbs("solidworks-status.vbs", statusVbs());
    const output = await runCscript(scriptPath, 30000);
    const info = parseKeyValueLines(output);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ ok: info.connected === "true", info, raw: output }, null, 2),
        },
      ],
    };
  },
);

const foundationSchema = {
  outputPath: z.string().describe("Final .sldprt output path."),
  length: z.number().positive().default(65).describe("Overall platform length in meters."),
  beam: z.number().positive().default(22).describe("Overall platform beam in meters."),
  depth: z.number().positive().default(8).describe("Hull depth in meters."),
  bottomThickness: z.number().positive().default(0.35).describe("UHPC bottom plate thickness in meters."),
  wallThickness: z.number().positive().default(0.45).describe("Outer wall thickness in meters."),
  bulkheadThickness: z.number().positive().default(0.22).describe("Internal bulkhead thickness in meters."),
  doubleBottomHeight: z.number().positive().default(1.5).describe("Double-bottom top slab elevation in meters."),
  deckThickness: z.number().positive().default(0.25).describe("Deck plate thickness in meters."),
  reactorCabinLength: z.number().positive().default(25).describe("Reactor cabin length in meters."),
  reactorCabinBeam: z.number().positive().default(6).describe("Reactor cabin beam in meters."),
  reactorCabinHeight: z.number().positive().default(6).describe("Reactor cabin height in meters."),
  cleanExisting: z.boolean().default(true).describe("Delete existing sketches/extrusions/concept planes before building."),
};

server.tool(
  "create_uhpc_floating_foundation",
  "Create a UHPC multi-compartment box floating foundation concept model in the active SolidWorks Part.",
  foundationSchema,
  async (params) => {
    const result = await saveViaAsciiTemp(
      (asciiSavePath) => uhpcBuildVbs(params, asciiSavePath),
      params.outputPath,
      "create-uhpc-floating-foundation",
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: true,
              outputPath: result.outputPath,
              size: result.size,
              tempPath: result.asciiSavePath,
              scriptPath: result.scriptPath,
              solidworks: result.info,
              raw: result.output,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  "save_active_part",
  "Save the active SolidWorks part to a target path using the ASCII-temp-path strategy.",
  {
    outputPath: z.string().describe("Final .sldprt output path."),
  },
  async ({ outputPath }) => {
    const result = await saveViaAsciiTemp(
      (asciiSavePath) => saveActivePartVbs(asciiSavePath),
      outputPath,
      "save-active-part",
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: true,
              outputPath: result.outputPath,
              size: result.size,
              tempPath: result.asciiSavePath,
              scriptPath: result.scriptPath,
              solidworks: result.info,
              raw: result.output,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
