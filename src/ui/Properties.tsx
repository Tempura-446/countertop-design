import { radiusAt } from '../geometry/cutouts';
import { BUILDS, buildsFor, DEFAULT_SPLASH, PROFILES, profilesFor, THREE_CM, TWO_CM, type Build, type Edge, type EdgeKind } from '../geometry/edges';
import { lengthsOf, outlineOf, SHAPES, sideNames } from '../geometry/outline';
import { asBuilt } from '../geometry/solid';
import { formatLength, type Unit } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { Choice } from './Choice';
import { CutoutEditor, ItemList, SeamEditor } from './Cutouts';
import { AngleField, LengthField } from './LengthField';
import { Materials } from './Materials';
import { SectionView } from './SectionView';
import { run, runApp, runOrTell, select } from './store';
import { TextField } from './TextField';
import { Warnings } from './Warnings';

const KINDS: Record<EdgeKind, string> = { finished: 'Finished', wall: 'Against wall', appliance: 'Appliance' };

export function Properties({ design, top, side, item }: { design: Design; top: Top; side: number | null; item: number | null }) {
  const { unit } = design;
  const info = SHAPES[top.shape];
  const lengths = lengthsOf(outlineOf(top)).map(Math.round);
  const names = sideNames(top.shape, lengths.length);
  const cutout = top.cutouts.find((c) => c.id === item);
  const seam = top.seams.find((s) => s.id === item);
  const edge = side === null ? null : top.edges[side]!;
  return (
    <>
      <header className="top-head">
        <span>Top</span>
        <TextField key={top.id} bare needed label="Top name" value={top.name} max={40} onCommit={(name) => runOrTell({ type: 'rename', id: top.id, name })} />
        <small>{info.name}</small>
      </header>

      {cutout && <CutoutEditor top={top} cutout={cutout} unit={unit} />}
      {seam && <SeamEditor top={top} seam={seam} unit={unit} />}
      <Warnings design={design} topId={top.id} />

      <section>
        <h2>Size</h2>
        {Object.entries(info.dims).map(([dim, label]) => (
          <LengthField
            key={`${top.id} ${dim}`} label={label} value={top.dims[dim]!} unit={unit}
            onCommit={(value) => run({ type: 'setDim', id: top.id, dim, value })}
          />
        ))}
        {Object.entries(info.angles).map(([angle, label]) => (
          <AngleField
            key={`${top.id} ${angle}`} label={label} value={top.angles?.[angle] ?? 90}
            onCommit={(value) => run({ type: 'setAngle', id: top.id, angle, value })}
          />
        ))}
        {top.shape === 'free'
          ? <p className="hint">Drag the corners on the plan, or click a size there to type it.</p>
          : <button type="button" className="wide" onClick={() => runOrTell({ type: 'toFree', id: top.id })}>Turn into a free shape</button>}
        <Choice
          label="Thickness" value={top.thickness} options={[[TWO_CM, '2 cm'], [THREE_CM, '3 cm']]}
          onChange={(thickness) => runOrTell({ type: 'setThickness', id: top.id, thickness })}
        />
        <div className="under">
          <LengthField
            key={`${top.id} height`} label="Height from floor" value={top.height} unit={unit}
            onCommit={(height) => run({ type: 'setTop', id: top.id, change: { height } })}
          />
          <label className="check">
            <input
              type="checkbox" checked={top.cabinets}
              onChange={(e) => runOrTell({ type: 'setTop', id: top.id, change: { cabinets: e.target.checked } })}
            />
            Show cabinets below
          </label>
        </div>
      </section>

      <Materials key={top.id} design={design} top={top} />

      <section>
        <h2>Edges</h2>
        <ul className="sides">
          {names.map((name, i) => {
            const e = top.edges[i]!;
            return (
              <li key={name}>
                <button type="button" aria-pressed={i === side} title={e.kind === 'finished' ? BUILDS[e.build] : undefined} onClick={() => select(top.id, i === side ? null : i)}>
                  <i className={`key ${e.kind === 'finished' && e.build !== 'single' ? 'built' : e.kind}`} />
                  <span>{name}</span>
                  <small>{e.kind === 'finished' ? PROFILES[e.profile] : KINDS[e.kind]}</small>
                  <b>{formatLength(lengths[i]!, unit)}</b>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {edge ? <EdgeEditor key={`${top.id} ${side}`} top={top} name={names[side!]!} side={side!} edge={edge} unit={unit} /> : <p className="hint">Choose a side here or on the plan to set its edge.</p>}

      <Corners top={top} names={names} unit={unit} />
      <ItemList top={top} />

      <section className="actions">
        <button type="button" onClick={() => void runApp('rotate')}>Turn</button>
        <button type="button" onClick={() => void runApp('mirror')}>Mirror</button>
        <button type="button" onClick={() => void runApp('duplicate')}>Duplicate</button>
        <button type="button" onClick={() => runOrTell({ type: 'delete', id: top.id })}>Delete</button>
      </section>
    </>
  );
}

function Corners({ top, names, unit }: { top: Top; names: string[]; unit: Unit }) {
  const n = names.length;
  const free = top.shape === 'free';
  const rounds = (i: number) => top.edges[i]!.kind === 'finished' && top.edges[(i + n - 1) % n]!.kind === 'finished';
  if (!free && !names.some((_, i) => rounds(i))) return null;
  return (
    <section className="corners">
      <h2>Corner radius</h2>
      {names.map((name, i) => {
        const label = free ? `Corner ${i + 1}` : `${names[(i + n - 1) % n]} / ${name.toLowerCase()}`;
        return (
          <div key={i}>
            {rounds(i) && <LengthField label={label} value={radiusAt(top, i)} unit={unit} onCommit={(value) => run({ type: 'setRadius', id: top.id, corner: i, value })} />}
            {free && !rounds(i) && <p>{label}</p>}
            {free && <button type="button" aria-label={`Remove corner ${i + 1}`} onClick={() => runOrTell({ type: 'removePoint', id: top.id, point: i })}>Remove</button>}
          </div>
        );
      })}
    </section>
  );
}

function EdgeEditor({ top, name, side, edge, unit }: { top: Top; name: string; side: number; edge: Edge; unit: Unit }) {
  const change = (e: Partial<Edge>) => run({ type: 'setEdge', id: top.id, side, edge: e });
  return (
    <section className="edge">
      <h2>{name}</h2>
      <Choice label="Side is" value={edge.kind} options={Object.entries(KINDS) as [EdgeKind, string][]} onChange={(kind) => void change({ kind })} />
      {top.shape === 'free' && <button type="button" className="wide" onClick={() => runOrTell({ type: 'addPoint', id: top.id, side })}>Add a corner in the middle</button>}
      {edge.kind === 'wall' && (
        <>
          <label className="check">
            <input type="checkbox" checked={edge.splash > 0} onChange={(e) => void change({ splash: e.target.checked ? DEFAULT_SPLASH : 0 })} />
            Backsplash
          </label>
          {edge.splash > 0 && <LengthField label="Backsplash height" value={edge.splash} unit={unit} onCommit={(splash) => change({ splash })} />}
        </>
      )}
      {edge.kind === 'finished' && (
        <>
          <SectionView edge={asBuilt(edge, top.height)} thickness={top.thickness} unit={unit} />
          <label className="row">
            <span>Build</span>
            <select value={edge.build} onChange={(e) => void change({ build: e.target.value as Build })}>
              {buildsFor(top.thickness).map((b) => <option key={b} value={b}>{BUILDS[b]}</option>)}
            </select>
          </label>
          {edge.build === 'mitered' && <LengthField label="Apron height" value={edge.apron} unit={unit} onCommit={(apron) => change({ apron })} />}
          <LengthField label="Overhang" value={edge.overhang} unit={unit} onCommit={(overhang) => change({ overhang })} />
          <div className="profiles" role="group" aria-label="Edge finish">
            {profilesFor(edge.build, top.thickness).map((p) => (
              <button key={p} type="button" aria-pressed={p === edge.profile} onClick={() => void change({ profile: p })}>
                <SectionView edge={{ ...asBuilt(edge, top.height), profile: p }} thickness={top.thickness} />
                {PROFILES[p]}
              </button>
            ))}
          </div>
          <button type="button" className="wide" onClick={() => runOrTell({ type: 'edgeToAll', id: top.id, side })}>
            Use on every finished side
          </button>
        </>
      )}
    </section>
  );
}
