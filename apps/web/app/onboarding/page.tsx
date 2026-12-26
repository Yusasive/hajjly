import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PublicPage } from '@/components/brand/public-page';
import { OnboardingForm } from './onboarding-form';

export const metadata: Metadata = { title: 'Your profile' };

export default function OnboardingPage() {
  return (
    <PublicPage footer={false}>
      <div className="mx-auto max-w-xl px-5 py-12">
        <Suspense>
          <OnboardingForm />
        </Suspense>
      </div>
    </PublicPage>
  );
}
