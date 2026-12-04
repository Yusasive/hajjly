'use client';

import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console/shell';

export default function OperatorLayout({ children }: { children: ReactNode }) {
  return (
    <ConsoleShell
      roles={['OPERATOR']}
      title="Operator"
      nav={[
        { href: '/operator/overview', label: 'Overview' },
        { href: '/operator/packages', label: 'Packages' },
        { href: '/operator/cohorts/new', label: 'Propose a departure' },
      ]}
    >
      {() => children}
    </ConsoleShell>
  );
}
