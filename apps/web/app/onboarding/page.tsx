import type { Metadata } from 'next';
import { OnboardingForm } from './onboarding-form';

export const metadata: Metadata = { title: 'Your profile' };

export default function OnboardingPage() {
  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <OnboardingForm />
    </div>
  );
}
