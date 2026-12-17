'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LandingIcon } from './icons';

const TRACKER_STAGES = [
  {
    label: 'Submitted',
    next: 'Your application has been received. Your assigned Hajjly agent will review it shortly.',
  },
  {
    label: 'Under review',
    next: 'Your agent is checking your submitted documents. You will be notified if any item needs fixing.',
  },
  {
    label: 'Sent to operator',
    next: 'All required documents are approved and forwarded to your licensed operator for visa submission.',
  },
  {
    label: 'Visa processing',
    next: "Your operator is processing your visa. You'll receive an update as soon as the stage changes.",
  },
  {
    label: 'Visa approved',
    next: 'Your Umrah visa is approved. Pre-departure details and group briefing schedule are on the way.',
  },
  {
    label: 'Ready to travel',
    next: 'Everything is confirmed for departure. Connect with your cohort and travel with peace of mind.',
  },
] as const;

export function TrackerShowcase() {
  const [stageIndex, setStageIndex] = useState(3);
  const activeStage = TRACKER_STAGES[stageIndex] ?? TRACKER_STAGES[3];
  const progressPct = ((stageIndex + 1) / TRACKER_STAGES.length) * 100;

  return (
    <section id="tracker" className="lp-tracker-section lp-section">
      <div className="lp-wrap lp-tracker-layout">
        <div className="lp-tracker-copy">
          <span className="lp-kicker">Know what comes next</span>
          <h2>Peace of mind at every step.</h2>
          <p>
            No more wondering where your application stands. Hajjly brings your booking, documents and visa progress into one clear tracker.
          </p>
          <ul>
            <li>
              <span className="lp-check-circle" aria-hidden="true">
                ✓
              </span>{' '}
              See your application status at a glance
            </li>
            <li>
              <span className="lp-check-circle" aria-hidden="true">
                ✓
              </span>{' '}
              Know which documents still need your attention
            </li>
            <li>
              <span className="lp-check-circle" aria-hidden="true">
                ✓
              </span>{' '}
              Get the next action and updates in one place
            </li>
          </ul>
          <Link className="lp-btn lp-btn-light" href="/bookings">
            Open my bookings
          </Link>
        </div>

        <div className="lp-tracker-demo" aria-label="Interactive application status preview">
          <div className="lp-tracker-head">
            <div>
              <div className="lp-preview-label">INTERACTIVE PREVIEW · CLICK ANY STAGE</div>
              <h3>My Umrah journey</h3>
              <p>Tech &amp; creatives · February 2027</p>
            </div>
            <div className="lp-tracker-logo" aria-hidden="true">
              <span className="hj-brand-mark">
                <span />
              </span>
            </div>
          </div>

          <div className="lp-status-box">
            <LandingIcon name="file" />
            <div>
              <small>Current stage</small>
              <strong>{activeStage.label}</strong>
            </div>
            <span className="lp-status-pill">{stageIndex === TRACKER_STAGES.length - 1 ? 'Complete' : 'In progress'}</span>
          </div>

          <div className="lp-progress-label">
            <span>Application progress</span>
            <strong>
              {stageIndex + 1} of {TRACKER_STAGES.length} stages
            </strong>
          </div>
          <div className="lp-progress-track">
            <span style={{ width: `${progressPct.toFixed(2)}%` }} />
          </div>

          <div className="lp-timeline">
            {TRACKER_STAGES.map((stage, i) => {
              const statusClass = i < stageIndex ? 'lp-completed' : i === stageIndex ? 'lp-current' : '';
              const statusLabel = i < stageIndex ? 'Completed' : i === stageIndex ? 'In progress' : 'Upcoming';
              return (
                <button
                  key={stage.label}
                  type="button"
                  className={statusClass}
                  aria-pressed={i === stageIndex}
                  onClick={() => setStageIndex(i)}
                >
                  <span>{i < stageIndex ? '✓' : i === stageIndex ? <i /> : null}</span>
                  <p>
                    {stage.label} <small>{statusLabel}</small>
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lp-next-action">
            <LandingIcon name="info" />
            <div>
              <strong>What&apos;s next?</strong>
              <p>{activeStage.next}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
