import { useEffect } from 'react';
import { bounds, SHAPES, worldOutline } from '../geometry/outline';
import { formatArea, formatFeet } from '../geometry/units';
import { makeTop, type StartShape } from '../model/design';
import { totals } from '../model/totals';
import { warnings } from '../model/warnings';
import type { AppCommand } from '../desktop/api';
import { PlanView } from '../plan/PlanView';
import { STONES } from '../view3d/stone';
import { View3D } from '../view3d/View3D';
import { Choice } from './Choice';
import { CutoutCatalog } from './Cutouts';
import { Properties } from './Properties';
import { Warnings } from './Warnings';
import { answerRecovery, run, runApp, runOrTell, select, selectedTop, show, tell, useStore } from './store';

function shortcut(e: KeyboardEvent): AppCommand | null {
  const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  const typing = e.target instanceof HTMLInputElement && e.target.dataset.typing === 'true';
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 's') return e.shiftKey ? 'saveAs' : 'save';
    if (key === 'n') return 'new';
    if (key === 'o') return 'open';
    if (key === 'd') return 'duplicate';
    // while someone is mid-word, undo belongs to the text
    if (typing) return null;
    if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
    if (key === 'y') return 'redo';
    return null;
  }
  if (field || e.altKey) return null;
  if (key === 'delete' || key === 'backspace') return 'delete';
  return key === 'r' ? 'rotate' : key === 'm' ? 'mirror' : key === 'f' ? 'fit' : null;
}

const STARTS = (Object.keys(SHAPES) as (keyof typeof SHAPES)[]).filter((s): s is StartShape => s !== 'free');

function ShapeIcon({ shape }: { shape: StartShape }) {
  const points = worldOutline(makeTop(shape, 0, '', 0, 0));
  const b = bounds(points);
  const k = 40 / Math.max(b.w, b.h);
  return (
    <svg viewBox="-3 -3 46 46" aria-hidden="true">
      <polygon points={points.map((p) => `${p.x * k + (40 - b.w * k) / 2},${p.y * k + (40 - b.h * k) / 2}`).join(' ')} />
    </svg>
  );
}

export function App() {
  const s = useStore();
  const design = s.history.present;
  const top = selectedTop(s);
  const sum = totals(design);
  const advice = warnings(design).length;
  const counts = new Map<string, number>();
  for (const c of design.tops.flatMap((t) => t.cutouts)) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) return select(null);
      const command = shortcut(e);
      if (!command) return;
      e.preventDefault();
      if (!e.repeat || command === 'undo' || command === 'redo') void runApp(command);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <div className="toolbar">
        <button type="button" onClick={() => void runApp('new')}>New</button>
        <button type="button" onClick={() => void runApp('open')}>Open</button>
        <button type="button" onClick={() => void runApp('save')}>Save</button>
        <span className="gap" />
        <button type="button" disabled={s.history.past.length === 0} onClick={() => void runApp('undo')}>Undo</button>
        <button type="button" disabled={s.history.future.length === 0} onClick={() => void runApp('redo')}>Redo</button>
        <span className="gap" />
        <button type="button" onClick={() => void runApp('fit')}>Fit</button>
        <span className="spring" />
        <Choice label="View" value={s.view} options={[['plan', 'Plan'], ['both', 'Both'], ['3d', '3D']]} onChange={show} />
        <span className="spring" />
        <Choice label="Units" value={design.unit} options={[['in', 'Inches'], ['mm', 'mm']]} onChange={(unit) => run({ type: 'setUnit', unit })} />
      </div>

      <aside className="catalog" aria-label="Catalog">
        <h2>Add a top</h2>
        {STARTS.map((shape) => (
          <button key={shape} className="shape" type="button" onClick={() => runOrTell({ type: 'add', shape })}>
            <ShapeIcon shape={shape} />
            {SHAPES[shape].name}
          </button>
        ))}
        <CutoutCatalog design={design} top={top} side={s.side} />
        <h2>Sides</h2>
        <ul className="legend">
          <li><i className="key finished" />Finished</li>
          <li><i className="key built" />Built-up edge</li>
          <li><i className="key wall" />Against wall</li>
          <li><i className="key appliance" />Appliance</li>
        </ul>
      </aside>

      <main>
        <div className="views">
          {s.view !== '3d' && <PlanView design={design} topId={s.topId} side={s.side} item={s.item} fit={s.fit} />}
          {s.view !== 'plan' && <View3D design={design} topId={s.topId} side={s.side} item={s.item} fit={s.fit} />}
        </div>
        {design.tops.length === 0 && !s.recovery && (
          <div className="empty"><strong>Add a top to start</strong>Pick a shape on the left, then type its sizes.</div>
        )}
        {s.recovery && (
          <div className="banner" role="alertdialog" aria-label="Recover design">
            <p>The program closed before your last design was saved. Restore it?</p>
            <button type="button" className="primary" onClick={() => answerRecovery(true)}>Restore</button>
            <button type="button" onClick={() => answerRecovery(false)}>Discard it</button>
          </div>
        )}
        {s.message && (
          <div className="banner warn" role="alert">
            <p>{s.message}</p>
            <button type="button" onClick={() => tell(null)}>Dismiss</button>
          </div>
        )}
      </main>

      <aside className="properties" aria-label="Properties">
        {top ? <Properties design={design} top={top} side={s.side} item={s.item} /> : (
          <>
            <header className="top-head"><span>Whole design</span></header>
            <Warnings design={design} />
            <section>
              <h2>Finished edge</h2>
              {sum.byEdge.length === 0 && <p className="hint">Nothing yet.</p>}
              <dl>{sum.byEdge.map((g) => <div key={g.label}><dt>{g.label}</dt><dd>{formatFeet(g.length, design.unit)}</dd></div>)}</dl>
            </section>
            <section>
              <h2>Material</h2>
              <dl>
                {[...sum.byMaterial].map(([key, a]) => (
                  <div key={key}><dt>{STONES[key]?.name ?? design.materials.find((m) => m.key === key)?.name}</dt><dd>{formatArea(a, design.unit)}</dd></div>
                ))}
              </dl>
              {design.materials.filter((m) => !sum.byMaterial.has(m.key)).map((m) => (
                <div className="unused" key={m.key}>{m.name}<button type="button" onClick={() => runOrTell({ type: 'removeMaterial', key: m.key })}>Remove photo</button></div>
              ))}
            </section>
            {counts.size > 0 && (
              <section>
                <h2>Cutouts</h2>
                <dl>{[...counts].map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}</dl>
              </section>
            )}
            <p className="hint">Select a top to change its sizes and edges.</p>
          </>
        )}
      </aside>

      <footer aria-label="Totals">
        <span>Tops <b>{formatArea(sum.area, design.unit)}</b></span>
        <span>Finished edge <b>{formatFeet(sum.finished, design.unit)}</b></span>
        {sum.strip > 0 && <span>Laminated strip <b>{formatFeet(sum.strip, design.unit)}</b></span>}
        {sum.apron > 0 && <span>Mitered apron <b>{formatFeet(sum.apron, design.unit)}</b></span>}
        {sum.waterfall > 0 && <span>Waterfall <b>{formatArea(sum.waterfall, design.unit)}</b></span>}
        {sum.splash.length > 0 && <span>Backsplash <b>{formatArea(sum.splash.area, design.unit)}</b></span>}
        {advice > 0 && <button type="button" onClick={() => select(null)}>{advice} to check</button>}
      </footer>
    </div>
  );
}
