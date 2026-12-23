# Countertop design software: version 1 design

Status: **approved 2026-12-23**, with 2 cm laminated edges added to stage 1. Items marked *(my call)* were not decided by the owner and are open to change.

## Purpose

A Windows desktop program that does for countertops what 2020 Design does for cabinets: draw the tops, see them in 3D,
and hand over a complete design. **The owner provides the design; an outside fabricator does the cutting.** So the
program has two audiences: the customer, who needs to see the result, and the fabricator, who needs a drawing with
nothing left to guess.

The user already knows 2020, so the workflow follows it: plan view first, a catalog to place items from, properties on
the selected item, 3D on demand.

### Goals

- Draw a typical L-shaped kitchen with a sink, cooktop and backsplash in under 10 minutes.
- Show a convincing real-time 3D view for the customer.
- Produce a fabricator package: dimensioned drawings, a specification list, and a DXF of the same shapes.
- One model drives everything. A dimension changed in plan changes the 3D view, drawings and DXF.

### Not in version 1

- Slab layout, nesting, waste and blade allowance. The fabricator does these. Can be added later.
- Machine programs (toolpaths, G-code).
- Cabinet design. Cabinets are plain boxes, for context only.
- Sharing data with Casework, or importing 2020 files.
- Quotes and prices. Square footage and edge lengths are reported.
- Photo-quality (path-traced) stills. See Risks.
- Cloud accounts, multi-user editing, Mac and phone versions.

### What would make it a failure

- A printed or exported dimension that does not match the model.
- A fabricator having to call to ask what a drawing means.
- Losing a design after a crash.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **TypeScript, Three.js, Electron (chosen by the owner)** | One language, mature 2D and 3D tools, consistent rendering on every PC. Large download. |
| Rust (Bevy or wgpu, or Tauri) | Smaller and faster at heavy maths, but much more editor UI to build by hand. |
| Unreal or Unity | Best realism, but heavy for a drafting tool, with possible seat fees. |

## Workflow

| Step | 2020 equivalent | What the user does |
|---|---|---|
| 1. Room | Draw walls | Draw walls, windows and doors by typing lengths. Optional. |
| 2. Tops | Place cabinets | Pick a shape (straight, L, U, island, free outline), place it, type dimensions. |
| 3. Details | Item attributes | Add sinks, cooktops, faucet holes, edges, backsplash, corner radii, seams, waterfall ends. |
| 4. Material | Finish catalog | Choose a color, or add a photo of the material with its real size. |
| 5. 3D | Perspective view | Orbit, use preset views, save an image. |
| 6. Send | Print / export | Create the customer PDF or the fabricator package. |

### Main window

```
+----------------------------------------------------------------------------------+
| File  Edit  View        [ Plan ] [ 3D ] [ Drawings ]                 Undo  Redo  |
+--------------+---------------------------------------------------+---------------+
| CATALOG      |                                                   | PROPERTIES    |
| Tops         |     |<------------- 96" ------------->|           | Top A         |
|  Straight    |     +---------------------------------+  --       | Depth 25 1/2" |
|  L  U        |     |            +---------+          |  25 1/2"  | Thick. 3 cm   |
|  Island      |     |            |  sink   |          |           | Overhang      |
| Cutouts      |     |       +----+---------+----------+  --       |      1 1/2"   |
|  Sinks       |     |       |                                     | Edge  Eased   |
|  Cooktops    |     |  A    |                                     | Splash 4"     |
| Edges        |     |       |                                     | Material      |
| Materials    |     +-------+                                     |  White quartz |
+--------------+---------------------------------------------------+---------------+
| Tops 25.2 sq ft    Finished edge 14' 0"               ! Seam 2" from sink        |
+----------------------------------------------------------------------------------+
```

Plan and 3D can also be shown side by side. Selecting something in one selects it in the other.

## Rules

Defaults are *(my call)*, based on common US practice, and are all editable in Settings.

**Units.** Inches with fractions to 1/16", or millimetres. Typing `25 1/2`, `25.5` or `2' 1 1/2` gives the same
result. Lengths are stored as whole numbers of 1/10000 mm, which holds 1/16" exactly. Display rounds; exports do not.

**Tops.** Default depth 25 1/2", overhang 1 1/2" (set per side, so an island can have a seating side), thickness 3 cm (2 cm available), height 36". Walls can be out of
square: any corner angle can be typed.

**Edges.** Each side is *finished*, *against wall* or *appliance*. Only finished sides take an edge. An edge is a
*build* plus a *profile*:

| Build | Available on | Finished height |
|---|---|---|
| Single | 2 cm, 3 cm | slab thickness |
| Laminated, 2 layers | 2 cm | 4 cm |
| Laminated, 3 layers | 2 cm | 6 cm |
| Mitered apron | 2 cm, 3 cm | typed, default 2 1/2" |
| Waterfall | 2 cm, 3 cm | down to the floor |

