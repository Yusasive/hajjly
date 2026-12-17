import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-[#e4ebe6] bg-white p-5 shadow-[0_1px_2px_rgba(17,36,28,0.03)] sm:p-6', className)} {...props} />;
}
