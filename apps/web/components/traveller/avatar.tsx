import type { MeResponse } from '@hajjly/shared';

/** The profile photo, or initials. Decorative: the name or a label is always next to it. */
export function Avatar({ user, size = 48 }: { user: MeResponse; size?: number }) {
  const initials = [user.firstName, user.lastName].map((n) => n?.trim()[0]?.toUpperCase() ?? '').join('') || user.email?.[0]?.toUpperCase() || '?';
  return (
    <span className="tp-avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size / 2.6 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}
    </span>
  );
}
