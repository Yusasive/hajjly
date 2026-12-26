import { escapeHtml, renderHajjlyEmail } from './email-template';

const origin = 'https://hajjly.com/';

describe('renderHajjlyEmail', () => {
  it('renders every block of the design and escapes untrusted input', () => {
    const html = renderHajjlyEmail({
      origin,
      title: 'Your seat <is> held',
      banner: 'doorway',
      photo: true,
      paragraphs: [{ text: 'Hello <script>alert(1)</script>, pay by Thu 6 May.', strong: ['Thu 6 May', '<script>'] }],
      details: { rows: [{ label: 'Operator', value: 'A & B "Travels"' }], total: { label: 'Total', value: '₦4,250,000' } },
      callout: { title: 'What went wrong', text: '<b>blurred</b>' },
      steps: { labels: ['Paid', 'Group', 'Travel'], current: 1 },
      cta: { label: 'Pay', url: 'https://hajjly.com/bookings?a=1&b=2' },
      after: [{ text: 'Changed your mind?', link: { label: 'Let your seat go', url: 'https://hajjly.com/x' } }],
    });
    expect(html).toContain('https://hajjly.com/brand/email/banner-doorway.png');
    expect(html).toContain('madinah.jpg');
    expect(html).toContain('Hajjly, Kano State, Nigeria.');
    expect(html).toMatch(/<strong[^>]*>Thu 6 May<\/strong>/);
    expect(html).toContain('href="https://hajjly.com/bookings?a=1&amp;b=2"');
    expect(html).toContain('A &amp; B &quot;Travels&quot;');
    expect(html.match(/✓/g)).toHaveLength(1);
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).not.toMatch(/<script|<b>|<is>|\[COMPANY|undefined/);
  });

  it('shows a code whose digits copy without a space', () => {
    const html = renderHajjlyEmail({ origin, title: 'Code', paragraphs: ['x'], code: '482913' });
    expect(html.replace(/<[^>]+>/g, '')).toContain('482913');
  });

  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`A & B < "C" 'D'`)).toBe('A &amp; B &lt; &quot;C&quot; &#39;D&#39;');
  });
});
