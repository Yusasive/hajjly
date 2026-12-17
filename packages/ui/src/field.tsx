import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from './cn';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string;
}

/** Label, input, hint and error, wired for screen readers. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, className, id, ...props }, ref) {
  const generated = useId();
  const inputId = id ?? generated;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        className={cn(
          'min-h-11 rounded-xl border bg-white px-3.5 text-sm text-[#11241c] placeholder:text-[#5c7267]/60 transition-colors',
          'focus:border-[#0d6b47] focus:outline-2 focus:outline-offset-1 focus:outline-[#0d6b47]/30',
          error ? 'border-[#b91c1c]' : 'border-[#d8e3dc]',
          className,
        )}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="text-sm text-ink/60">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm text-clay" role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
