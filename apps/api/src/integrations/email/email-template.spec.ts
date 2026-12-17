import { escapeHtml, renderHajjlyEmail } from './email-template';

describe('renderHajjlyEmail', () => {
  it('renders branded HTML with code block, details, and CTA while escaping untrusted input', () => {
    const html = renderHajjlyEmail({
      eyebrow: 'Email Verification',
      title: 'Verify your Hajjly email',
      paragraphs: ['Assalamu alaikum <script>alert(1)</script>,', 'Enter the code below to continue.'],
      code: { value: '482910', expiresLabel: 'Expires in 10 minutes' },
      details: [{ label: 'Booking', value: 'HJ-2026-001' }],
      cta: { label: 'Open Hajjly', url: 'https://hajjly.com/bookings' },
      footnote: 'If you did not request this, ignore this email.',
    });

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('#0d6b47');
    expect(html).toContain('482910');
    expect(html).toContain('Expires in 10 minutes');
    expect(html).toContain('HJ-2026-001');
    expect(html).toContain('https://hajjly.com/bookings');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`A & B < "C" 'D'`)).toBe('A &amp; B &lt; &quot;C&quot; &#39;D&#39;');
  });
});
