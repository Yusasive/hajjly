import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/brand/public-page';
import { Suspense } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { SignInFlow } from './sign-in-flow';

export const metadata: Metadata = { title: 'Sign in' };

export default function AuthPage() {
  return (
    <PublicPage footer={false}>
      <div className="hb-auth">
        <div className="hb-auth-form">
          <LogoLink />
          <div className="hb-stack gap-6">
            <Suspense>
              <SignInFlow />
            </Suspense>
            <Link href="/help" className="hb-link self-start">
              Trouble signing in?
            </Link>
          </div>
        </div>
        <div className="hb-harbour hb-auth-art" aria-hidden="true">
          <img src="/brand/doorway.svg" alt="" width={760} height={720} className="hb-desktop h-auto w-full" />
          <div className="hb-arms" />
          <div className="hb-desktop h-8 bg-[#0b3c49]" />
        </div>
      </div>
    </PublicPage>
  );
}
