import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type Konva from 'konva';
import { Circle, Group, Label, Layer, Line, Rect, Shape as KShape, Stage, Tag, Text } from 'react-konva';
import { CUTOUT_KINDS, cutoutCenter, cutoutRing, isRound, seamLine, splashBlocks, stoneOutline, type Cutout } from '../geometry/cutouts';
import { STRIP, type Pt } from '../geometry/edges';
import { bounds, dimLines, frameOf, insideOf, lengthsOf, outlineOf, placement, ringGap, SHAPES, toPlan, worldOutline, type DimLine } from '../geometry/outline';
import { corner, roundedOutline } from '../geometry/solid';
import { formatLength, INCH } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { LengthField } from '../ui/LengthField';
import type { Command } from '../model/commands';
import { commitTyping, run, runOrTell, select } from '../ui/store';

const INK = '#26323a';
const PICK = '#0b6fb8';
const FONT = '"Segoe UI", system-ui, sans-serif';
const DIM_GAP = 30;
/** Sizes are always written level, so beside a top they need more room. */
const SIDE_GAP = 44;
const SNAP_PX = 8;

interface View {
  /** Pixels per unit of length. */
  k: number;
  x: number;
  y: number;
}

/** Lines up edges with neighbouring tops when close, otherwise lands on whole inches. */
function snap(top: Top, others: Top[], x: number, y: number, reach: number): Pt {
  const size = bounds(worldOutline(top));
  const near = (value: number, extent: number, lines: number[]) => {
    let best = Math.round(value / INCH) * INCH;
    let gap = reach;
    for (const line of lines) {
      for (const candidate of [line, line - extent]) {
        const d = Math.abs(candidate - value);
        if (d < gap) [best, gap] = [candidate, d];
      }
    }
    return best;
  };
  const boxes = others.map((t) => bounds(worldOutline(t)));
  return {
    x: near(x, size.w, boxes.flatMap((b) => [b.x, b.x + b.w])),
    y: near(y, size.h, boxes.flatMap((b) => [b.y, b.y + b.h])),
  };
}

/** What a dimension on the plan is called, what it is, and how to change it. */
function sizeOf(top: Top, dim: string): { label: string; value: number; change: (value: number) => Command } {
  if (top.shape !== 'free') return { label: SHAPES[top.shape].dims[dim]!, value: top.dims[dim]!, change: (value) => ({ type: 'setDim', id: top.id, dim, value }) };
  const side = Number(dim);
  return { label: `Side ${side + 1}`, value: Math.round(lengthsOf(top.points!)[side]!), change: (value) => ({ type: 'setSideLength', id: top.id, side, value }) };
}

