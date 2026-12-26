'use client';

import { COMMUNITY_TAGS, type CommunityTag, type DataExportResponse, type MeResponse, type PassportView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Avatar } from '@/components/traveller/avatar';
import { errorText, Facts, fieldErrors, Loading, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { COMMUNITY_LABELS, longDate } from '@/lib/format';
import { meQueryKey, useMe } from '@/lib/session';
import { messageLink } from '@/lib/traveller';

const CONSENTS: Record<string, string> = {
  PRIVACY_NOTICE: 'Using your details to run your booking',
  DOCUMENT_STORAGE: 'Storing your documents, until 90 days after your trip',
  MARKETING: 'News about new cohorts',
};

export default function AccountPage() {
  const me = useMe();
  if (!me.data) return <Loading />;
  return (
    <>
      <PhotoCard user={me.data} />
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <div>
          <DetailsForm user={me.data} />
          <ContactForm user={me.data} />
        </div>
        <div>
          <Panel title="How we reach you">
            <Facts rows={[['Email', me.data.email ?? 'Not added'], ['WhatsApp', me.data.whatsapp ?? me.data.phone ?? 'Not added']]} />
            <Link href="/notifications" className="tp-link">Choose what we send you</Link>
          </Panel>
          <Passport />
          <YourData user={me.data} />
        </div>
      </div>
    </>
  );
}

function PhotoCard({ user }: { user: MeResponse }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (photo: () => Promise<string | null>) => {
    setBusy(true);
    setError(undefined);
    try {
      queryClient.setQueryData(meQueryKey, await api<MeResponse>('/me/avatar', { method: 'PATCH', body: { avatarUrl: await photo() } }));
    } catch (err) {
      setError(errorText(err, 'We couldn’t save that photo. Try another one.'));
    } finally {
      setBusy(false);
    }
  };
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('Choose a JPEG, PNG or WebP image.');
    if (file.size > 10 * 1024 * 1024) return setError('Choose an image under 10 MB.');
    void save(() => resizeAvatarToDataUrl(file));
  };

  return (
    <section className="tp-card">
      <div className="flex flex-wrap items-center gap-7">
        <Avatar user={user} size={144} />
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
          <h2>{[user.firstName, user.lastName].filter(Boolean).join(' ') || 'Add your name'}</h2>
          <p className="tp-soft">This photo is separate from the passport photograph we use for your visa, and you don’t have to add one.</p>
          <div className="tp-row">
            <label className="tp-b tp-pale tp-file">
              {busy ? 'Saving…' : user.avatarUrl ? 'Change photo' : 'Add a photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={user.avatarUrl ? 'Change photo' : 'Add a photo'} disabled={busy} onChange={pick} />
            </label>
            {user.avatarUrl && !busy && <button type="button" className="tp-link" onClick={() => void save(async () => null)}>Remove</button>}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      </div>
    </section>
  );
}

function DetailsForm({ user }: { user: MeResponse }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ firstName: user.firstName ?? '', lastName: user.lastName ?? '', profession: user.profession ?? '', city: user.city ?? '', interests: (user.interests ?? []).join(', ') });
  const [tags, setTags] = useState<CommunityTag[]>(() => COMMUNITY_TAGS.filter((t) => user.communityTags?.includes(t)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setResult(undefined);
    try {
      const body = { ...form, communityTags: tags, interests: form.interests.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10) };
      queryClient.setQueryData(meQueryKey, await api<MeResponse>('/me', { method: 'PATCH', body }));
      setResult({ tone: 'success', text: 'Saved.' });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setResult({ tone: 'error', text: errorText(err, 'We couldn’t save your changes.') });
    } finally {
      setBusy(false);
    }
  };
  const field = (name: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {}) => (
    <Field label={label} value={form[name]} error={errors[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} {...props} />
  );

  return (
    <Panel title="About you">
      <form onSubmit={save} className="grid gap-5 sm:grid-cols-2">
        {field('firstName', 'First name', { required: true, autoComplete: 'given-name' })}
        {field('lastName', 'Last name', { required: true, autoComplete: 'family-name' })}
        {field('profession', 'What you do')}
        {field('city', 'City', { autoComplete: 'address-level2' })}
        <div className="sm:col-span-2">{field('interests', 'Interests', { hint: 'Separate them with commas.' })}</div>
        <div className="flex flex-col gap-3 sm:col-span-2" role="group" aria-labelledby="groups-label">
          <span id="groups-label" className="font-semibold">Who you’d like to travel with (up to 5)</span>
          <div className="tp-pills">
            {COMMUNITY_TAGS.map((tag) => {
              const on = tags.includes(tag);
              return <button key={tag} type="button" aria-pressed={on} disabled={!on && tags.length >= 5} onClick={() => setTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])}>{COMMUNITY_LABELS[tag]}</button>;
            })}
          </div>
        </div>
        {result && <div className="sm:col-span-2"><Notice tone={result.tone}>{result.text}</Notice></div>}
        <Button type="submit" loading={busy}>Save changes</Button>
      </form>
    </Panel>
  );
}

