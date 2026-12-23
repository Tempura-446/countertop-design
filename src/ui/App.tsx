import { useEffect } from 'react';
import { bounds, SHAPES, worldOutline, type Shape } from '../geometry/outline';
import { formatArea, formatFeet } from '../geometry/units';
import { makeTop } from '../model/design';
import { totals } from '../model/totals';
import type { AppCommand } from '../desktop/api';
import { PlanView } from '../plan/PlanView';
import { Properties } from './Properties';
import { answerRecovery, run, runApp, runOrTell, select, selectedTop, tell, useStore } from './store';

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

function ShapeIcon({ shape }: { shape: Shape }) {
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
        <div className="choice" role="group" aria-label="Units">
          <button type="button" aria-pressed={design.unit === 'in'} onClick={() => run({ type: 'setUnit', unit: 'in' })}>Inches</button>
          <button type="button" aria-pressed={design.unit === 'mm'} onClick={() => run({ type: 'setUnit', unit: 'mm' })}>mm</button>
        </div>
      </div>

      <aside className="catalog" aria-label="Catalog">
        <h2>Add a top</h2>
        {(Object.keys(SHAPES) as Shape[]).map((shape) => (
          <button key={shape} type="button" onClick={() => runOrTell({ type: 'add', shape })}>
            <ShapeIcon shape={shape} />
            {SHAPES[shape].name}
          </button>
        ))}
        <h2>Sides</h2>
        <ul className="legend">
          <li><i className="key finished" />Finished</li>
          <li><i className="key built" />Built-up edge</li>
          <li><i className="key wall" />Against wall</li>
          <li><i className="key appliance" />Appliance</li>
        </ul>
      </aside>

      <main>
        <PlanView design={design} topId={s.topId} side={s.side} fit={s.fit} />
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
        {top ? <Properties top={top} side={s.side} unit={design.unit} /> : (
          <>
            <header className="top-head"><span>Whole design</span></header>
            <section>
              <h2>Finished edge</h2>
              {sum.byEdge.length === 0 && <p className="hint">Nothing yet.</p>}
              <dl>{sum.byEdge.map((g) => <div key={g.label}><dt>{g.label}</dt><dd>{formatFeet(g.length, design.unit)}</dd></div>)}</dl>
            </section>
            <p className="hint">Select a top to change its sizes and edges.</p>
          </>
        )}
      </aside>

      <footer aria-label="Totals">
        <span>Tops <b>{formatArea(sum.area, design.unit)}</b></span>
        <span>Finished edge <b>{formatFeet(sum.finished, design.unit)}</b></span>
        {sum.strip > 0 && <span>Laminated strip <b>{formatFeet(sum.strip, design.unit)}</b></span>}
        {sum.apron > 0 && <span>Mitered apron <b>{formatFeet(sum.apron, design.unit)}</b></span>}
      </footer>
    </div>
  );
}
