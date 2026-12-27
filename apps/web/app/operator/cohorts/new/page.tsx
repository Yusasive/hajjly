import { redirect } from 'next/navigation';

export default function LegacyNewCohortRedirect() {
  redirect('/operator/departures/new');
}
