import type { Design } from '../model/design';
import { warnings } from '../model/warnings';
import { select } from './store';

/** Advice about one top, or about all of them. */
export function Warnings({ design, topId }: { design: Design; topId?: number }) {
  const found = warnings(design).filter((w) => topId === undefined || w.topId === topId);
  if (found.length === 0) return null;
  return (
    <section className="check-list" aria-label="Worth checking">
      <h2>Worth checking</h2>
      <ul>
        {found.map((w) => <li key={w.text + w.item}><button type="button" onClick={() => select(w.topId, null, w.item)}>{w.text}</button></li>)}
      </ul>
    </section>
  );
}
