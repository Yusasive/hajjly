'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '3rem 1.5rem', maxWidth: '36rem', margin: '0 auto', color: '#1b262c' }}>
        <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem' }}>Something went wrong</h1>
        <p style={{ color: '#52616b', marginBottom: '1.5rem', lineHeight: 1.5 }}>
          An unexpected error interrupted this page. Your bookings and payments are safe — try reloading.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          style={{ background: '#1b262c', color: '#fff', border: 'none', borderRadius: '0.5rem', padding: '0.65rem 1.25rem', cursor: 'pointer', fontWeight: 600 }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
