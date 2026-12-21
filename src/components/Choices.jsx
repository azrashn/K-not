import { useId } from "react";

// Açılır liste yerine hepsi görünen seçenekler. options: [değer, ad, kısa açıklama?]
export default function Choices({ label, options, value, onChange, disabled, variant = "chips" }) {
  const name = useId();
  return (
    <div className="choices">
      <span className="choices-label" aria-hidden>{label}</span>
      <div className="choices-list" data-variant={variant} role="radiogroup" aria-label={label}>
        {options.map(([id, text, hint]) => (
          <label className="choice" key={id}>
            <input type="radio" name={name} value={id} aria-label={text} checked={value === id} disabled={disabled} onChange={() => onChange(id)} />
            <strong>{text}</strong>
            {hint && <span>{hint}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