export function PlanView({ design, topId, side, item, fit }: { design: Design; topId: number | null; side: number | null; item: number | null; fit: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ k: 6 / INCH, x: 120, y: 120 });
  const [typing, setTyping] = useState<{ id: number; dim: string } | null>(null);
  const pan = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setSize({ w: Math.floor(e!.contentRect.width), h: Math.floor(e!.contentRect.height) }));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const ready = size.w > 0;
  const showAll = () => {
    if (!ready || design.tops.length === 0) return;
    const b = bounds(design.tops.flatMap(worldOutline));
    const pad = Math.min(100, size.w / 5);
    const k = Math.min((size.w - 2 * pad) / b.w, (size.h - 2 * pad) / b.h, 9 / INCH);
    setView({ k, x: size.w / 2 - (b.x + b.w / 2) * k, y: size.h / 2 - (b.y + b.h / 2) * k });
  };
  // when asked to fit or given a different space, not on every edit
  useEffect(showAll, [fit, size.w, size.h]);

  // a top that was resized or turned past the edge of the plan is brought back into sight
  const picked = design.tops.find((t) => t.id === topId);
  const last = useRef(picked);
  useEffect(() => {
    const before = last.current;
    last.current = picked;
    if (!picked || before?.id !== picked.id) return;
    if (before.dims === picked.dims && before.points === picked.points && before.angles === picked.angles && before.rotation === picked.rotation) return;
    const b = bounds(worldOutline(picked));
    const room = SIDE_GAP + 14;
    const left = b.x * view.k + view.x;
    const top = b.y * view.k + view.y;
    if (left < room || top < room || left + b.w * view.k > size.w - room || top + b.h * view.k > size.h - room) showAll();
  }, [picked]);

  useEffect(() => {
    const move = (e: MouseEvent) => {
      const p = pan.current;
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) < 4) return;
      pan.current = { x: e.clientX, y: e.clientY, moved: true };
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    };
    const up = () => {
      if (pan.current && !pan.current.moved) select(null);
      pan.current = null;
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, []);

  const zoom = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const at = e.target.getStage()?.getPointerPosition();
    if (!at) return;
    setTyping(null);
    setView((v) => {
      const k = Math.min(Math.max(v.k * Math.exp(-e.evt.deltaY * 0.0012), 0.2 / INCH), 80 / INCH);
      return { k, x: at.x - ((at.x - v.x) * k) / v.k, y: at.y - ((at.y - v.y) * k) / v.k };
    });
  };

  const open = typing && design.tops.find((t) => t.id === typing.id);
  const openLine = open && dimLines(open).find((l) => l.dim === typing.dim);
  const spot = open && openLine ? middle(openLine, view) : null;
  const typed = open && openLine ? sizeOf(open, typing.dim) : null;

  return (
    <div className="plan" ref={box}>
      {ready && (
        <Stage
          width={size.w} height={size.h} onWheel={zoom}
          onMouseDown={(e) => {
            commitTyping();
            if (e.target === e.target.getStage() || e.evt.button === 1) pan.current = { x: e.evt.clientX, y: e.evt.clientY, moved: e.evt.button === 1 };
          }}
        >
          <Layer listening={false}>
            <KShape sceneFunc={(ctx) => grid(ctx, view, size)} />
          </Layer>
          <Layer>
            {design.tops.map((top) => (
              <TopShape
                key={top.id} top={top} view={view} unit={design.unit} selected={top.id === topId} side={top.id === topId ? side : null} item={top.id === topId ? item : null}
                others={design.tops.filter((t) => t !== top)}
                onType={(dim) => {
                  select(top.id);
                  setTyping({ id: top.id, dim });
                }}
              />
            ))}
          </Layer>
        </Stage>
      )}
      {open && typed && spot && (
        <div className="on-plan" ref={(el) => { if (el) { el.style.left = `${spot.x}px`; el.style.top = `${spot.y}px`; } }}>
          <LengthField
            key={`${typing.id} ${typing.dim}`} floating label={typed.label} value={typed.value} unit={design.unit}
            onCommit={(value) => run(typed.change(value))} onDone={() => setTyping(null)}
          />
        </div>
      )}
    </div>
  );
}

function middle(l: DimLine, v: View): Pt {
  return { x: ((l.a.x + l.b.x) / 2) * v.k + v.x + l.out.x * SIDE_GAP, y: ((l.a.y + l.b.y) / 2) * v.k + v.y + l.out.y * DIM_GAP };
}

function grid(ctx: Konva.Context, v: View, size: { w: number; h: number }) {
  const foot = 12 * INCH * v.k;
  const lines = (step: number, color: string) => {
    if (step < 7) return;
    ctx.beginPath();
    for (let x = ((v.x % step) + step) % step; x < size.w; x += step) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, size.h);
    }
    for (let y = ((v.y % step) + step) % step; y < size.h; y += step) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(size.w, Math.round(y) + 0.5);
    }
    ctx.setAttr('strokeStyle', color);
    ctx.setAttr('lineWidth', 1);
    ctx.stroke();
  };
  lines(foot, '#e6eaec');
  lines(foot * 4, '#d6dcdf');
}

interface TopProps {
  top: Top;
  others: Top[];
  view: View;
  unit: Design['unit'];
  selected: boolean;
  side: number | null;
  item: number | null;
  onType: (dim: string) => void;
}

const flatten = (points: Pt[]) => points.flatMap((p) => [p.x, p.y]);
const pointer = (style: string) => (e: Konva.KonvaEventObject<MouseEvent>) => {
  e.target.getStage()!.container().style.cursor = style;
};

/** The roomiest place for the name, clear of edges and openings. */
function nameSpot(outline: Pt[], openings: Pt[][]): Pt {
  const b = bounds(outline);
  let best = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  let most = -Infinity;
  for (let i = 1; i < 16; i++) {
    for (let j = 1; j < 16; j++) {
      const p = { x: b.x + (b.w * i) / 16, y: b.y + (b.h * j) / 16 };
      if (!insideOf(p, outline) || openings.some((o) => insideOf(p, o))) continue;
      // a wide, low box is what a name needs
      const room = Math.min(...[outline, ...openings].map((r) => ringGap(r, [{ x: p.x - 30, y: p.y }, { x: p.x + 30, y: p.y }])));
      const score = Math.min(room, 40) - 0.01 * Math.hypot(p.x - b.x - b.w / 2, p.y - b.y - b.h / 2);
      if (score > most) [best, most] = [p, score];
    }
  }
  return best;
}

