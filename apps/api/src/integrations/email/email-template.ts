/**
 * The Hajjly email design (brand guideline, December 2026). One HTML document per
 * message: light by default, dark when the reader's mail app asks for it. Tables and
 * inline styles because that is what mail apps support; images and fonts come from
 * the web app's /brand/email folder.
 */

/** Plain text, escaped here. `strong` lists phrases to embolden; `link` adds a link at the end. */
export type EmailText = string | { text: string; strong?: string[]; link?: { label: string; url: string } };

export interface EmailTemplateOptions {
  /** Public web address (WEB_ORIGIN): serves the images and the footer links. */
  origin: string;
  title: string;
  /** Inbox preview line. Defaults to the first paragraph. */
  preheader?: string;
  /** 'doorway' is the tall banner, for the moment a seat is held. */
  banner?: 'plain' | 'doorway';
  /** The Madinah photo under the banner. */
  photo?: boolean;
  paragraphs: EmailText[];
  /** Six-digit code. */
  code?: string;
  /** Label and value rows; `total` is the emphasised last one. */
  details?: { rows: { label: string; value: string }[]; total?: { label: string; value: string } };
  /** What needs attention, on Apricot. */
  callout?: { title: string; text: string };
  /** Journey so far: steps before `current` are ticked. */
  steps?: { labels: string[]; current: number };
  /** Between the panel and the button. */
  more?: EmailText[];
  cta?: { label: string; url: string };
  /** Small print under the button. */
  after?: EmailText[];
  /** Why the reader got this, in the footer. */
  reason?: string;
}

const CONTACT_EMAIL = 'hello@yusufabdullahi.com';
const SANS = "font-family:Outfit,'Segoe UI',Helvetica,Arial,sans-serif;";
const SERIF = "font-family:'Young Serif',Georgia,'Times New Roman',serif;";
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function text(t: EmailText): string {
  const { text: raw, strong = [], link } = typeof t === 'string' ? { text: t } : t;
  // Split on the phrases before escaping, so one phrase can never match inside another's markup.
  let parts: { s: string; b: boolean }[] = [{ s: raw, b: false }];
  for (const phrase of strong.filter(Boolean)) {
    parts = parts.flatMap((p) => (p.b ? [p] : p.s.split(phrase).flatMap((s, i) => (i ? [{ s: phrase, b: true }, { s, b: false }] : [{ s, b: false }]))));
  }
  const html = parts.map((p) => (p.b ? `<strong class="h" style="color:#0B3C49;font-weight:600;">${escapeHtml(p.s)}</strong>` : escapeHtml(p.s))).join('').replaceAll('\n', '<br>');
  return link ? `${html} <a class="a" href="${escapeHtml(link.url)}" style="color:#0B3C49;font-weight:600;text-decoration:underline;">${escapeHtml(link.label)}</a>.` : html;
}

const row = (padding: string, html: string) => `<tr><td class="px card" bgcolor="#FCFDFD" style="background-color:#FCFDFD;padding:${padding};">${html}</td></tr>\n`;
const paragraph = (t: EmailText, size = 18) => row('0 40px 20px', `<p class="t" style="margin:0;color:#355963;${SANS}font-size:${size}px;line-height:1.6;">${text(t)}</p>`);
const panel = (html: string, padding: string, cls = 'panel', bg = '#EFF4F5') =>
  row('0 40px 24px', `<table ${TABLE} width="100%" style="border-collapse:separate;"><tr><td class="${cls}" bgcolor="${bg}" style="background-color:${bg};border-radius:18px;padding:${padding};">${html}</td></tr></table>`);
const footer = (html: string, padding = '0 40px 8px') => `<tr><td align="center" class="px m" style="color:#45666F;padding:${padding};${SANS}font-size:15px;line-height:1.6;text-align:center;">${html}</td></tr>\n`;

function image(origin: string, file: string, height: number, alt: string, radius: string): string {
  return `<tr><td bgcolor="#0B3C49" style="background-color:#0B3C49;border-radius:${radius};font-size:0;line-height:0;"><img src="${escapeHtml(origin)}/brand/email/${file}" width="600" height="${height}" alt="${escapeHtml(alt)}" style="display:block;width:100%;height:auto;border:0;border-radius:${radius};${SERIF}font-size:26px;line-height:60px;color:#FCFDFD;text-align:center;"></td></tr>\n`;
}

