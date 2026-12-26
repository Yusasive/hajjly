'use client';

import type { BookingView, CohortDetail } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { communityLabel } from '@/lib/format';
import { useMe } from '@/lib/session';

interface Answers {
  profession: string;
  organisation: string;
  motivation: string;
  linkedInUrl: string;
}

/** T-06: the short application for community cohorts. */
export default function ApplyPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const me = useMe();
  const cohort = useQuery({ queryKey: ['cohort', slug], queryFn: () => api<CohortDetail>(`/cohorts/${slug}`) });
  const [error, setError] = useState<string>();
  const form = useForm<Answers>({ defaultValues: { profession: '', organisation: '', motivation: '', linkedInUrl: '' } });

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=${encodeURIComponent(`/cohorts/${slug}/apply`)}`);
    else if (me.data && !me.data.onboardedAt) router.replace(`/onboarding?next=${encodeURIComponent(`/cohorts/${slug}/apply`)}`);
    else if (me.data?.profession && !form.getValues('profession')) form.setValue('profession', me.data.profession);
  }, [me.data, router, slug, form]);

  const submit = form.handleSubmit(async (v) => {
    setError(undefined);
    try {
      const booking = await api<BookingView>(`/cohorts/${cohort.data!.id}/applications`, { method: 'POST', body: { ...v, organisation: v.organisation || undefined, linkedInUrl: v.linkedInUrl || undefined } });
      router.push(`/bookings/${booking.id}`);
    } catch (err) {
      setError(applyServerErrors(err, form.setError, ['profession', 'organisation', 'motivation', 'linkedInUrl']));
    }
  });

  if (!cohort.data || !me.data) return <div className="hb"><div className="mx-auto max-w-xl px-5 py-12" aria-busy>Loading…</div></div>;

  return (
    <div className="hb">
      <div className="mx-auto max-w-xl px-5 py-12">
        <Card>
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <div>
              <p className="text-sm font-medium uppercase tracking-widest text-gold">{communityLabel(cohort.data.communityTag)} cohort</p>
              <h1 className="mt-1 text-3xl font-semibold">Apply to {cohort.data.title}</h1>
              <p className="mt-2 text-ink/70">A few questions so the group stays relevant. Hajjly reviews every application, usually within two working days. You pay nothing until a seat is held for you.</p>
            </div>
            <Field label="Profession" error={form.formState.errors.profession?.message} {...form.register('profession', { required: 'Tell us what you do.' })} />
            <Field label="Where you work or study (optional)" {...form.register('organisation')} />
            <TextArea label="Why this cohort?" rows={5} error={form.formState.errors.motivation?.message} {...form.register('motivation', { required: 'Tell us a little about why.', minLength: { value: 20, message: 'Tell us a little more (at least 20 characters).' } })} />
            <Field label="LinkedIn profile (optional)" type="url" placeholder="https://www.linkedin.com/in/…" error={form.formState.errors.linkedInUrl?.message} {...form.register('linkedInUrl')} />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" block loading={form.formState.isSubmitting}>Send application</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
