'use client';

import { Suspense } from 'react';
import { OperatorTravellersView } from '@/components/operator/travellers-view';
import { Loading } from '@/components/traveller/ui';

export default function OperatorTravellersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OperatorTravellersView />
    </Suspense>
  );
}
