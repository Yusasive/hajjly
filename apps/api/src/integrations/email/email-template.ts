export interface EmailTemplateOptions {
  /** Short uppercase eyebrow label in the header/card, e.g. "EMAIL VERIFICATION". */
  eyebrow: string;
  /** Main heading shown inside the email card. */
  title: string;
  /** Body paragraphs (plain text — automatically HTML-escaped). */
  paragraphs: string[];
  /** Optional 6-digit verification / reset code rendered in a prominent copy-friendly box. */
  code?: { value: string; expiresLabel: string };
  /** Optional key-value details block (e.g. booking reference, receipt number). */
  details?: Array<{ label: string; value: string }>;
  /** Optional primary call-to-action button. */
  cta?: { label: string; url: string };
  /** Optional security/reassurance note below the main content. */
  footnote?: string;
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders a responsive, table-based, inline-styled HTML email in Hajjly's emerald
 * and warm-sand design system. Compatible with Gmail, Apple Mail, Outlook, and MailHog.
 */
export function renderHajjlyEmail(opts: EmailTemplateOptions): string {
  const paragraphsHtml = opts.paragraphs
    .filter((p) => p.trim().length > 0)
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#2f443a;">${escapeHtml(p).replaceAll('\n', '<br />')}</p>`,
    )
    .join('');

  const codeHtml = opts.code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 22px 0;">
        <tr>
          <td align="center" style="background-color:#f2faf5;border:1px solid #c6e6d5;border-radius:14px;padding:22px 16px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#3d6b56;margin-bottom:8px;">Your verification code</div>
            <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:#0d6b47;padding-left:10px;">${escapeHtml(opts.code.value)}</div>
            <div style="font-size:12px;color:#52645d;margin-top:10px;">${escapeHtml(opts.code.expiresLabel)}</div>
          </td>
        </tr>
      </table>`
    : '';

  const detailsHtml =
    opts.details && opts.details.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px 0;background-color:#faf9f5;border:1px solid #e4ebe6;border-radius:12px;">
          ${opts.details
            .map(
              (row, i) => `<tr>
                <td style="padding:11px 16px;font-size:13px;color:#52645d;${i > 0 ? 'border-top:1px solid #e9eee9;' : ''}">${escapeHtml(row.label)}</td>
                <td align="right" style="padding:11px 16px;font-size:13px;font-weight:600;color:#11241c;${i > 0 ? 'border-top:1px solid #e9eee9;' : ''}">${escapeHtml(row.value)}</td>
              </tr>`,
            )
            .join('')}
        </table>`
      : '';

  const ctaHtml = opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px 0;">
        <tr>
          <td align="center" style="border-radius:10px;background-color:#0d6b47;">
            <a href="${escapeHtml(opts.cta.url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(opts.cta.label)}</a>
          </td>
        </tr>
      </table>`
    : '';

  const footnoteHtml = opts.footnote
    ? `<p style="margin:18px 0 0 0;padding-top:16px;border-top:1px solid #edf1ee;font-size:13px;line-height:1.55;color:#52645d;">${escapeHtml(opts.footnote)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f5f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f6f5f0;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
          <!-- Brand Header -->
          <tr>
            <td style="background-color:#0d6b47;border-radius:18px 18px 0 0;padding:24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:22px;font-weight:700;letter-spacing:-0.4px;color:#ffffff;">
                    hajjly<span style="color:#e0b354;">.</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.14);color:#e9f6ef;font-size:10px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;padding:5px 10px;border-radius:999px;">${escapeHtml(opts.eyebrow)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Main Card -->
          <tr>
            <td style="background-color:#ffffff;border:1px solid #e4ebe6;border-top:none;border-radius:0 0 18px 18px;padding:32px 32px 28px 32px;">
              <h1 style="margin:0 0 16px 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:600;line-height:1.25;color:#11241c;">${escapeHtml(opts.title)}</h1>
              ${paragraphsHtml}
              ${codeHtml}
              ${detailsHtml}
              ${ctaHtml}
              ${footnoteHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" style="padding:20px 16px 0 16px;font-size:12px;line-height:1.6;color:#5c6e65;">
              <div style="font-weight:600;color:#2f443a;margin-bottom:4px;">Hajjly · Curated Hajj &amp; Umrah Cohorts</div>
              <div>Hajjly never asks for your password or verification code by phone, SMS, or WhatsApp.</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
