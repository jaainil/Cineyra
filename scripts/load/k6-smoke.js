import http from 'k6/http';
import { check, sleep } from 'k6';

// Lightweight public-surface smoke load. Run against staging, never production:
//   k6 run -e BASE_URL=https://staging.cineyar.altctrlai.com scripts/load/k6-smoke.js
export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 25 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<800'],
  },
};

const base = __ENV.BASE_URL || 'http://localhost:8081';

export default function () {
  const live = http.get(`${base}/api/health/live`);
  check(live, {
    'liveness is 200': (response) => response.status === 200,
  });

  const health = http.get(`${base}/api/health`);
  check(health, {
    'readiness is 200 or 503': (response) => response.status === 200 || response.status === 503,
  });

  const home = http.get(`${base}/`);
  check(home, {
    'web shell responds': (response) => response.status === 200,
  });

  sleep(1);
}
