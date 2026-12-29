"use client";

/** Applies a new order right away. Without scripts, the form's button does it. */
export function SortSelect({ value, options }: { value: string; options: string[][] }) {
  return (
    <select name="sort" aria-label="Order" defaultValue={value} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  );
}
