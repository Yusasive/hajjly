'use client';

import type { TripFeedbackView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import { PageHeader, Table } from '@/components/console/shell';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** What travellers said once they were home. */
export default function TripFeedback() {
  const list = useQuery({ queryKey: ['staff', 'feedback'], queryFn: () => api<TripFeedbackView[]>('/staff/feedback') });
  if (list.error) return <Notice tone="error">Could not load the feedback.</Notice>;
  return (
    <>
      <PageHeader title="Trip feedback" subtitle="Scores are out of 5. Only quote words marked as fine to share, with a first name." />
      <Table head={['Traveller', 'Cohort', 'Guide', 'Hotels', 'Transport', 'Hajjly', 'What they said', 'Fine to share?', 'Wants a reply', 'Sent']} empty={list.data?.length === 0}>
        {list.data?.map((f) => (
          <tr key={f.id}>
            <td className="px-4 py-3">{f.traveller}</td>
            <td className="px-4 py-3">{f.cohortTitle}</td>
            {[f.guide, f.hotels, f.transport, f.hajjly].map((v, i) => <td key={i} className="px-4 py-3">{v}</td>)}
            <td className="min-w-60 px-4 py-3">{f.comment}</td>
            <td className="px-4 py-3">{f.mayShare ? 'Yes' : 'No'}</td>
            <td className="px-4 py-3">{f.contactMe ? (f.email ? <a href={`mailto:${f.email}`} className="text-pine underline">{f.email}</a> : 'Yes') : 'No'}</td>
            <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(f.createdAt)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
