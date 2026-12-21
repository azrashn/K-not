import { useId } from "react";

// Açılır liste yerine hepsi görünen seçenekler. options: [değer, ad, kısa açıklama?]
// multiple: birden fazlası seçilir; value dizi olur, onChange yeni diziyi alır.
export default function Choices({ label, options, value, onChange, disabled, variant = "chips", multiple = false, disabledIds = [] }) {
  const name = useId();
  return (
    <div className="choices">
      <span className="choices-label" aria-hidden>{label}</span>
      <div className="choices-list" data-variant={variant} role={multiple ? "group" : "radiogroup"} aria-label={label}>
        {options.map(([id, text, hint]) => (
          <label className="choice" key={id}>
            <input
              type={multiple ? "checkbox" : "radio"}
              name={name}
              value={id}
              aria-label={text}
              checked={multiple ? value.includes(id) : value === id}
              disabled={disabled || disabledIds.includes(id)}
              onChange={() => onChange(!multiple ? id : value.includes(id) ? value.filter((v) => v !== id) : [...value, id])}
            />
            <strong>{text}</strong>
            {hint && <span>{hint}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
