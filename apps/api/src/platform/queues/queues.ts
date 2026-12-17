import type { ConnectionOptions } from 'bullmq';

/** Queue names (Architecture Section 8). Later milestones add their queues here. */
export const QUEUES = {
  DOMAIN_EVENTS: 'domain-events',
  BOOKING_TIMERS: 'booking-timers',
  PAYMENT_WEBHOOKS: 'payment-webhooks',
  DOCUMENT_SCANS: 'document-scans',
  REFUNDS: 'refunds',
  NOTIFICATIONS: 'notifications',
  DELIVERY_REPORTS: 'delivery-reports',
} as const;

export function bullConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    tls: url.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}
