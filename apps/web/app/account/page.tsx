'use client';

import { COMMUNITY_TAGS, type BookingView, type CommunityTag, type MeResponse } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AccountSecurity } from '@/components/account-security';
import { NotificationSettings } from '@/components/notification-settings';
import { api, ApiClientError } from '@/lib/api';
import { COMMUNITY_LABELS, formatDate } from '@/lib/format';
import { homeFor } from '@/lib/routing';
import { meQueryKey, useMe } from '@/lib/session';

const CONSENT_LABELS: Record<string, { title: string; desc: string }> = {
  PRIVACY_NOTICE: { title: 'NDPA Privacy Notice', desc: 'Allows Hajjly to process your booking and travel details.' },
  DOCUMENT_STORAGE: { title: 'Encrypted Document Storage', desc: 'Allows encrypted storage of passport & visa files, auto-deleted 90 days after return.' },
  MARKETING: { title: 'Cohort Announcements', desc: 'Optional updates when new seasonal Umrah & Hajj cohorts open.' },
};

/** Signed-in traveller's Profile: identity, preferences, inline editing, consents, notifications & security. */
export default function AccountPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();

  const bookings = useQuery({
    queryKey: ['bookings'],
    queryFn: () => api<BookingView[]>('/bookings'),
    enabled: me.data?.role === 'TRAVELLER',
  });

  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [profession, setProfession] = useState('');
  const [city, setCity] = useState('');
  const [communityTags, setCommunityTags] = useState<CommunityTag[]>([]);
  const [interestsInput, setInterestsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [saveSuccess, setSaveSuccess] = useState<string>();
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (me.data === null) router.replace('/auth');
    else if (me.data && me.data.role !== 'TRAVELLER') router.replace(homeFor(me.data));
  }, [me.data, router]);

  useEffect(() => {
    if (!me.data) return;
    setFirstName(me.data.firstName ?? '');
    setLastName(me.data.lastName ?? '');
    setProfession(me.data.profession ?? '');
    setCity(me.data.city ?? '');
    setCommunityTags((me.data.communityTags ?? []).filter((t): t is CommunityTag => (COMMUNITY_TAGS as readonly string[]).includes(t)));
    setInterestsInput((me.data.interests ?? []).join(', '));
  }, [me.data]);

  if (!me.data) return null;

  const user = me.data;
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Traveller';
  const initials =
    fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('') || 'TR';

  const completenessChecks = [
    !!user.emailVerified,
    !!(user.firstName && user.lastName),
    !!user.city,
    !!user.profession,
    (user.communityTags?.length ?? 0) > 0,
    !!user.onboardedAt,
  ];
  const completenessPct = Math.round((completenessChecks.filter(Boolean).length / completenessChecks.length) * 100);

  const activeBookingsCount = (bookings.data ?? []).filter(
    (b) => b.status === 'PAID' || b.status === 'HELD' || b.status === 'PENDING_APPROVAL',
  ).length;
  const totalBookingsCount = bookings.data?.length ?? 0;

  const toggleCommunity = (tag: CommunityTag) => {
    setCommunityTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : prev.length < 5 ? [...prev, tag] : prev,
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(undefined);
    setSaveSuccess(undefined);
    try {
      const interests = interestsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);
      const updated = await api<MeResponse>('/me', {
        method: 'PATCH',
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          profession: profession.trim() || undefined,
          city: city.trim() || undefined,
          communityTags,
          interests,
        },
      });
      queryClient.setQueryData(meQueryKey, updated);
      setEditing(false);
      setSaveSuccess('Your profile has been updated.');
    } catch (err) {
      setSaveError(err instanceof ApiClientError ? err.message : 'Could not save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(undefined);
    setSaveSuccess(undefined);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAvatarError('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setAvatarError('Image must be under 10 MB.');
      return;
    }

    setAvatarBusy(true);
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      const updated = await api<MeResponse>('/me/avatar', {
        method: 'PATCH',
        body: { avatarUrl: dataUrl },
      });
      queryClient.setQueryData(meQueryKey, updated);
      setSaveSuccess('Profile photo updated.');
    } catch (err) {
      setAvatarError(err instanceof ApiClientError ? err.message : 'Could not upload profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setAvatarError(undefined);
    setSaveSuccess(undefined);
    try {
      const updated = await api<MeResponse>('/me/avatar', {
        method: 'PATCH',
        body: { avatarUrl: null },
      });
      queryClient.setQueryData(meQueryKey, updated);
      setSaveSuccess('Profile photo removed.');
    } catch (err) {
      setAvatarError(err instanceof ApiClientError ? err.message : 'Could not remove profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const signOut = async () => {
    await api('/auth/logout', { method: 'POST' });
    queryClient.setQueryData(meQueryKey, null);
    router.replace('/');
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {/* Header & Hero Summary Card */}
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex flex-col items-center gap-1.5">
              <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#0d6b47] text-xl font-bold text-white shadow-xs">
                {user.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.avatarUrl} alt={fullName} className="size-full object-cover" />
                ) : (
                  initials
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={handleAvatarFile}
              />
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[#0d6b47] hover:underline disabled:opacity-50"
                >
                  {avatarBusy ? 'Saving…' : user.avatarUrl ? 'Change' : 'Upload photo'}
                </button>
                {user.avatarUrl && !avatarBusy && (
                  <button type="button" onClick={removeAvatar} className="text-[#52645d] hover:text-[#a32620] hover:underline">
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-serif text-2xl font-semibold text-[#11241c]">{fullName}</h1>
                <span className="rounded-full bg-[#eaf6f0] px-2.5 py-0.5 text-[11px] font-semibold text-[#0d6b47]">
                  Traveller
                </span>
              </div>
              <p className="mt-0.5 text-sm text-[#52645d]">
                {[user.profession, user.city].filter(Boolean).join(' · ') || user.email || 'Add your profession and city'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                    user.emailVerified ? 'bg-[#eaf6f0] text-[#0d6b47]' : 'bg-[#fff6e5] text-[#8a5200]'
                  }`}
                >
                  {user.emailVerified ? '✓ Email verified' : 'Email unverified'}
                </span>
                {user.onboardedAt ? (
                  <span className="rounded-full bg-[#f2f5f3] px-2.5 py-0.5 font-medium text-[#52645d]">
                    Onboarded {formatDate(user.onboardedAt)}
                  </span>
                ) : (
                  <Link
                    href="/onboarding"
                    className="rounded-full bg-[#fff6e5] px-2.5 py-0.5 font-semibold text-[#8a5200] hover:underline"
                  >
                    Complete onboarding →
                  </Link>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              className="min-h-10 px-4 text-sm"
              onClick={() => {
                setEditing((v) => !v);
                setSaveError(undefined);
                setSaveSuccess(undefined);
              }}
            >
              {editing ? 'Cancel edit' : 'Edit profile'}
            </Button>
            <Button variant="ghost" className="min-h-10 px-3 text-sm" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>

        {/* Profile Stats Strip */}
        <div className="grid gap-3 border-t border-[#eef2ef] pt-4 sm:grid-cols-3">
          <div className="rounded-xl bg-[#f7faf8] px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Profile completeness</p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-[#11241c]">{completenessPct}%</span>
              <span className="text-xs text-[#52645d]">{completenessChecks.filter(Boolean).length}/6 fields</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e3ebe6]">
              <div className="h-full rounded-full bg-[#0d6b47]" style={{ width: `${completenessPct}%` }} />
            </div>
          </div>

          <div className="rounded-xl bg-[#f7faf8] px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Active bookings</p>
            <p className="mt-1 text-lg font-bold text-[#11241c]">{activeBookingsCount}</p>
            <p className="text-xs text-[#52645d]">{totalBookingsCount} total journey {totalBookingsCount === 1 ? 'record' : 'records'}</p>
          </div>

          <div className="rounded-xl bg-[#f7faf8] px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Communities</p>
            <p className="mt-1 text-lg font-bold text-[#11241c]">{user.communityTags?.length ?? 0}</p>
            <p className="text-xs text-[#52645d]">Used to highlight matching cohorts</p>
          </div>
        </div>
      </Card>

      {avatarError && <Notice tone="error">{avatarError}</Notice>}
      {saveSuccess && <Notice tone="success">{saveSuccess}</Notice>}

      {/* Personal & Community Details (View or Inline Edit) */}
      <Card className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-sans text-lg font-semibold text-[#11241c]">Personal &amp; travel details</h2>
            <p className="text-xs text-[#52645d]">Used for booking forms, cohort matching, and operator coordination.</p>
          </div>
          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-xs font-semibold text-[#0d6b47] hover:underline"
            >
              Edit details
            </button>
          )}
        </div>

        {editing ? (
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <Field label="Last name" required value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Profession"
                placeholder="e.g. Software Engineer, Doctor, Entrepreneur"
                value={profession}
                onChange={(e) => setProfession(e.target.value)}
              />
              <Field
                label="City"
                placeholder="e.g. Lagos, Abuja, Kano, Port Harcourt"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>

            <div>
              <p className="text-sm font-medium text-[#11241c]">Preferred communities (up to 5)</p>
              <p className="mt-0.5 text-xs text-[#52645d]">Select the peer groups you would enjoy travelling with.</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {COMMUNITY_TAGS.map((tag) => {
                  const selected = communityTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleCommunity(tag)}
                      aria-pressed={selected}
                      className={`min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'bg-[#0d6b47] text-white'
                          : 'border border-[#dce5df] bg-white text-[#2f443a] hover:bg-[#f4f8f5]'
                      }`}
                    >
                      {selected ? '✓ ' : ''}
                      {COMMUNITY_LABELS[tag]}
                    </button>
                  );
                })}
              </div>
            </div>

            <Field
              label="Pilgrimage interests"
              hint="Comma-separated (e.g. Guided lectures, Madinah first, Direct flights)"
              value={interestsInput}
              onChange={(e) => setInterestsInput(e.target.value)}
            />

            {saveError && <Notice tone="error">{saveError}</Notice>}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button type="submit" loading={saving} className="min-h-10 px-5 text-sm">
                Save changes
              </Button>
              <Button type="button" variant="secondary" className="min-h-10 px-4 text-sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Full name</dt>
              <dd className="mt-1 font-medium text-[#11241c]">{fullName}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Email address</dt>
              <dd className="mt-1 font-medium text-[#11241c]">{user.email ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Phone number</dt>
              <dd className="mt-1 font-medium text-[#11241c]">
                {user.phone ?? 'Not added yet'}
                {user.phone && user.phoneVerified && (
                  <span className="ml-2 text-xs font-semibold text-[#0d6b47]">Verified</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Profession</dt>
              <dd className="mt-1 font-medium text-[#11241c]">{user.profession || 'Not set'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">City</dt>
              <dd className="mt-1 font-medium text-[#11241c]">{user.city || 'Not set'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Account ID</dt>
              <dd className="mt-1 font-mono text-xs text-[#52645d]">{user.id}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Preferred communities</dt>
              <dd className="mt-2 flex flex-wrap gap-1.5">
                {user.communityTags?.length ? (
                  user.communityTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-[#eaf6f0] px-3 py-1 text-xs font-semibold text-[#0d6b47]"
                    >
                      {COMMUNITY_LABELS[tag]}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#52645d]">No communities selected yet.</span>
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wider text-[#52645d]">Pilgrimage interests</dt>
              <dd className="mt-2 flex flex-wrap gap-1.5">
                {user.interests?.length ? (
                  user.interests.map((interest) => (
                    <span
                      key={interest}
                      className="rounded-full border border-[#dce5df] bg-[#f7faf8] px-3 py-1 text-xs font-medium text-[#2f443a]"
                    >
                      {interest}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#52645d]">No interests listed yet.</span>
                )}
              </dd>
            </div>
          </dl>
        )}
      </Card>

      {/* Consents & Privacy Summary */}
      <Card className="flex flex-col gap-4">
        <div>
          <h2 className="font-sans text-lg font-semibold text-[#11241c]">Consents &amp; NDPA records</h2>
          <p className="text-xs text-[#52645d]">Your recorded data-processing consents under the Nigeria Data Protection Act.</p>
        </div>
        {user.consents.length === 0 ? (
          <p className="text-xs text-[#52645d]">No consents recorded yet. Complete onboarding before booking a cohort.</p>
        ) : (
          <ul className="divide-y divide-[#eef2ef]">
            {user.consents.map((c) => {
              const meta = CONSENT_LABELS[c.type] ?? { title: c.type, desc: '' };
              return (
                <li key={c.type} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium text-[#11241c]">
                      {meta.title} <span className="text-xs font-normal text-[#52645d]">(v{c.version})</span>
                    </p>
                    {meta.desc && <p className="text-xs text-[#52645d]">{meta.desc}</p>}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      c.granted ? 'bg-[#eaf6f0] text-[#0d6b47]' : 'bg-[#f3f5f4] text-[#52645d]'
                    }`}
                  >
                    {c.granted ? 'Granted' : 'Declined'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Notification Preferences & Account Security */}
      <NotificationSettings />
      <AccountSecurity />
    </div>
  );
}

/** Center-crops and resizes an image file to a 256×256 square data URL (strips EXIF). */
function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable.'));
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const webp = canvas.toDataURL('image/webp', 0.82);
        resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
