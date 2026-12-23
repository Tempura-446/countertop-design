import { CUTOUT_KINDS, isRound, type Cutout, type Seam } from '../geometry/cutouts';
import { sideNames } from '../geometry/outline';
import type { Unit } from '../geometry/units';
import { CATALOG } from '../model/catalog';
import type { NewCutout } from '../model/commands';
import type { Design, Top } from '../model/design';
import { LengthField } from './LengthField';
import { forgetOwn, keepOwn, useOwn } from './own';
import { run, runOrTell, select, tell } from './store';
import { TextField } from './TextField';

const KEEP_FAILED = 'This computer would not keep the size for later designs.';

/** Sinks, cooktops, holes and seams to put on the selected top. */
export function CutoutCatalog({ design, top, side }: { design: Design; top: Top | null; side: number | null }) {
  const own = useOwn();
  const target = top ?? (design.tops.length === 1 ? design.tops[0]! : null);
  const at = side === null || !top ? {} : { side };
  const put = (cutout: NewCutout) => runOrTell({ type: 'addCutout', id: target!.id, cutout, ...at });
  return (
    <>
      <h2>Add to a top</h2>
      {!target && <p className="hint">Select a top first.</p>}
      {CATALOG.map((g) => (
        <details key={g.group} open={g.group === 'Sinks'}>
          <summary>{g.group}</summary>
          {g.items.map((c) => <button key={c.name} type="button" disabled={!target} onClick={() => put(c)}>{c.name}</button>)}
        </details>
      ))}
      {own.length > 0 && (
        <details open>
          <summary>Your sizes</summary>
          {own.map((c) => (
            <div className="own" key={c.name}>
              <button type="button" disabled={!target} onClick={() => put(c)}>{c.name}</button>
              <button type="button" title="Forget this size" aria-label={`Forget ${c.name}`} onClick={() => { if (!forgetOwn(c.name)) tell(KEEP_FAILED); }}>×</button>
            </div>
          ))}
        </details>
      )}
      <button type="button" disabled={!target} onClick={() => runOrTell({ type: 'addSeam', id: target!.id, ...at })}>Seam</button>
    </>
  );
}

/** What a distance along a side is measured from: the side it ends at. */
function fromEnd(top: Top, side: number): string {
  const names = sideNames(top.shape, top.edges.length);
  return names[(side + 1) % names.length]!.toLowerCase();
}

export function CutoutEditor({ top, cutout: c, unit }: { top: Top; cutout: Cutout; unit: Unit }) {
  const change = (next: Partial<Omit<Cutout, 'id' | 'kind'>>) => run({ type: 'setCutout', id: top.id, item: c.id, change: next });
  const side = sideNames(top.shape, top.edges.length)[c.side]!.toLowerCase();
  const length = (label: string, value: number, onCommit: (v: number) => string | null) => (
    <LengthField key={`${c.id} ${label}`} label={label} value={value} unit={unit} onCommit={onCommit} />
  );
  return (
    <section className="item">
      <h2>{CUTOUT_KINDS[c.kind]}</h2>
      <TextField key={`${c.id} name`} label="Name" value={c.name} max={60} needed onCommit={(name) => void change({ name })} />
      <TextField key={`${c.id} model`} label="Make and model" value={c.model} max={80} onCommit={(model) => void change({ model })} />
      {isRound(c) ? length('Diameter', c.width, (v) => change({ width: v, depth: v })) : (
        <>
          {length('Opening width', c.width, (width) => change({ width }))}
          {length('Opening depth', c.depth, (depth) => change({ depth }))}
          {!c.oval && length('Opening corner radius', c.radius, (radius) => change({ radius }))}
        </>
      )}
      {length(`Center from ${fromEnd(top, c.side)}`, c.along, (along) => change({ along }))}
      {c.kind !== 'farmhouse' && length(`${isRound(c) ? 'Center' : 'Opening'} from ${side}`, c.setback, (setback) => change({ setback }))}
      <label className="check">
        <input type="checkbox" checked={c.template} onChange={(e) => void change({ template: e.target.checked })} />
        Cut from the maker's template
      </label>
      <div className="actions">
        <button
          type="button" onClick={() => {
            const { kind, name, model, width, depth, radius, oval, setback } = c;
            tell(keepOwn({ kind, name, model, width, depth, radius, oval, setback }) ? `${name} is now under Your sizes.` : KEEP_FAILED);
          }}
        >
          Keep this size
        </button>
        <button type="button" onClick={() => runOrTell({ type: 'removeItem', id: top.id, item: c.id })}>Remove</button>
      </div>
    </section>
  );
}

export function SeamEditor({ top, seam, unit }: { top: Top; seam: Seam; unit: Unit }) {
  return (
    <section className="item">
      <h2>Seam</h2>
      <LengthField
        key={seam.id} label={`From ${fromEnd(top, seam.side)}`} value={seam.along} unit={unit}
        onCommit={(along) => run({ type: 'setSeam', id: top.id, item: seam.id, along })}
      />
      <div className="actions"><button type="button" onClick={() => runOrTell({ type: 'removeItem', id: top.id, item: seam.id })}>Remove</button></div>
    </section>
  );
}

/** Everything cut into a top, to pick from. */
export function ItemList({ top }: { top: Top }) {
  if (top.cutouts.length + top.seams.length === 0) return null;
  return (
    <section>
      <h2>Cutouts and seams</h2>
      <ul className="sides">
        {[...top.cutouts, ...top.seams.map((s) => ({ ...s, name: 'Seam' }))].map((i) => (
          <li key={i.id}><button type="button" className="plain" onClick={() => select(top.id, null, i.id)}>{i.name}</button></li>
        ))}
      </ul>
    </section>
  );
}
