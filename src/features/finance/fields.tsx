export const fieldClass =
  "mt-1 block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-foreground";
export function Input({
  name,
  label,
  type = "text",
  required = false,
  min,
  max,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  min?: string;
  max?: string;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        className={fieldClass}
        name={name}
        type={type}
        required={required}
        min={min}
        max={max}
        inputMode={name.includes("amount") ? "decimal" : undefined}
      />
    </label>
  );
}
export function hidden(name: string, value: string) {
  return <input type="hidden" name={name} value={value} />;
}
export function Note() {
  return (
    <label className="block text-sm">
      Justificativa (opcional)
      <textarea className={fieldClass} name="note" maxLength={500} />
    </label>
  );
}
