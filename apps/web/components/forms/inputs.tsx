import { cn } from '@hajjly/ui';
import { forwardRef, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const base = 'rounded-xl border border-ink/20 bg-white px-4 text-base text-ink focus:outline-2 focus:outline-offset-1 focus:outline-pine disabled:bg-sand-50 disabled:text-ink/60';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }>(function Select({ label, error, className, children, ...props }, ref) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      <select ref={ref} className={cn(base, 'min-h-12', error && 'border-clay', className)} aria-invalid={error ? true : undefined} {...props}>
        {children}
      </select>
      {error && <span className="text-clay" role="alert">{error}</span>}
    </label>
  );
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string }>(function TextArea({ label, hint, error, className, ...props }, ref) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      <textarea ref={ref} className={cn(base, 'min-h-40 py-3 font-normal', error && 'border-clay', className)} aria-invalid={error ? true : undefined} {...props} />
      {hint && !error && <span className="font-normal text-ink/60">{hint}</span>}
      {error && <span className="text-clay" role="alert">{error}</span>}
    </label>
  );
});

export function Fieldset({ legend, children, action }: { legend: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-2xl border border-ink/10 p-5">
      <div className="flex items-center justify-between">
        <legend className="font-semibold">{legend}</legend>
        {action}
      </div>
      {children}
    </fieldset>
  );
}