function TopShape({ top, others, view, unit, selected, side, item, onType }: TopProps) {
  const [ghost, setGhost] = useState<Pt[] | null>(null);
  const { k } = view;
  const rel = (p: Pt): Pt => ({ x: (p.x - top.x) * k, y: (p.y - top.y) * k });
  const at = toPlan(top);
  const paint = (points: Pt[]) => points.map((p) => rel(at(p)));
  const cut = stoneOutline(top);
  const round = roundedOutline(cut.points, cut.radii);
  const flat = flatten(paint(round.ring));
  const openings = top.cutouts.map((c) => paint(cutoutRing(top, c)));
  // panning redraws every top, and this is the slow part
  const label = useMemo(() => nameSpot(paint(round.ring), openings), [top, k]);
  const inward = top.mirrored ? -1 : 1;

  return (
    <Group
      x={top.x * k + view.x} y={top.y * k + view.y} draggable dragDistance={4}
      onDragStart={() => select(top.id, side)}
      onDragMove={(e) => {
        const at = snap(top, others, (e.target.x() - view.x) / k, (e.target.y() - view.y) / k, SNAP_PX / k);
        e.target.position({ x: at.x * k + view.x, y: at.y * k + view.y });
      }}
      onDragEnd={(e) => runOrTell({
        type: 'move', id: top.id, ...snap(top, others, (e.target.x() - view.x) / k, (e.target.y() - view.y) / k, SNAP_PX / k),
      })}
    >
      <Line
        points={flat} closed fill={selected ? '#e3eff8' : '#fbfaf7'} stroke={INK} strokeWidth={1}
        onClick={() => select(top.id)} onMouseEnter={pointer('move')} onMouseLeave={pointer('default')}
      />
      {splashBlocks(top, corner).map((b) => <Line key={b.side} listening={false} points={flatten(paint(b.ring))} closed fill="#d9dfe2" stroke="#8b979e" strokeWidth={0.75} />)}
      {round.sides.map((run, n) => {
        const path = paint(run);
        const i = cut.sides[n]!;
        if (i < 0) return <Line key={n} listening={false} points={flatten(path)} stroke={INK} strokeWidth={1} />;
        const e = top.edges[i]!;
        const len = path.reduce((sum, p, j) => (j ? sum + Math.hypot(p.x - path[j - 1]!.x, p.y - path[j - 1]!.y) : 0), 0);
        const inset = STRIP * k;
        const picked = i === side;
        const built = e.kind === 'finished' && e.build !== 'single';
        const moved = (by: number) => flatten(path.map((p, j) => {
          const a = path[Math.max(0, j - 1)]!;
          const b = path[Math.min(path.length - 1, j + 1)]!;
          const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          return { x: p.x - ((b.y - a.y) / l) * inward * by, y: p.y + ((b.x - a.x) / l) * inward * by };
        }));
        return (
          <Group key={n}>
            {built && len > 3 * inset && <Line listening={false} stroke={picked ? PICK : INK} strokeWidth={1} dash={[5, 4]} opacity={0.7} points={moved(inset)} />}
            {e.kind === 'wall' && <Line listening={false} stroke="#a9b3b8" strokeWidth={6} points={moved(-4)} />}
            <Line
              points={flatten(path)} hitStrokeWidth={14} lineCap="round"
              stroke={picked ? PICK : INK} strokeWidth={picked ? 5 : e.kind === 'finished' ? 3 : 1} dash={e.kind === 'appliance' ? [2, 5] : undefined}
              onClick={() => select(top.id, i)} onMouseEnter={pointer('pointer')} onMouseLeave={pointer('default')}
            />
          </Group>
        );
      })}
      {top.cutouts.map((c, i) => <CutoutShape key={c.id} top={top} cutout={c} ring={openings[i]!} paint={paint} k={k} picked={c.id === item} />)}
      {top.seams.map((s) => (
        <Slide key={s.id} top={top} item={s} k={k} onMove={(along) => ({ type: 'setSeam', id: top.id, item: s.id, along })}>
          <Line points={flatten(paint(seamLine(top, s)))} stroke={s.id === item ? PICK : '#b3261e'} strokeWidth={s.id === item ? 3 : 1.5} dash={[10, 4, 2, 4]} hitStrokeWidth={14} />
        </Slide>
      ))}
      <Text
        listening={false} x={label.x - 60} y={label.y - 9} width={120} align="center" text={top.name} wrap="none" ellipsis
        fontSize={18} fontStyle="600" fontFamily={FONT} fill={selected ? PICK : INK}
      />
      {dimLines(top).map((l) => {
        const a = rel(l.a);
        const b = rel(l.b);
        const ox = l.out.x * SIDE_GAP;
        const oy = l.out.y * DIM_GAP;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        // short slashes at each end, as on a shop drawing
        const tick = (p: Pt) => [p.x + ox - 4, p.y + oy + 4, p.x + ox + 4, p.y + oy - 4];
        const color = selected ? PICK : '#6b7880';
        const text = formatLength(sizeOf(top, l.dim).value, unit);
        const w = text.length * 7.2 + 12;
        const outside = ox !== 0 || oy !== 0;
        return (
          <Group key={l.dim}>
            <Line listening={false} points={[a.x + ox, a.y + oy, b.x + ox, b.y + oy]} stroke={color} strokeWidth={1} />
            {[a, b].map((p, i) => (
              <Group key={i} listening={false}>
                {outside && <Line points={[p.x + ox * 0.25, p.y + oy * 0.3, p.x + ox * 1.2, p.y + oy * 1.2]} stroke={color} strokeWidth={0.75} />}
                <Line points={tick(p)} stroke={color} strokeWidth={1.5} />
              </Group>
            ))}
            {(selected || len > 34) && (
              <Label
                x={(a.x + b.x) / 2 + ox - w / 2} y={(a.y + b.y) / 2 + oy - 10}
                onClick={() => onType(l.dim)} onMouseEnter={pointer('text')} onMouseLeave={pointer('default')}
              >
                <Tag fill={outside ? '#ffffff' : selected ? '#e3eff8' : '#fbfaf7'} />
                <Text text={text} width={w} height={20} align="center" verticalAlign="middle" fontSize={13} fontFamily={FONT} fill={selected ? PICK : INK} />
              </Label>
            )}
          </Group>
        );
      })}
      {ghost && <Line listening={false} points={flatten(paint(ghost))} closed stroke={PICK} strokeWidth={1.5} dash={[6, 4]} />}
      {selected && top.points?.map((p, i) => {
        const here = rel(at(p));
        const dragged = (e: Konva.KonvaEventObject<DragEvent>) => cornerAt(top, i, { x: e.target.x() / k + top.x, y: e.target.y() / k + top.y }, SNAP_PX / k);
        return (
          <Rect
            key={i} x={here.x} y={here.y} offsetX={6} offsetY={6} width={12} height={12} fill="#fff" stroke={PICK} strokeWidth={2} draggable
            onMouseEnter={pointer('grab')} onMouseLeave={pointer('default')} onDragStart={quiet}
            onDragMove={(e) => {
              quiet(e);
              setGhost(top.points!.map((q, j) => (j === i ? dragged(e) : q)));
            }}
            onDragEnd={(e) => {
              quiet(e);
              const to = dragged(e);
              setGhost(null);
              e.target.position(here);
              runOrTell({ type: 'movePoint', id: top.id, point: i, ...to });
            }}
          />
        );
      })}
    </Group>
  );
}

