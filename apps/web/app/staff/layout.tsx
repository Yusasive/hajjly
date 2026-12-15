'use client';

import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console/shell';

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <ConsoleShell
      roles={['AGENT', 'ADMIN']}
      title="Hajjly staff"
      nav={[
        { href: '/staff/cohorts', label: 'Cohorts' },
        { href: '/staff/queue', label: 'Queue' },
        { href: '/staff/applications', label: 'Applications' },
        { href: '/staff/operators', label: 'Operators' },
        { href: '/staff/packages', label: 'Packages' },
        { href: '/staff/team', label: 'Team', roles: ['ADMIN'] },
      ]}
    >
      {() => children}
    </ConsoleShell>
  );
}