function codePanel(code: string): string {
  // The gap is spacing, not a character: copying gives six digits.
  const digits = `${escapeHtml(code.slice(0, 3))}<span style="padding-left:14px;">${escapeHtml(code.slice(3))}</span>`;
  return panel(`<p class="h" style="margin:0;color:#0B3C49;${SANS}font-size:46px;line-height:1.2;font-weight:600;letter-spacing:6px;text-align:center;">${digits}</p>`, '28px 12px');
}

function detailsPanel({ rows, total }: NonNullable<EmailTemplateOptions['details']>): string {
  const cell = `${SANS}font-size:17px;line-height:1.5;`;
  const body = rows
    .map((r) => `<tr><td class="t" valign="top" style="color:#355963;${cell}padding:7px 12px 7px 0;">${escapeHtml(r.label)}</td><td class="h" align="right" valign="top" style="color:#0B3C49;${cell}font-weight:500;padding:7px 0;">${escapeHtml(r.value)}</td></tr>`)
    .join('');
  const last = total
    ? `<tr><td class="h" style="color:#0B3C49;${SANS}font-size:20px;font-weight:600;padding:14px 12px 4px 0;">${escapeHtml(total.label)}</td><td class="h" align="right" style="color:#0B3C49;${SANS}font-size:22px;font-weight:600;padding:14px 0 4px;">${escapeHtml(total.value)}</td></tr>`
    : '';
  return panel(`<table ${TABLE} width="100%">${body}${last}</table>`, '22px 24px');
}

function stepsPanel({ labels, current }: NonNullable<EmailTemplateOptions['steps']>): string {
  const rows = labels.map((label, i) => {
    const [cls, bg, fg] = i < current ? ['done', '#0B3C49', '#FCFDFD'] : i === current ? ['now', '#E27D26', '#06222A'] : ['todo', '#DCE6E8', '#0B3C49'];
    const dot = `<table ${TABLE}><tr><td class="${cls}" width="36" height="36" align="center" valign="middle" bgcolor="${bg}" style="color:${fg};background-color:${bg};width:36px;height:36px;border-radius:18px;${SANS}font-size:16px;line-height:36px;font-weight:600;text-align:center;">${i < current ? '✓' : i + 1}</td></tr></table>`;
    return `<tr><td width="36" valign="middle" style="padding:6px 0;">${dot}</td><td class="${i > current ? 't' : 'h'}" valign="middle" style="color:${i > current ? '#355963' : '#0B3C49'};${SANS}font-size:17px;line-height:1.4;padding:6px 0 6px 16px;font-weight:${i === current ? 600 : 400};">${escapeHtml(label)}</td></tr>`;
  });
  return panel(`<table ${TABLE} width="100%">${rows.join('')}</table>`, '16px 24px');
}

function calloutPanel({ title, text: body }: NonNullable<EmailTemplateOptions['callout']>): string {
  return panel(
    `<p class="w" style="margin:0 0 6px;color:#06222A;${SANS}font-size:18px;line-height:1.4;font-weight:600;">${escapeHtml(title)}</p><p class="w" style="margin:0;color:#06222A;${SANS}font-size:17px;line-height:1.55;">${escapeHtml(body)}</p>`,
    '22px 24px',
    'warn',
    '#F9E7D7',
  );
}

function button({ label, url }: NonNullable<EmailTemplateOptions['cta']>): string {
  return row(
    '8px 40px 28px',
    `<table ${TABLE}><tr><td align="center" bgcolor="#E27D26" style="background-color:#E27D26;border-radius:14px;mso-padding-alt:17px 32px;"><a href="${escapeHtml(url)}" style="color:#06222A;display:inline-block;padding:17px 32px;${SANS}font-size:18px;line-height:1.2;font-weight:600;text-decoration:none;border-radius:14px;">${escapeHtml(label)}</a></td></tr></table>`,
  );
}