/** Stops the top underneath from thinking it was dragged too. */
const quiet = (e: Konva.KonvaEventObject<DragEvent>) => {
  e.cancelBubble = true;
};

/** Where a dragged corner lands on the unturned top: in line with its neighbours, or on whole inches. */
function cornerAt(top: Top, i: number, plan: Pt, reach: number): Pt {
  const { origin, right, front } = placement(top);
  const d = { x: plan.x - origin.x, y: plan.y - origin.y };
  const p = top.points!;
  const beside = [p[(i + p.length - 1) % p.length]!, p[(i + 1) % p.length]!];
  const near = (v: number, lines: number[]) => lines.find((l) => Math.abs(l - v) < reach) ?? Math.round(v / INCH) * INCH;
  return { x: near(d.x * right.x + d.y * right.y, beside.map((q) => q.x)), y: near(d.x * front.x + d.y * front.y, beside.map((q) => q.y)) };
}

interface SlideProps {
  top: Top;
  item: { id: number; side: number; along: number; setback?: number };
  k: number;
  onMove: (along: number, setback: number) => Command;
  children: ReactNode;
}

/** Something that slides along its side, and in and out if it has a setback. */
function Slide({ top, item, k, onMove, children }: SlideProps) {
  const f = frameOf(outlineOf(top), item.side);
  const at = toPlan(top);
  const zero = at({ x: 0, y: 0 });
  const way = (d: Pt) => {
    const p = at({ x: d.x * 1e6, y: d.y * 1e6 });
    return { x: (p.x - zero.x) / 1e6, y: (p.y - zero.y) / 1e6 };
  };
  const along = way(f.along);
  const inward = way(f.inward);
  const landed = (e: Konva.KonvaEventObject<DragEvent>) => {
    const d = { x: e.target.x() / k, y: e.target.y() / k };
    const reach = SNAP_PX / k;
    const half = Math.round(f.length / 2);
    const step = INCH / 2;
    const a = item.along - (d.x * along.x + d.y * along.y);
    const s = (item.setback ?? 0) + d.x * inward.x + d.y * inward.y;
    return {
      along: Math.abs(a - half) < reach ? half : Math.round(a / step) * step,
      // a sideways drag does not also nudge it in or out
      setback: item.setback === undefined || Math.abs(s - item.setback) < reach ? item.setback ?? 0 : Math.max(0, Math.round(s / (INCH / 4)) * (INCH / 4)),
    };
  };
  return (
    <Group
      draggable dragDistance={4} onClick={() => select(top.id, null, item.id)} onMouseEnter={pointer('move')} onMouseLeave={pointer('default')}
      onDragStart={(e) => {
        quiet(e);
        select(top.id, null, item.id);
      }}
      onDragMove={(e) => {
        quiet(e);
        const to = landed(e);
        const s = item.along - to.along;
        const v = to.setback - (item.setback ?? 0);
        e.target.position({ x: (along.x * s + inward.x * v) * k, y: (along.y * s + inward.y * v) * k });
      }}
      onDragEnd={(e) => {
        quiet(e);
        const to = landed(e);
        e.target.position({ x: 0, y: 0 });
        runOrTell(onMove(to.along, to.setback));
      }}
    >
      {children}
    </Group>
  );
}

