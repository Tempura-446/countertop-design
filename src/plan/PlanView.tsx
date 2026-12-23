import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Group, Label, Layer, Line, Shape as KShape, Stage, Tag, Text } from 'react-konva';
import { STRIP, type Pt } from '../geometry/edges';
import { bounds, dimLines, SHAPES, worldOutline, type DimLine } from '../geometry/outline';
import { formatLength, INCH } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { LengthField } from '../ui/LengthField';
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

export function PlanView({ design, topId, side, fit }: { design: Design; topId: number | null; side: number | null; fit: number }) {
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
    if (before.dims === picked.dims && before.rotation === picked.rotation) return;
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
                key={top.id} top={top} view={view} unit={design.unit} selected={top.id === topId} side={top.id === topId ? side : null}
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
      {open && openLine && spot && (
        <div className="on-plan" ref={(el) => { if (el) { el.style.left = `${spot.x}px`; el.style.top = `${spot.y}px`; } }}>
          <LengthField
            key={`${typing.id} ${typing.dim}`} floating label={SHAPES[open.shape].dims[typing.dim]!} value={open.dims[typing.dim]!} unit={design.unit}
            onCommit={(value) => run({ type: 'setDim', id: open.id, dim: typing.dim, value })} onDone={() => setTyping(null)}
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
  onType: (dim: string) => void;
}

function TopShape({ top, others, view, unit, selected, side, onType }: TopProps) {
  const { k } = view;
  const rel = (p: Pt): Pt => ({ x: (p.x - top.x) * k, y: (p.y - top.y) * k });
  const outline = worldOutline(top).map(rel);
  const flat = outline.flatMap((p) => [p.x, p.y]);
  const inward = top.mirrored ? -1 : 1;
  const inner = outline[top.shape === 'l' ? 3 : top.shape === 'u' ? 5 : 2]!;
  const label = { x: (outline[0]!.x + inner.x) / 2, y: (outline[0]!.y + inner.y) / 2 };
  const pointer = (style: string) => (e: Konva.KonvaEventObject<MouseEvent>) => {
    e.target.getStage()!.container().style.cursor = style;
  };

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
      {outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        const e = top.edges[i]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const n = { x: (-(b.y - a.y) / len) * inward, y: ((b.x - a.x) / len) * inward };
        const inset = STRIP * k;
        const picked = i === side;
        const built = e.kind === 'finished' && e.build !== 'single';
        return (
          <Group key={i}>
            {built && len > 3 * inset && (
              <Line
                listening={false} stroke={picked ? PICK : INK} strokeWidth={1} dash={[5, 4]} opacity={0.7}
                points={[a.x + n.x * inset, a.y + n.y * inset, b.x + n.x * inset, b.y + n.y * inset]}
              />
            )}
            {e.kind === 'wall' && (
              <Line listening={false} stroke="#a9b3b8" strokeWidth={6} points={[a.x - n.x * 4, a.y - n.y * 4, b.x - n.x * 4, b.y - n.y * 4]} />
            )}
            <Line
              points={[a.x, a.y, b.x, b.y]} hitStrokeWidth={14} lineCap="round"
              stroke={picked ? PICK : INK} strokeWidth={picked ? 5 : e.kind === 'finished' ? 3 : 1} dash={e.kind === 'appliance' ? [2, 5] : undefined}
              onClick={() => select(top.id, i)} onMouseEnter={pointer('pointer')} onMouseLeave={pointer('default')}
            />
          </Group>
        );
      })}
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
        const text = formatLength(top.dims[l.dim]!, unit);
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
    </Group>
  );
}
