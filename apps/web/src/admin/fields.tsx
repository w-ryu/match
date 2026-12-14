export function SelectField({
  label,
  value,
  options,
  suffix,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  options: number[];
  suffix: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm text-fg-muted">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-xl border border-line bg-ink-900 px-4 py-3 focus:border-gold-300 focus:outline-none disabled:opacity-50"
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n}
            {suffix}
          </option>
        ))}
      </select>
    </label>
  );
}
