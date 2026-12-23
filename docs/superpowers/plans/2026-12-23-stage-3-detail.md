# Stage 3 (Detail) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Everything a fabricator needs to know about the stone: cutouts, backsplash, rounded and out-of-square corners,
free shapes, seams, waterfall ends and warnings, plus clearly better 3D pictures.

**Architecture:** `outline.ts` gives the plain outline, `cutouts.ts` turns it into the stone actually cut (farmhouse
notches, holes, seams), and both the plan and `solid.ts` draw from that. The 3D view averages many jittered frames
while it is still.

**Spec:** `docs/superpowers/specs/2026-12-23-countertop-design-design.md`

## Review focus

1. Stage 1 and 2 files must still open. (Task 1)
2. Shrinking a top must not leave a sink hanging outside it. (Task 1)
3. A rounded corner tighter than its edge profile must not turn inside out. (Task 1)
4. Delete must remove the selected sink, not the whole top. (Task 2)
5. A slow graphics card must stay usable while the picture refines. (Task 3)

## Tasks

### Task 1: Geometry and model
- `localOutline(shape, dims, { angles, points })`, `stoneOutline(top)`, `cutoutRing(top, cutout)`, `seamLine(top, seam)`,
  `splashBlocks(top)`, `warnings(design)`, file version 3
- [x] Tests first, then code. Commit.

### Task 2: Catalog, plan and panels
- Generic sinks, cooktops and holes; own sizes; drag on the plan; corner, angle, seam and free-shape editing; warnings
- [x] Click-through tests. Commit.

### Task 3: Rendering
- Sinks, cooktops, faucets, doors and walls in 3D; refined lighting; finer stone painted without freezing the program
- [x] Look at the pictures, click-through tests. Commit.
