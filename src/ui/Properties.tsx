import { useEffect, useState } from 'react';
import { BUILDS, buildsFor, PROFILES, profilesFor, THREE_CM, TWO_CM, type Build, type Edge, type EdgeKind } from '../geometry/edges';
import { SHAPES, sideLengths } from '../geometry/outline';
import { formatLength, type Unit } from '../geometry/units';
import type { Top } from '../model/design';
import { LengthField } from './LengthField';
import { SectionView } from './SectionView';
import { run, runApp, runOrTell, select } from './store';

const KINDS: Record<EdgeKind, string> = { finished: 'Finished', wall: 'Against wall', appliance: 'Appliance' };

function Choice<T extends string | number>(p: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="group" aria-label={p.label}>
      {p.options.map(([value, text]) => (
        <button key={value} type="button" aria-pressed={value === p.value} onClick={() => p.onChange(value)}>{text}</button>
      ))}
    </div>
  );
}

function NameField({ top }: { top: Top }) {
  const [draft, setDraft] = useState(top.name);
  useEffect(() => setDraft(top.name), [top.name]);
  const commit = () => {
    if (draft.trim() !== top.name) runOrTell({ type: 'rename', id: top.id, name: draft });
    setDraft(top.name);
  };
  return (
    <input
      className="name" aria-label="Top name" value={draft} maxLength={40} data-typing={draft !== top.name}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(top.name);
      }}
    />
  );
}

export function Properties({ top, side, unit }: { top: Top; side: number | null; unit: Unit }) {
  const info = SHAPES[top.shape];
  const lengths = sideLengths(top.shape, top.dims);
  const edge = side === null ? null : top.edges[side]!;
  return (
    <>
      <header className="top-head">
        <span>Top</span>
        <NameField key={top.id} top={top} />
        <small>{info.name}</small>
      </header>

      <section>
        <h2>Size</h2>
        {Object.entries(info.dims).map(([dim, label]) => (
          <LengthField
            key={`${top.id} ${dim}`} label={label} value={top.dims[dim]!} unit={unit}
            onCommit={(value) => run({ type: 'setDim', id: top.id, dim, value })}
          />
        ))}
        <Choice
          label="Thickness" value={top.thickness} options={[[TWO_CM, '2 cm'], [THREE_CM, '3 cm']]}
          onChange={(thickness) => runOrTell({ type: 'setThickness', id: top.id, thickness })}
        />
      </section>

      <section>
        <h2>Edges</h2>
        <ul className="sides">
          {info.sides.map((name, i) => {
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

      {edge ? <EdgeEditor key={`${top.id} ${side}`} top={top} side={side!} edge={edge} unit={unit} /> : <p className="hint">Choose a side here or on the plan to set its edge.</p>}

      <section className="actions">
        <button type="button" onClick={() => void runApp('rotate')}>Turn</button>
        <button type="button" onClick={() => void runApp('mirror')}>Mirror</button>
        <button type="button" onClick={() => void runApp('duplicate')}>Duplicate</button>
        <button type="button" onClick={() => void runApp('delete')}>Delete</button>
      </section>
    </>
  );
}

function EdgeEditor({ top, side, edge, unit }: { top: Top; side: number; edge: Edge; unit: Unit }) {
  const change = (e: Partial<Edge>) => run({ type: 'setEdge', id: top.id, side, edge: e });
  return (
    <section className="edge">
      <h2>{SHAPES[top.shape].sides[side]}</h2>
      <Choice label="Side is" value={edge.kind} options={Object.entries(KINDS) as [EdgeKind, string][]} onChange={(kind) => void change({ kind })} />
      {edge.kind === 'finished' && (
        <>
          <SectionView edge={edge} thickness={top.thickness} unit={unit} />
          <label className="row">
            <span>Build</span>
            <select value={edge.build} onChange={(e) => void change({ build: e.target.value as Build })}>
              {buildsFor(top.thickness).map((b) => <option key={b} value={b}>{BUILDS[b]}</option>)}
            </select>
          </label>
          {edge.build === 'mitered' && <LengthField label="Apron height" value={edge.apron} unit={unit} onCommit={(apron) => change({ apron })} />}
          <div className="profiles" role="group" aria-label="Edge finish">
            {profilesFor(edge.build, top.thickness).map((p) => (
              <button key={p} type="button" aria-pressed={p === edge.profile} onClick={() => void change({ profile: p })}>
                <SectionView edge={{ ...edge, profile: p }} thickness={top.thickness} />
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
