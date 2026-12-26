'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Thread } from '@/components/traveller/thread';
import { PageHead } from '@/components/traveller/ui';

export default function MessageThreadPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="tp-page">
      <PageHead title="Messages">We’ll reply here, and let you know when we do.</PageHead>
      <Thread id={id} />
      <Link href="/support" className="tp-link">All my messages</Link>
    </div>
  );
}
