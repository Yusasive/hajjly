import type { Metadata } from 'next';
import { SignInFlow } from './sign-in-flow';

export const metadata: Metadata = { title: 'Sign in' };

export default function AuthPage() {
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <SignInFlow />
    </div>
  );
}
