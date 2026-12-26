'use client';

/** Six-digit code entry, shared by the email-code and authenticator steps. */
export function CodeInput({
  value,
  onChange,
  onComplete,
  errorId,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  /** Id of the visible error, when there is one. */
  errorId?: string;
}) {
  return (
    <div className="hb-code">
      <input
        aria-label="Six-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        value={value}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, 6);
          if (next === value) return;
          onChange(next);
          if (next.length === 6) onComplete(next);
        }}
      />
      <div className="hb-code-boxes" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} data-active={i === Math.min(value.length, 5)}>
            {value[i] && <b>{value[i]}</b>}
          </span>
        ))}
      </div>
    </div>
  );
}
