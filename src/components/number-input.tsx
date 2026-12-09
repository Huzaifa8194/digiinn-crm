"use client";

import { useId, useState, type InputHTMLAttributes } from "react";
import { formatAmount, needsReading, parseAmount } from "@/lib/numbers";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange"> & {
  /** Controlled text. Leave out to let the box keep its own text (start it with defaultValue). */
  value?: string;
  defaultValue?: string | number;
  onValueChange?: (text: string) => void;
  /** Shown before the number in the "reads as" line, e.g. "PKR". */
  unit?: string;
  /** Whole numbers only (counts, days of re-checks). */
  integer?: boolean;
};

/**
 * A number box that takes numbers the way people write them: 3,000,000 · 30,00,000 · 3M · 2.5 lakh ·
 * PKR 50,000/- · 1.234,56. Under the box it says how it read the number, and tidies it to 3,000,000
 * when you leave the box. It's a text box on purpose: a type="number" box throws away "3,000,000"
 * and changes its value when the page is scrolled with the mouse over it.
 */
export function NumberInput({ value, defaultValue, onValueChange, unit, integer, className = "input", onBlur, ...rest }: Props) {
  const [own, setOwn] = useState(defaultValue === undefined || defaultValue === null ? "" : String(defaultValue));
  const text = value ?? own;
  const set = (t: string) => {
    if (value === undefined) setOwn(t);
    onValueChange?.(t);
  };
  const hintId = useId();
  const n = text.trim() ? parseAmount(text) : null;
  const bad = text.trim() !== "" && (n === null || (integer && !Number.isInteger(n)));
  // Say how we read it only when that isn't obvious: "3m" or "30,00,000", not "3,000,000".
  const show = bad || (n !== null && needsReading(text) && formatAmount(n) !== text.trim());
  const describedBy = [rest["aria-describedby"], show ? hintId : null].filter(Boolean).join(" ") || undefined;

  return (
    <>
      <input
        {...rest}
        type="text"
        inputMode={rest.inputMode ?? (integer ? "numeric" : "decimal")}
        autoComplete={rest.autoComplete ?? "off"}
        className={className}
        value={text}
        aria-invalid={bad || undefined}
        aria-describedby={describedBy}
        onChange={(e) => set(e.target.value)}
        onBlur={(e) => {
          // Tidy "3000000" or "3m" into "3,000,000" so what's saved is what's shown.
          if (n !== null && !bad && !rest.readOnly) {
            const tidy = formatAmount(n);
            if (tidy !== text) set(tidy);
          }
          onBlur?.(e);
        }}
      />
      {show && (
        <small id={hintId} className={`num-read${bad ? " bad" : ""}`} aria-live="polite">
          {bad
            ? integer
              ? "Use a whole number, like 3 or 1,200."
              : "We can't read this as a number. Try 3000000, 3,000,000 or 3M."
            : `Reads as ${unit ? unit + " " : ""}${formatAmount(n!)}`}
        </small>
      )}
    </>
  );
}
