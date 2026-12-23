import { useEffect, useRef, useState } from 'react';
import { formatLength, parseLength, type Unit } from '../geometry/units';

interface FieldProps {
  label: string;
  shown: string;
  read: (text: string) => number | null;
  /** What to try when the text cannot be read. */
  hint: string;
  /** Returns what is wrong with the value, or null. */
  onCommit: (value: number) => string | null;
  /** For the box that opens on the plan. */
  floating?: boolean;
  onDone?: () => void;
}

interface Props extends Pick<FieldProps, 'label' | 'onCommit' | 'floating' | 'onDone'> {
  value: number;
  unit: Unit;
}

export const LengthField = ({ value, unit, ...rest }: Props) => (
  <Field {...rest} shown={formatLength(value, unit)} read={(text) => parseLength(text, unit)} hint="is not a size. Try 25 1/2 or 650mm." />
);

function readAngle(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(?:°|deg|degrees)?$/i.exec(text.trim());
  return m && Number(m[1]);
}

export const AngleField = ({ value, ...rest }: { label: string; value: number; onCommit: FieldProps['onCommit'] }) => (
  <Field {...rest} shown={`${value}°`} read={readAngle} hint="is not an angle. Try 92.5." />
);

/**
 * Text is only read back when it was changed, so leaving a field never rounds
 * the stored value to what is shown.
 */
function Field({ label, shown, read, hint, onCommit, floating, onDone }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (floating) input.current?.select();
  }, [floating]);
  useEffect(() => setError(null), [shown]);

  const commit = (): boolean => {
    if (draft === null || draft.trim() === shown) {
      setDraft(null);
      return true;
    }
    const n = read(draft);
    const problem = n === null ? `“${draft.trim()}” ${hint}` : onCommit(n);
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
