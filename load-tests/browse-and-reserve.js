import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

// TRD 16 / M7 Load Test:
// - 200 concurrent users browsing cohorts and cohort details
// - 20 reservation attempts per second for 2 minutes (when AUTH_TOKENS + COHORT_ID are provided)
// - Thresholds match TRD 15 SLOs: p95 < 1.5s, 5xx rate < 2%.
//
// Run against staging:
//   k6 run -e API_URL=https://api.staging.hajjly.com/api/v1 load-tests/browse-and-reserve.js
//
// With reservation burst enabled (pass comma-separated traveller JWT access tokens and an OPEN cohort UUID):
//   k6 run -e API_URL=https://api.staging.hajjly.com/api/v1 \
//          -e COHORT_ID=<uuid> \
//          -e AUTH_TOKENS="tok1,tok2,..." \
//          load-tests/browse-and-reserve.js

const API_URL = (__ENV.API_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const COHORT_ID = __ENV.COHORT_ID || '';
const AUTH_TOKENS = (__ENV.AUTH_TOKENS || '').split(',').map((t) => t.trim()).filter(Boolean);
const DURATION = __ENV.DURATION || '2m';

const serverErrors = new Counter('server_5xx_errors');
const reserveAccepted = new Counter('reserve_accepted');
const reserveConflict = new Counter('reserve_conflict_or_full');

const scenarios = {
  browse_cohorts: {
    executor: 'constant-vus',
    vus: Number(__ENV.BROWSE_VUS || 200),
    duration: DURATION,
    exec: 'browseScenario',
  },
};

if (COHORT_ID && AUTH_TOKENS.length > 0) {
  scenarios.reserve_burst = {
    executor: 'constant-arrival-rate',
    rate: Number(__ENV.RESERVE_RPS || 20),
    timeUnit: '1s',
    duration: DURATION,
    preAllocatedVUs: 40,
    maxVUs: 100,
    exec: 'reserveScenario',
  };
}

export const options = {
  scenarios,
  thresholds: {
    http_req_duration: ['p(95)<1500'],
    server_5xx_errors: ['count==0'],
  },
};

export function browseScenario() {
  const listRes = http.get(`${API_URL}/cohorts`);
  if (listRes.status >= 500) serverErrors.add(1);
  check(listRes, { 'GET /cohorts is 200': (r) => r.status === 200 });

  if (listRes.status === 200) {
    const body = listRes.json();
    const items = Array.isArray(body) ? body : body?.items || [];
    if (items.length > 0) {
      const slug = items[Math.floor(Math.random() * items.length)].slug;
      if (slug) {
        const detailRes = http.get(`${API_URL}/cohorts/${slug}`);
        if (detailRes.status >= 500) serverErrors.add(1);
        check(detailRes, { 'GET /cohorts/:slug is 200': (r) => r.status === 200 });
      }
    }
  }

  sleep(0.5 + Math.random());
}

export function reserveScenario() {
  const token = AUTH_TOKENS[Math.floor(Math.random() * AUTH_TOKENS.length)];
  const res = http.post(
    `${API_URL}/bookings/reserve`,
    JSON.stringify({ cohortId: COHORT_ID }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (res.status >= 500) serverErrors.add(1);
  if (res.status === 201 || res.status === 200) {
    reserveAccepted.add(1);
  } else if (res.status === 409 || res.status === 429) {
    reserveConflict.add(1);
  }
  check(res, {
    'reserve returns valid non-5xx status': (r) => r.status === 200 || r.status === 201 || r.status === 409 || r.status === 429,
  });
}
