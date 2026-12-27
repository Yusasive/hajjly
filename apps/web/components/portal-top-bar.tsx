'use client';

import type { MeResponse, NoticeList } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { Avatar } from '@/components/traveller/avatar';
import { Loading, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { forgetTrip } from '@/lib/offline';
import { meQueryKey } from '@/lib/session';

function dayBucket(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.floor(
    (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) /
      86_400_000,
  );
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatDate(iso);
}

export function NotificationsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<NoticeList>('/notifications'),
    enabled: open,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notices'] }),
  });

  const markAll = useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notices'] }),
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const grouped = useMemo(() => {
    const map = new Map<string, NoticeList['items']>();
    for (const item of query.data?.items ?? []) {
      const key = dayBucket(item.createdAt);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [query.data]);

  if (!open) return null;

  const unread = query.data?.unread ?? 0;

  return (
    <div
      className="tp-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tp-modal" role="dialog" aria-modal="true" aria-labelledby="notif-modal-title">
        <div className="tp-modal-head">
          <div>
            <h2 id="notif-modal-title">Notifications</h2>
            <p className="tp-soft text-[15px]">{unread === 0 ? 'All caught up' : `${unread} new`}</p>
          </div>
          <div className="tp-row">
            {unread > 0 && (
              <button
                type="button"
                className="tp-b tp-pale"
                style={{ minHeight: 42, padding: '0 16px', fontSize: 15 }}
                disabled={markAll.isPending}
                onClick={() => markAll.mutate()}
              >
                {markAll.isPending ? 'Marking…' : 'Mark all as read'}
              </button>
            )}
            <button type="button" className="tp-bell" aria-label="Close notifications" onClick={onClose}>
              <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="tp-modal-body">
          {query.isLoading ? (
            <Loading />
          ) : grouped.length === 0 ? (
            <p className="tp-soft py-6 text-center">No notifications yet.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {grouped.map(([day, items]) => (
                <div key={day} className="flex flex-col gap-2">
                  <h3 className="text-[15px] font-semibold text-[#355963]">{day}</h3>
                  <div className="tp-list">
                    {items.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className={n.read ? 'tp-item text-left' : 'tp-item tp-hot text-left'}
                        onClick={() => {
                          if (!n.read) markRead.mutate(n.id);
                          if (n.link) {
                            onClose();
                            router.push(n.link);
                          }
                        }}
                      >
                        <div>
                          <strong>{n.subject ?? 'Update from Hajjly'}</strong>
                          {n.body && <p className="tp-soft text-[15px]">{n.body}</p>}
                        </div>
                        {!n.read && <Tag tone="warn">New</Tag>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface PortalTopBarProps {
  user: MeResponse;
  homeHref: string;
  workspaceLabel: string;
  subtitle: string;
  profileHref: string;
  profileLabel?: string;
  notificationsHref?: string;
  unread: number;
  extraActions?: ReactNode;
}

export function PortalTopBar({
  user,
  homeHref,
  workspaceLabel,
  subtitle,
  profileHref,
  profileLabel = 'Profile',
  unread,
  extraActions,
}: PortalTopBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || 'Account';
  const bellLabel = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  const badge = unread > 0 && (
    <span key={unread} className="tp-count ui-pop" aria-hidden="true">
      {unread > 9 ? '9+' : unread}
    </span>
  );

  const signOut = async () => {
    setSigningOut(true);
    try {
      await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
      await forgetTrip().catch(() => undefined);
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      router.replace('/auth');
    } finally {
      setSigningOut(false);
      setMenuOpen(false);
    }
  };

  return (
    <>
      <header className="tp-bar">
        <div className="tp-bar-left">
          <span className="tp-bar-logo">
            <LogoLink width={120} href={homeHref} />
          </span>
          <span className="tp-bar-title">{workspaceLabel}</span>
        </div>

        <div className="tp-bar-right">
          {extraActions}

          <button
            type="button"
            className="tp-bell"
            aria-label={bellLabel}
            aria-haspopup="dialog"
            aria-expanded={notifOpen}
            onClick={() => {
              setMenuOpen(false);
              setNotifOpen(true);
            }}
          >
            <svg
              aria-hidden="true"
              width={22}
              height={22}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />
            </svg>
            {badge}
          </button>

          <div className="tp-profile-wrap" ref={wrapRef}>
            <button
              type="button"
              className="tp-profile-btn"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Account menu for ${name}`}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Avatar user={user} />
              <span className="tp-profile-meta">
                <strong>{name}</strong>
                <small>{subtitle}</small>
              </span>
              <svg
                aria-hidden="true"
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="tp-profile-chev"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>

            {menuOpen && (
              <div role="menu" aria-label="Account" className="tp-profile-menu">
                <div className="tp-profile-menu-head">
                  <strong>{name}</strong>
                  {user.email && <small>{user.email}</small>}
                </div>
                <Link href={profileHref} role="menuitem" className="tp-profile-menu-item" onClick={() => setMenuOpen(false)}>
                  <svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M5 20a7 7 0 0 1 14 0" />
                  </svg>
                  {profileLabel}
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  disabled={signingOut}
                  className="tp-profile-menu-item tp-profile-menu-danger"
                  onClick={() => void signOut()}
                >
                  <svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <path d="m16 17 5-5-5-5M21 12H9" />
                  </svg>
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <NotificationsModal open={notifOpen} onClose={() => setNotifOpen(false)} />
    </>
  );
}
