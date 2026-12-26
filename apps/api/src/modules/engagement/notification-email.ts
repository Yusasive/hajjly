import { renderHajjlyEmail, type EmailTemplateOptions, type EmailText } from '../../integrations/email/email-template';

/** What the design adds around the wording for some notices. Everything else gets the plain layout. */
type Layout = (v: Record<string, string>) => Partial<Pick<EmailTemplateOptions, 'title' | 'banner' | 'photo' | 'details' | 'steps'>>;

const seatDetails = (v: Record<string, string>): EmailTemplateOptions['details'] => ({
  // Notices queued before these variables existed simply show fewer rows.
  rows: [
    { label: 'Dates', value: v.travelDates ?? '' },
    { label: 'Operator', value: v.operatorName ?? '' },
    { label: 'Package', value: v.packagePrice ?? '' },
    { label: 'Hajjly service fee', value: v.serviceFee ?? '' },
  ].filter((r) => r.value),
  ...(v.amount ? { total: { label: 'Total', value: v.amount } } : {}),
});

const LAYOUTS: Record<string, Layout> = {
  SEAT_HELD: (v) => ({ title: 'Your seat is held', banner: 'doorway', details: seatDetails(v) }),
  APPLICATION_APPROVED: (v) => ({ title: 'You’re in, and your seat is held', banner: 'doorway', details: seatDetails(v) }),
  PAYMENT_DUE_SOON: (v) => ({ details: seatDetails(v) }),
  PAYMENT_RECEIVED: () => ({ title: 'Your seat is confirmed' }),
  DOCUMENT_NEEDS_FIXING: () => ({ title: 'One document to fix' }),
  SEAT_MOVED: (v) => ({ title: 'Your seat moved to the next batch', banner: 'doorway', details: { rows: [{ label: 'New trip', value: v.cohortTitle ?? '' }, { label: 'Dates', value: v.travelDates ?? '' }] } }),
  VISA_APPROVED: () => ({
    title: 'Alhamdulillah, your visa is approved',
    photo: true,
    steps: { labels: ['Seat paid', 'Documents approved', 'Visa approved', 'Meet your group on WhatsApp', 'Travel together'], current: 3 },
  }),
};

/**
 * Puts a rendered template into the email design. Admins write plain text, and it reads
 * well as plain text too; three habits give it structure here:
 *  - a line of its own, "Pay for my seat: <link>", becomes the button. Paragraphs after it are small print
 *  - "What went wrong: <reason>" becomes the highlighted box
 *  - a sentence ending "Let your seat go: <link>" links those words
 * Greeting and first paragraph come before the details, the rest after.
 */
export function notificationEmail(key: string, subject: string, body: string, vars: Record<string, string>, origin: string): string {
  const link = vars.link || origin;
  const strong = [vars.holdExpiresAt, vars.documentLabel, vars.departureDate, vars.dueDate, 'For a clear photo:'].filter((s): s is string => !!s);
  const before: EmailText[] = [];
  const after: EmailText[] = [];
  let cta: EmailTemplateOptions['cta'];
  let callout: EmailTemplateOptions['callout'];

  for (const raw of body.split(/\n{2,}/)) {
    const p = raw.trim();
    if (!p || p === 'Hajjly') continue; // the banner signs the email
    if (!cta && p.endsWith(link)) {
      const label = p.slice(0, -link.length).trim().replace(/:$/, '');
      if (label.length <= 40 && !/[.?!\n]/.test(label)) {
        cta = { label: label || 'Open Hajjly', url: link };
        continue;
      }
    }
    const reason = vars.reason && !callout ? /^([^:\n]{1,40}):\s*/.exec(p) : null;
    if (reason && p.slice(reason[0].length) === vars.reason) {
      callout = { title: reason[1]!, text: vars.reason! };
      continue;
    }
    const inline = p.endsWith(link) ? /^([\s\S]*[.?!]\s)?([^.?!:\n]{1,40}):\s*$/.exec(p.slice(0, -link.length)) : null;
    (cta ? after : before).push(inline ? { text: (inline[1] ?? '').trim(), strong, link: { label: inline[2]!, url: link } } : { text: p, strong });
  }

  const greeting = before[0] && typeof before[0] !== 'string' && before[0].text.endsWith(',') ? 2 : 1;
  return renderHajjlyEmail({
    origin,
    title: subject,
    ...LAYOUTS[key]?.(vars),
    paragraphs: before.slice(0, greeting),
    more: before.slice(greeting),
    callout,
    cta: cta ?? { label: 'Open Hajjly', url: link },
    after,
  });
}
