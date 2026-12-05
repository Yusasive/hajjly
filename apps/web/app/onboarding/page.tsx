import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OnboardingForm } from './onboarding-form';

export const metadata: Metadata = { title: 'Your profile' };

export default function OnboardingPage() {
  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <Suspense>
        <OnboardingForm />
      </Suspense>
    </div>
  );
}
