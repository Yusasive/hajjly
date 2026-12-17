import type { CohortSummary, Page } from '@hajjly/shared';
import './landing.css';
import { HomeLanding } from '@/components/marketing/home-landing';
import { serverGet } from '@/lib/server-api';

export const revalidate = 60;

/** Server-rendered home page backed by live cohorts from the API. */
export default async function HomePage() {
  const featured = await serverGet<Page<CohortSummary>>('/cohorts?limit=12');
  return <HomeLanding liveCohorts={featured?.items ?? []} />;
}
