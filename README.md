# Countertop Design

A Windows desktop program for designing countertops, in the style of 2020 Design: draw the tops in plan, see them in 3D,
and hand the fabricator a complete package.

**Stage 1 of 5 (Draw) is built:** straight, L, U and island tops with typed sizes, 2 cm and 3 cm, laminated and mitered
edges with cross-sections, undo, save and open, and recovery after a crash. 3D comes next. See the
[design](docs/superpowers/specs/2026-12-23-countertop-design-design.md).

## Using it

- Pick a shape on the left. Click any size on the plan, or use the panel on the right, and type `25 1/2`, `2' 1 1/2` or `650mm`.
- Click a side to set its edge. Drag a top to move it; it lines up with its neighbours.
- Drag empty space to pan, scroll to zoom.

| Key | Does |
|---|---|
| R, M | Turn, mirror the selected top |
| Ctrl+D, Delete | Duplicate, delete it |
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
