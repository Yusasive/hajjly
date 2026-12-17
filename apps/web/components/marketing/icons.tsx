export type IconName =
  | 'calendar'
  | 'users'
  | 'tag'
  | 'search'
  | 'shield'
  | 'receipt'
  | 'lock'
  | 'headphones'
  | 'ticket'
  | 'file'
  | 'plane'
  | 'info'
  | 'pin'
  | 'clock';

export function LandingIcon({ name }: { name: IconName }) {
  return (
    <span className="lp-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        {name === 'calendar' && (
          <>
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2" />
          </>
        )}
        {name === 'users' && (
          <>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87" />
            <circle cx="9" cy="7" r="4" />
            <path d="M16 3.2a4 4 0 0 1 0 7.6" />
          </>
        )}
        {name === 'tag' && (
          <>
            <path d="M20.5 13.5 13 21l-10-10V3h8l9.5 9.5a.7.7 0 0 1 0 1Z" />
            <circle cx="7.5" cy="7.5" r="1" />
          </>
        )}
        {name === 'search' && (
          <>
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </>
        )}
        {name === 'shield' && (
          <>
            <path d="m12 22-1.3-.8C6.5 18.6 4 15.3 4 11V5l8-3 8 3v6c0 4.3-2.5 7.6-6.7 10.2Z" />
            <path d="m9 12 2 2 4-4" />
          </>
        )}
        {name === 'receipt' && (
          <>
            <path d="M5 3h14v18l-3-2-4 2-4-2-3 2Z" />
            <path d="M9 8h6m-6 4h6m-6 4h3" />
          </>
        )}
        {name === 'lock' && (
          <>
            <rect x="4" y="10" width="16" height="11" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
          </>
        )}
        {name === 'headphones' && (
          <>
            <path d="M3 14v-2a9 9 0 0 1 18 0v2m0 3v1a4 4 0 0 1-4 4h-3" />
            <rect x="3" y="12" width="4" height="7" rx="2" />
            <rect x="17" y="12" width="4" height="7" rx="2" />
          </>
        )}
        {name === 'ticket' && (
          <>
            <path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Z" />
            <path d="M15 6v2m0 3v2m0 3v2" />
          </>
        )}
        {name === 'file' && (
          <>
            <path d="M6 3h8l4 4v14H6Z" />
            <path d="M14 3v5h5M9 13h6m-6 4h6" />
          </>
        )}
        {name === 'plane' && (
          <>
            <path d="m22 2-7 20-4-9-9-4Z" />
            <path d="M22 2 11 13" />
          </>
        )}
        {name === 'info' && (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5m0-9h.01" />
          </>
        )}
        {name === 'pin' && (
          <>
            <path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="2.5" />
          </>
        )}
        {name === 'clock' && (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </>
        )}
      </svg>
    </span>
  );
}
