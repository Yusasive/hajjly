import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

type Variant = 'primary' | 'secondary' | 'ghost';

const variants: Record<Variant, string> = {
  primary: 'bg-(--ui-primary,#0d6b47) text-(--ui-primary-text,#fff) hover:bg-(--ui-primary-hover,#095638) disabled:bg-(--ui-primary-disabled,#0d6b4780)',
  secondary: 'border border-[#dce5df] bg-white text-[#11241c] hover:bg-[#f4f8f5] disabled:text-[#11241c]/40',
  ghost: 'text-(--ui-link,#0d6b47) underline-offset-4 hover:underline disabled:text-[#11241c]/40',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', loading = false, block = false, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base font-medium',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed',
        variant !== 'ghost' && 'ui-btn shadow-sm',
        block && 'w-full',
        variants[variant],
        className,
      )}
      {...props}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
});
