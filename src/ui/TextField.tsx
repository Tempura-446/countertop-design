import { useEffect, useState } from 'react';

interface Props {
  label: string;
  value: string;
  max: number;
  /** Empty text puts the old value back. */
  needed?: boolean;
  /** Without a visible label. */
  bare?: boolean;
  onCommit: (value: string) => void;
}

export function TextField({ label, value, max, needed, bare, onCommit }: Props) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const text = draft.trim();
    if (text !== value && (text || !needed)) onCommit(text);
    setDraft(value);
  };
  const input = (
    <input
      className={bare ? 'name' : undefined} aria-label={label} value={draft} maxLength={max} data-typing={draft !== value}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
  return bare ? input : <label className="row text"><span>{label}</span>{input}</label>;
}
