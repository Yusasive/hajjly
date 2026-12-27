'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { T } from '@/lib/prefs';
import { PageHead } from '@/components/traveller/ui';

const INTRO: Record<string, string> = {
  '/account': 'What we know about you, and who gets to see it.',
  '/account/security': 'Keep your payments and passport details to yourself.',
  '/account/family': 'Book for a parent, husband or wife, and look after everything from here.',
  '/account/support': 'Tell us what would make the trip easier. All of it is up to you.',
  '/account/display': 'Set this up the way that’s easiest for you. It follows you to any device you sign in on.',
  '/account/security/email': 'It’s how you sign in and how we remind you, so we check it carefully.',
  '/account/agreed': 'Everything you’ve said yes to. You can change your mind about anything marked as your choice.',
  '/account/activity': 'Everything that’s happened on your account, by you or by us.',
};
const TABS = [['/account', 'Details'], ['/account/family', 'Family'], ['/account/support', 'Support'], ['/account/display', 'Display'], ['/account/security', 'Security'], ['/account/agreed', 'Agreed'], ['/account/activity', 'Activity']] as const;

export default function AccountLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isOn = (href: string) => pathname === href || (href !== '/account' && pathname.startsWith(`${href}/`));
  return (
    <div className="tp-page">
      <PageHead title={pathname === '/account/security/email' ? 'Change your email' : 'Your profile'}>{INTRO[pathname]}</PageHead>
      <nav aria-label="Profile sections" className="tp-pills">
        {TABS.map(([href, label]) => <Link key={href} href={href} aria-current={isOn(href) ? 'page' : undefined}><T>{label}</T></Link>)}
      </nav>
      {children}
    </div>
  );
}
