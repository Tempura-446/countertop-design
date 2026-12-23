import { useEffect, useRef, useState } from 'react';
import { formatLength, parseLength, type Unit } from '../geometry/units';

interface Props {
  label: string;
  value: number;
  unit: Unit;
  /** Returns what is wrong with the value, or null. */
  onCommit: (value: number) => string | null;
  /** For the box that opens on the plan. */
  floating?: boolean;
  onDone?: () => void;
}

/**
 * Text is only read back when it was changed, so leaving a field never rounds
 * the stored length to what is shown.
 */
export function LengthField({ label, value, unit, onCommit, floating, onDone }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const shown = formatLength(value, unit);

  useEffect(() => {
    if (floating) input.current?.select();
  }, [floating]);
  useEffect(() => setError(null), [value]);

  const commit = (): boolean => {
    if (draft === null || draft.trim() === shown) {
      setDraft(null);
      return true;
    }
    const n = parseLength(draft, unit);
    const problem = n === null ? `“${draft.trim()}” is not a size. Try 25 1/2 or 650mm.` : onCommit(n);
    setError(problem);
    setDraft(null);
    return problem === null;
  };

  const field = (
    <input
      ref={input}
      aria-label={label}
      aria-invalid={error !== null}
      data-typing={draft !== null}
      value={draft ?? shown}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        setError(null);
      }}
      onBlur={() => {
        commit();
        onDone?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (commit()) onDone?.();
          requestAnimationFrame(() => input.current?.select());
        }
        if (e.key === 'Escape') {
          setDraft(null);
          setError(null);
          onDone?.();
        }
      }}
    />
  );
  return (
    <div className={floating ? 'length floating' : 'length'}>
      {floating ? field : <label><span>{label}</span>{field}</label>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
