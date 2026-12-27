'use client';

import type { OperatorHomeView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { DepartureStatusChip } from '@/components/operator/ui';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function OperatorDeparturesPage() {
  const home = useQuery({
    queryKey: ['operator', 'home'],
    queryFn: () => api<OperatorHomeView>('/operator/home'),
  });

  if (home.isLoading) return <Loading />;
  if (!home.data) return <p className="tp-soft">Could not load your departures.</p>;

  const { departures, packageCount } = home.data;
  const firstCompleted = departures.find((d) => d.status === 'COMPLETED' || d.status === 'DEPARTED') ?? departures[0];

  return (
    <div className="tp-page">
      <div className="tp-row justify-between items-start">
        <PageHead title="Departures">
          Hajjly opens three batches a year. You offer a trip in one, and we check it before travellers see it.
        </PageHead>
        <Link href="/operator/departures/new" className="tp-b">
          Propose a departure
        </Link>
      </div>

      {departures.length === 0 ? (
        <Panel>
          <p className="tp-soft">You haven’t proposed any departures yet.</p>
          <Link href="/operator/departures/new" className="tp-b">
            Propose a departure
          </Link>
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          {departures.map((d) => (
            <Panel key={d.id}>
              <div className="tp-row justify-between items-start">
                <div>
                  <h2 className="font-serif text-[26px] font-normal">{d.title}</h2>
                  <p className="tp-soft">
                    {formatDate(d.departureDate)} to {formatDate(d.returnDate)}
                    {d.originCity ? `, from ${d.originCity}` : ''}
                  </p>
                </div>
                <DepartureStatusChip status={d.status} />
              </div>

              {d.status === 'DRAFT' ? (
                <p className="tp-soft">
                  Proposed on {formatDate(d.createdAt)}. Travellers can’t see it yet while Hajjly checks it.
                </p>
              ) : d.status === 'CANCELLED' ? (
                <p className="tp-soft">
                  This departure was cancelled. Review the cancellation checklist and settlement details.
                </p>
              ) : (
                <p>
                  {d.seatsTaken} of {d.capacity} seats taken. {d.fullyPaidCount} paid in full, and it needs {d.minimumSize} by the final payment date to go ahead. Final payment date: {formatDate(d.paymentDeadline)}.
                  {d.status === 'FULL' ? ' If someone moves out, their seat goes back on sale.' : ''}
                </p>
              )}

              <div className="tp-row">
                {d.status === 'CANCELLED' ? (
                  <Link href={`/operator/departures/${d.id}/cancelled`} className="tp-b tp-dark">
                    See cancellation steps
                  </Link>
                ) : d.status === 'DRAFT' ? (
                  <Link href={`/operator/departures/${d.id}`} className="tp-b tp-pale">
                    View proposal
                  </Link>
                ) : (
                  <>
                    <Link href={`/operator/departures/${d.id}`} className="tp-b tp-dark">
                      Open
                    </Link>
                    <Link href={`/operator/departures/${d.id}/travellers`} className="tp-link">
                      See travellers
                    </Link>
                    <Link href={`/operator/departures/${d.id}/readiness`} className="tp-link">
                      Readiness
                    </Link>
                  </>
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}

      <div className="tp-two">
        <Panel title="Packages">
          <p className="tp-soft">
            Hotels, price, what’s included and refund terms, saved so you can reuse them. You have {packageCount} {packageCount === 1 ? 'package' : 'packages'}.
          </p>
          <div className="tp-row">
            <Link href="/operator/packages" className="tp-link">
              Edit a package
            </Link>
            <Link href="/operator/packages/new" className="tp-link">
              New package
            </Link>
          </div>
        </Panel>

        <Panel title="What travellers said">
          <p className="tp-soft">
            After each trip, people score the guides, hotels and travel. See anonymous scores and comments for your trips.
          </p>
          {firstCompleted ? (
            <Link href={`/operator/departures/${firstCompleted.id}/reviews`} className="tp-link">
              See traveller feedback
            </Link>
          ) : (
            <p className="tp-soft">Scores arrive after your first trip returns.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
