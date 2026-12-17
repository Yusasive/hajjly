import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BrandWordmark } from '@/components/site-header';
import { SignInFlow } from './sign-in-flow';

export const metadata: Metadata = { title: 'Sign in' };

export default function AuthPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-12">
      <div className="mb-6 flex justify-center">
        <BrandWordmark href="/" />
      </div>
      <Suspense>
        <SignInFlow />
      </Suspense>
    </div>
  );
}
