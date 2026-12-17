# Load & Concurrency Tests (M7 / TRD Section 16)

Requires [k6](https://k6.io/docs/get-started/installation/).

## 1. Browse-only load test (200 concurrent users for 2 minutes)

```bash
k6 run -e API_URL=https://api.staging.hajjly.com/api/v1 load-tests/browse-and-reserve.js
```

## 2. Full browse + reservation burst (200 VUs + 20 reservations/sec for 2 minutes)

Provide an `OPEN` staging cohort UUID and a comma-separated list of pre-authenticated traveller access tokens:

```bash
k6 run \
  -e API_URL=https://api.staging.hajjly.com/api/v1 \
  -e COHORT_ID=<cohort-uuid> \
  -e AUTH_TOKENS="token1,token2,token3" \
  load-tests/browse-and-reserve.js
```

### Pass Criteria (TRD 15 & M7)
- `http_req_duration` p95 < 1,500 ms
- Zero `5xx` responses (`server_5xx_errors == 0`)
- After the run, verify `seatsTaken <= capacity` on the target cohort in Postgres.
