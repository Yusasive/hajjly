'use client';

import { COMMUNITY_TAGS, CONSENT_VERSIONS, type CommunityTag, type MeResponse } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { safeNext } from '@/lib/routing';
import { meQueryKey, useMe } from '@/lib/session';
import { toast } from '@/lib/toast';

interface ProfileForm {
  firstName: string;
  lastName: string;
  profession: string;
  city: string;
  communityTags: CommunityTag[];
}

const PROFILE_FIELDS = ['firstName', 'lastName', 'profession', 'city', 'communityTags'] as const;

const COMMUNITY_LABELS: Record<CommunityTag, string> = {
  TECH: 'Tech',
  DOCTORS: 'Doctors',
  STUDENTS: 'Students',
  FINANCE: 'Finance',
  CREATIVES: 'Creatives',
  OPEN: 'Open to anyone',
};

export function OnboardingForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const queryClient = useQueryClient();
  const me = useMe();
  const [privacy, setPrivacy] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [error, setError] = useState<string>();

  const form = useForm<ProfileForm>({
    defaultValues: { firstName: '', lastName: '', profession: '', city: '', communityTags: [] },
  });

  useEffect(() => {
    if (me.data === null) router.replace('/auth');
    if (me.data) {
      form.reset({
        firstName: me.data.firstName ?? '',
        lastName: me.data.lastName ?? '',
        profession: me.data.profession ?? '',
        city: me.data.city ?? '',
        communityTags: me.data.communityTags as CommunityTag[],
      });
    }
  }, [me.data, router, form]);

  const tags = form.watch('communityTags');

  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    if (!privacy) {
      setError('Please accept the privacy notice to continue.');
      return;
    }
    try {
      await api<MeResponse>('/me', {
        method: 'PATCH',
        body: { ...values, profession: values.profession || undefined, city: values.city || undefined },
      });
      await api<MeResponse>('/me/consents', { method: 'POST', body: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } });
      const updated = await api<MeResponse>('/me/consents', { method: 'POST', body: { type: 'ANALYTICS', version: CONSENT_VERSIONS.ANALYTICS, granted: analytics } });
      queryClient.setQueryData(meQueryKey, updated);
      router.replace(next ?? '/account');
    } catch (err) {
      toast.error(applyServerErrors(err, form.setError, PROFILE_FIELDS));
    }
  });

  if (me.isPending) return <Card aria-busy>Loading…</Card>;

  return (
    <Card>
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <div>
          <h1 className="text-3xl font-semibold">Tell us about you</h1>
          <p className="mt-2 text-ink/70">This helps us place you in a cohort with people like you.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" autoComplete="given-name" error={form.formState.errors.firstName?.message} {...form.register('firstName', { required: 'Enter your first name.' })} />
          <Field label="Last name" autoComplete="family-name" error={form.formState.errors.lastName?.message} {...form.register('lastName', { required: 'Enter your last name.' })} />
        </div>
        <Field label="Profession" placeholder="e.g. Product designer" autoComplete="organization-title" {...form.register('profession')} />
        <Field label="City" placeholder="e.g. Lagos" autoComplete="address-level2" {...form.register('city')} />

        <fieldset>
          <legend className="text-sm font-medium">Communities you would like to travel with</legend>
          <p className="mt-1 text-sm text-ink/60">Choose any that fit.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {COMMUNITY_TAGS.map((tag) => {
              const on = tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => form.setValue('communityTags', on ? tags.filter((t) => t !== tag) : [...tags, tag])}
                  className={`min-h-11 rounded-full border px-4 text-sm font-medium ${on ? 'border-pine bg-pine text-sand-50' : 'border-ink/20 bg-white text-ink'}`}
                >
                  {COMMUNITY_LABELS[tag]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-3 rounded-xl bg-sand-100 p-4">
          <label className="flex gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-pine" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
            <span>
              I have read the <a href="/privacy" className="font-medium text-pine underline">privacy notice</a> and agree to Hajjly storing my details to arrange my trip.
              <span className="text-clay"> (required)</span>
            </span>
          </label>
          <label className="flex gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-pine" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} />
            <span>Help improve Hajjly with anonymous usage analytics. (optional)</span>
          </label>
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <Button type="submit" block loading={form.formState.isSubmitting}>
          Save and continue
        </Button>
      </form>
    </Card>
  );
}
