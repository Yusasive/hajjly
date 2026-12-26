import Link from 'next/link';
import { PublicPage } from '@/components/brand/public-page';

export default function NotFound() {
  return (
    <PublicPage footer={false}>
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
        <span className="rounded-full bg-sand-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink">
          404 · Page not found
        </span>
        <h1 className="mt-4 text-4xl text-ink">We couldn&apos;t find that page.</h1>
        <p className="mt-3 text-sm text-ink/70">
          The link may have moved or expired. Explore our published Umrah cohorts or return to your dashboard.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/cohorts"
            className="inline-flex min-h-11 items-center rounded-lg bg-pine px-5 text-sm font-bold text-white hover:bg-pine-700"
          >
            Explore cohorts
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg border border-ink/20 bg-white px-5 text-sm font-bold text-ink hover:bg-sand-100"
          >
            Back home
          </Link>
        </div>
      </div>
    </PublicPage>
  );
}