| Profile | Available on |
|---|---|
| Eased, pencil round, bevel | every build; the only ones for mitered and waterfall |
| Half bullnose, full bullnose | single and laminated |
| Ogee, Dupont | laminated, and single 3 cm (2 cm alone is too thin) |
| Stepped (each lower layer set back 3/8") | laminated only |

A finished side becomes *laminated, 2 layers* when a top is changed to 2 cm *(my call)*, and *single* when changed back
to 3 cm. Dimensions are always to the outermost face. The properties panel shows a cross-section with the glue lines,
and the totals include the length of laminated strip needed.

**Materials.** Eight generic stones are built in. A photo can be added with its real width; its height follows from the
photo's shape, so the pattern is never stretched. Each top has a material, a finish (polished or honed) and a pattern
direction. The pattern runs over the edge and is never mirrored when a top is.

**Cutouts.** Sinks (undermount, drop-in, farmhouse), cooktops and holes. Each has a size, corner radius, setback, and an
optional make and model. Version 1 ships generic sizes and lets users save their own. Any cutout can be marked "cut
from manufacturer's template", which prints on the drawing instead of a size to cut to.

A cutout is placed from a side: its center from that side's end, and its setback from the edge. It must stay inside the
stone; a change that would break through is refused with the reason. A farmhouse sink opens the front edge. The user's
own sizes are kept on the computer for later designs.

**Backsplash.** Any side against a wall can have one, 4" on new tops, any height up to 60", in 2 cm stone *(my call)*.

**Corners.** Any corner between two finished sides can be rounded, inside or outside. L, U and end corners take a typed
angle from 45 to 150 degrees. Any top can be turned into a free shape, whose corners are dragged, added or removed.

**Seams.** The user can place *preferred* seams. They print as "preferred, fabricator to confirm", because the final
position depends on the slab.

**Warnings** advise and never block work:

| Warning | Default |
|---|---|
| Top is larger than a typical slab (126 x 63") and has no seam | always |
| Seam too close to a cutout | 3" |
| Narrow strip in front of or behind a cutout | 2" |
| Unsupported overhang | over 10" |
| Missing information the fabricator needs: material, edge, sink model or size | before sending |

**Measurement status.** Each design is marked *preliminary* or *field verified*, printed on every page. Preliminary
drawings say "field template required before cutting".

**Fabricator package.**

- One page per top: outline, dimensions, corner angles, cutout positions to centerline, edge labels, preferred seams.
- An edge and backsplash page with a cross-section of each profile used.
- A specification list: material, thickness, finish, sinks and cooktops, square footage, finished edge by profile.
- One 3D view, for orientation.
- Printed to scale on Letter or Tabloid, with the scale, job name, date and revision number on every page.
- DXF at real size, finished dimensions, true arcs, layers `OUTLINE`, `CUTOUT`, `HOLE`, `SEAM`, `TEXT`.

Sending a package gives it a revision number and keeps a copy of what was sent, so a later change can be told apart.

**Customer PDF.** 3D views, plan with overall sizes, chosen material, edge and sink, and a signature line.

**Files.** Each design is one `.ctop` file (a zip of the model as JSON plus photos) with a version number so later
releases can open older files. Saving writes a new file and then swaps it in. A recovery copy is saved within a few seconds of each change.
Undo covers every model change.

## How it is built

```
src/
  model/      the design: tops, cutouts, seams, commands, undo           no UI, no files
  geometry/   units, outlines, arcs, offsets, checks                     no UI, no files
  output/     PDF and DXF from the model
  plan/       2D editor (Konva)
  view3d/     3D view (Three.js)
  ui/         React panels, catalog, properties
  desktop/    Electron main process: windows, files, printing
```

- `model`, `geometry` and `output` run without a screen, so automated tests cover every dimension.
- Views never hold their own copy of a dimension. They read the model and send it commands ("set depth to 26 in").
- Clipper2 does offsets and overlap checks. It works on straight segments, so true arcs stay in the model and only
  checks use the approximation (within 0.01 mm).
- Libraries: React, Three.js, Konva, Clipper2, Vite, Vitest, Playwright *(my call)*. Versions are pinned.
- Electron runs with context isolation on and Node access off in the window. The window reaches files only through a
  small, fixed set of calls.
- The app works fully offline.

### Testing

- Exact checks on areas, lengths and positions for a set of sample kitchens, including out-of-square corners.
- DXF files read back and compared with the model.
- A save, close and reopen round trip, and recovery after a forced exit.
- Click-through tests of drawing a top, plus screenshots of the 3D view.
- Before first real use: a package reviewed by the fabricator, including opening the DXF, and a print measured with a
  ruler.

### Building the installer

Development and tests run on Linux. GitHub Actions builds the Windows installer on request or for a release. The
repository is public, so Actions minutes are free.

## Build order

Each stage ends with something that can be opened and tried.

1. **Draw:** app window, straight / L / U / island tops, typed dimensions, 2 cm and 3 cm, laminated edges with
   cross-sections, undo, save and open. First Windows installer, so it can be tried.
2. **See:** 3D view, materials, edge profiles in 3D, overhang and cabinet height.
3. **Detail:** free outlines and out-of-square corners, cutouts, backsplash, radii, seams, waterfall ends, warnings.
4. **Send:** fabricator package, DXF, customer PDF, revisions.
5. **Room:** walls, windows, doors and cabinet boxes for context.

The room comes last because a top can be drawn and sent without one *(my call)*.

## Risks

- **Photo-quality stills.** `three-gpu-pathtracer` describes its WebGPU version as not yet stable. Version 1 instead
  keeps refining the picture while the view is still, averaging many real-time frames lit from many directions. That
  gives soft shadows and shading in corners on any graphics card, but no mirror-like reflections between objects.
- **Cutout exports.** The early test exported only an outline to DXF. Cutouts and arcs are still to be proven.
- **Fabricator needs.** The package follows common practice, not a specific fabricator's request. Show them a sample
  before stage 4 is finished.