function CutoutShape({ top, cutout: c, ring, paint, k, picked }: { top: Top; cutout: Cutout; ring: Pt[]; paint: (p: Pt[]) => Pt[]; k: number; picked: boolean }) {
  const { center, frame: f } = cutoutCenter(top, c);
  const spot = (u: number, v: number) => paint([{ x: center.x + f.along.x * u * c.width + f.inward.x * v * c.depth, y: center.y + f.along.y * u * c.width + f.inward.y * v * c.depth }])[0]!;
  const stroke = picked ? PICK : INK;
  const b = bounds(ring);
  const middle = spot(0, 0);
  const fits = b.w > c.name.length * 6.4 + 10 && b.h > 34;
  const burners: [number, number][] = [[-0.29, -0.23], [-0.29, 0.23], [0.29, -0.23], [0.29, 0.23]];
  const slides = c.kind === 'farmhouse' ? { id: c.id, side: c.side, along: c.along } : c;
  return (
    <Slide top={top} item={slides} k={k} onMove={(along, setback) => ({ type: 'setCutout', id: top.id, item: c.id, change: c.kind === 'farmhouse' ? { along } : { along, setback } })}>
      <Line
        points={flatten(ring)} closed fill={picked ? '#cfe3f3' : c.kind === 'cooktop' ? '#e4e6e7' : '#ffffff'} stroke={stroke} strokeWidth={picked ? 2.5 : 1.25}
        hitStrokeWidth={isRound(c) ? 14 : 4}
      />
      {(c.kind === 'dropin' || c.kind === 'cooktop') && <Line listening={false} points={flatten(paint(cutoutRing(top, c, 0.75 * INCH)))} closed stroke={stroke} strokeWidth={0.75} />}
      {c.kind === 'cooktop' && burners.map(([u, v]) => {
        const p = spot(u, v);
        return <Circle key={`${u} ${v}`} listening={false} x={p.x} y={p.y} radius={Math.min(c.width * 0.13, c.depth * 0.18) * k} stroke={stroke} strokeWidth={0.75} />;
      })}
      {!isRound(c) && c.kind !== 'cooktop' && <Circle listening={false} x={middle.x} y={middle.y + (fits ? 12 : 0)} radius={Math.max(2, 1.75 * INCH * k * (fits ? 0.6 : 1))} stroke={stroke} strokeWidth={0.75} />}
      {fits && (
        <Text
          listening={false} x={middle.x - b.w / 2} y={middle.y - (c.kind === 'cooktop' ? 6 : 13)} width={b.w} align="center" fontSize={12} fontFamily={FONT} fill={stroke}
          text={c.name || CUTOUT_KINDS[c.kind]}
        />
      )}
    </Slide>
  );
}