/** Private, so it is kept apart from the parts of a profile other people see. */
function ContactForm({ user }: { user: MeResponse }) {
  const queryClient = useQueryClient();
  const k = user.nextOfKin;
  const [form, setForm] = useState({ whatsapp: user.whatsapp ?? '', fullName: k?.fullName ?? '', relationship: k?.relationship ?? '', phone: k?.phone ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setResult(undefined);
    const { whatsapp, ...kin } = form;
    const any = Object.values(kin).some((v) => v.trim());
    try {
      queryClient.setQueryData(meQueryKey, await api<MeResponse>('/me/details', { method: 'PATCH', body: { whatsapp, nextOfKin: any ? { ...(k ?? {}), ...kin } : null } }));
      setResult({ tone: 'success', text: 'Saved.' });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(Object.fromEntries(Object.entries(fields).map(([name, v]) => [name.replace('nextOfKin.', ''), v])));
      else setResult({ tone: 'error', text: errorText(err, 'We couldn’t save your changes.') });
    } finally {
      setBusy(false);
    }
  };
  const field = (name: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {}) => <Field label={label} value={form[name]} error={errors[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} {...props} />;
  return (
    <Panel title="Next of kin">
      <form onSubmit={save} className="grid gap-5 sm:grid-cols-2" noValidate>
        <p className="sm:col-span-2">Who we call if something happens on the trip. Only Hajjly and your operator can see this.</p>
        {field('fullName', 'Full name', { autoComplete: 'off' })}
        {field('relationship', 'Relationship')}
        {field('phone', 'Phone number', { type: 'tel', placeholder: '+234 803 000 0000' })}
        <div className="sm:col-span-2">{field('whatsapp', 'Your WhatsApp number', { type: 'tel', placeholder: '+234 803 000 0000', hint: 'We use your number for the trip and the cohort group, never for signing in.' })}</div>
        {errors.nextOfKin && <p className="tp-error sm:col-span-2">{errors.nextOfKin}</p>}
        {result && <div className="sm:col-span-2"><Notice tone={result.tone}>{result.text}</Notice></div>}
        <Button type="submit" loading={busy}>Save changes</Button>
      </form>
    </Panel>
  );
}

function Passport() {
  const passport = useQuery({ queryKey: ['me', 'passport'], queryFn: () => api<{ passport: PassportView | null }>('/me/passport') }).data?.passport;
  if (passport === undefined) return null;
  return (
    <Panel title="From your passport">
      {passport ? (
        <>
          <Facts rows={[['Full name', passport.fullName], ['Date of birth', longDate(passport.dateOfBirth)], ['Nationality', passport.nationality], ['Passport number', `•••••• ${passport.numberEnding}`], ['Expires', longDate(passport.expiresOn)]]} />
          <p>These come from the passport we approved, so you can’t type over them. If something changed, message us.</p>
          <Link href={messageLink('documents')} className="tp-link">Message us</Link>
        </>
      ) : (
        <>
          <p>These fill in by themselves once we’ve approved your passport.</p>
          <Link href="/bookings" className="tp-link">Go to my trip</Link>
        </>
      )}
    </Panel>
  );
}

function YourData({ user }: { user: MeResponse }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const data = await api<DataExportResponse>('/me/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `hajjly-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setError(errorText(err, 'We couldn’t prepare your data.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Your data">
      {user.consents.length > 0 ? (
        <>
          <p>What you’ve agreed to:</p>
          <ul className="tp-list">
            {user.consents.map((c) => <li key={c.type} className="tp-item"><span>{CONSENTS[c.type] ?? c.type}</span><Tag tone={c.granted ? 'good' : undefined}>{c.granted ? 'Yes' : 'No'}</Tag></li>)}
          </ul>
        </>
      ) : (
        !user.onboardedAt && <p>Finish <Link href="/onboarding" className="font-semibold underline">setting up your account</Link> before you book.</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button loading={busy} className="tp-pale" onClick={download}>Download my data</Button>
      <p>Want to close your account? <Link href={messageLink('data')} className="font-semibold underline">Message us</Link>.</p>
    </Panel>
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
