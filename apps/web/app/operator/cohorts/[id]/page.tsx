import { redirect } from 'next/navigation';

export default async function LegacyCohortRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/operator/departures/${id}`);
}
