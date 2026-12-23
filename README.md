# Countertop Design

A Windows desktop program for designing countertops, in the style of 2020 Design: draw the tops in plan, see them in 3D,
and hand the fabricator a complete package.

**Stages 1 to 3 of 5 (Draw, See, Detail) are built:** straight, L, U, island and free-shape tops with typed sizes, 2 cm and
3 cm, laminated, mitered and waterfall edges, sinks, cooktops, holes, seams and backsplash, and a 3D view with stone
materials, photos of real slabs and saved pictures. Drawings and the fabricator package come next. See the
[design](docs/superpowers/specs/2026-12-23-countertop-design-design.md).

## Using it

- Pick a shape on the left. Click any size on the plan, or use the panel on the right, and type `25 1/2`, `2' 1 1/2` or `650mm`.
- Click a side to set its edge. Drag a top to move it; it lines up with its neighbours.
- Drag empty space to pan, scroll to zoom.
- **Both** or **3D** shows the design in 3D: drag to turn it, right-drag to slide, scroll to zoom to the mouse, click an edge to select it.
- Select a top and pick a sink, cooktop or hole on the left. Drag it along the top, or type where it goes. **Keep this size** saves
  your own sizes on this computer.
- **Turn into a free shape** gives every corner a handle to drag. Corners between two finished sides can be rounded.
- **Worth checking** lists advice, such as thin stone beside a sink. It never stops you.
- The 3D picture sharpens and gains soft shadows when you stop moving. **Save picture** always waits for the finished one.
- **Add a photo** makes a material from a straight-on picture of a slab. Type the real width it shows.

| Key | Does |
|---|---|
| R, M | Turn, mirror the selected top |
| Ctrl+D, Delete | Duplicate it, delete the selected sink, seam or top |
| F | Fit everything in view |
| Ctrl+Z, Ctrl+Y | Undo, redo |

## Working on it

Needs Node 22 or later.

```
npm ci
npm start            # build and open the app
npm run typecheck
npm test             # sizes, edges, files
npm run build && npm run e2e   # click-through tests in the real app
```

The Windows installer is built by GitHub Actions when a pull request has the `installer` label, or by hand from the Actions tab.
