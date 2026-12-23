export function Choice<T extends string | number>(p: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="group" aria-label={p.label}>
      {p.options.map(([value, text]) => (
        <button key={value} type="button" aria-pressed={value === p.value} onClick={() => p.onChange(value)}>{text}</button>
      ))}
    </div>
  );
}