const styles = (origin: string) => `
@font-face{font-family:Outfit;src:url('${origin}/brand/email/outfit.woff2') format('woff2');font-weight:100 900;}
@font-face{font-family:'Young Serif';src:url('${origin}/brand/email/young-serif.woff2') format('woff2');font-weight:400;}
:root{color-scheme:light dark;supported-color-schemes:light dark;}
@media (max-width:520px){.px{padding-left:24px!important;padding-right:24px!important;}.outer{padding:0 0 24px!important;}h1{font-size:30px!important;}}
@media (prefers-color-scheme:dark){
.bg{background-color:#06222A!important;}.card{background-color:#0B2F3A!important;}.panel{background-color:#134350!important;}.warn{background-color:#4A2E17!important;}
.h{color:#F2F7F8!important;}.t{color:#C3D4D8!important;}.m,.m a{color:#A9C0C6!important;}.w{color:#FBE3CE!important;}.a{color:#F2A35E!important;}
.done{background-color:#E6EDEE!important;color:#06222A!important;}.todo{background-color:#1B4F5D!important;color:#F2F7F8!important;}
}`;

export function renderHajjlyEmail(opts: EmailTemplateOptions): string {
  const origin = opts.origin.replace(/\/$/, '');
  const first = opts.paragraphs[0];
  const preheader = opts.preheader ?? (typeof first === 'string' ? first : (first?.text ?? ''));
  const content = [
    opts.banner === 'doorway' ? image(origin, 'banner-doorway.png', 418, 'Hajjly', '24px 24px 0 0') : image(origin, 'banner.png', 186, 'Hajjly', '24px 24px 0 0'),
    opts.photo ? image(origin, 'madinah.jpg', 300, 'Worshippers under the great umbrellas at the Prophet’s Mosque in Madinah', '0') : '',
    row('36px 40px 16px', `<h1 class="h" style="margin:0;color:#0B3C49;${SERIF}font-weight:400;font-size:36px;line-height:1.15;">${escapeHtml(opts.title)}</h1>`),
    ...opts.paragraphs.map((p) => paragraph(p)),
    opts.code ? codePanel(opts.code) : '',
    opts.details && (opts.details.rows.length || opts.details.total) ? detailsPanel(opts.details) : '',
    opts.callout ? calloutPanel(opts.callout) : '',
    opts.steps ? stepsPanel(opts.steps) : '',
    ...(opts.more ?? []).map((p) => paragraph(p)),
    opts.cta ? button(opts.cta) : '',
    ...(opts.after ?? []).map((p) => paragraph(p, 17)),
    `<tr><td class="card" bgcolor="#FCFDFD" style="background-color:#FCFDFD;height:16px;line-height:16px;font-size:0;border-radius:0 0 24px 24px;">&nbsp;</td></tr>\n`,
    footer(escapeHtml(opts.reason ?? 'You’re getting this email because of your Hajjly account or booking.'), '28px 40px 8px'),
    footer(
      [
        [`${origin}/help`, 'Support'],
        [`${origin}/how-it-works#refunds`, 'Refund terms'],
        [`mailto:${CONTACT_EMAIL}`, CONTACT_EMAIL],
      ]
        .map(([href, label]) => `<a href="${escapeHtml(href!)}" style="color:#45666F;text-decoration:underline;">${label}</a>`)
        .join(' &nbsp; '),
    ),
    footer(`© ${new Date().getFullYear()} Hajjly, Kano State, Nigeria. Umrah with people like you, through licensed operators.`),
  ].join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(opts.title)}</title>
<style>${styles(origin)}</style>
<!--[if mso]><style>*{font-family:Arial,sans-serif!important;}</style><![endif]-->
</head>
<body class="bg" style="margin:0;padding:0;background-color:#E6EDEE;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader.replace(/\s+/g, ' ').slice(0, 140))}</div>
<table ${TABLE} width="100%" class="bg" bgcolor="#E6EDEE" style="background-color:#E6EDEE;"><tr><td align="center" class="outer" style="padding:32px 16px;">
<table ${TABLE} width="100%" style="max-width:600px;margin:0 auto;border-collapse:separate;">
${content}</table>
</td></tr></table>
</body>
</html>`;
}
