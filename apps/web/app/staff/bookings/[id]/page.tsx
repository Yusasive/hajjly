'use client';

import type { BookingFileView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BookingFile } from '@/components/console/booking-file';
import { BookingRefunds, CancelAndRefund } from '@/components/console/refunds';
import { PageHeader } from '@/components/console/shell';
import { api, ApiClientError } from '@/lib/api';
import { useMe } from '@/lib/session';

/** A-05: review one traveller's documents and move the file on. */
export default function StaffBooking() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const queryClient = useQueryClient();
  const file = useQuery({ queryKey: ['staff', 'file', id], queryFn: () => api<BookingFileView>(`/staff/bookings/${id}/file`) });
  if (file.error) return <Notice tone="error">{file.error instanceof ApiClientError ? file.error.message : 'Could not load this booking.'}</Notice>;
  if (!file.data || !me.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <Link href="/staff/queue" className="text-sm text-pine underline">Back to queue</Link>
      <PageHeader title={file.data.traveller.name} subtitle={`Booking ${file.data.reference}`} />
      <BookingFile
        file={file.data}
        mode="staff"
        me={me.data}
        onChange={(f) => {
          queryClient.setQueryData(['staff', 'file', id], f);
          void queryClient.invalidateQueries({ queryKey: ['staff', 'queue'] });
        }}
      />
      <div className="mt-6 flex flex-col gap-6">
        <BookingRefunds bookingId={id} me={me.data} />
        {file.data.status === 'PAID' && (
          <CancelAndRefund
            bookingId={id}
            onDone={() => {
              void queryClient.invalidateQueries({ queryKey: ['staff', 'file', id] });
              void queryClient.invalidateQueries({ queryKey: ['staff', 'refunds'] });
            }}
          />
        )}
      </div>
    </>
  );
}
