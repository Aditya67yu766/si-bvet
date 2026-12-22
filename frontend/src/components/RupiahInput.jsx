import { useLayoutEffect, useRef } from "react";
import { formatRupiahInput } from "../utils/rupiahInput";

export default function RupiahInput({ value, onChange, ...props }) {
  const ref = useRef(null);
  const caretDigitsRef = useRef(null);

  const restoreCaret = () => {
    const input = ref.current;
    const targetDigits = caretDigitsRef.current;
    if (!input || targetDigits == null) return;
    const formatted = input.value;
    let pos = 0;
    let seen = 0;
    while (pos < formatted.length && seen < targetDigits) {
      if (/\d/.test(formatted[pos])) seen += 1;
      pos += 1;
    }
    input.setSelectionRange(pos, pos);
    caretDigitsRef.current = null;
  };

  useLayoutEffect(() => {
    restoreCaret();
  }, [value]);

  const handleChange = (event) => {
    const input = event.target;
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, "").length;
    const formatted = formatRupiahInput(raw);
    caretDigitsRef.current = digitsBeforeCaret;
    // Keep the caret position stable; if the formatted value is unchanged,
    // sync the DOM value manually because React will not re-render.
    if (formatted === value) {
      input.value = formatted;
      restoreCaret();
      return;
    }
    onChange(formatted);
  };

  return (
    <input
      {...props}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={formatRupiahInput(value)}
      onChange={handleChange}
    />
  );
}
