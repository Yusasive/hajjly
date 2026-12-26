import { renderTemplate, SAMPLE_VARIABLES, TEMPLATES, type TemplateDefinition } from '@hajjly/shared';
import { notificationEmail } from './notification-email';

const origin = 'https://hajjly.com';
const link = SAMPLE_VARIABLES.link!;
const button = (html: string) => /mso-padding-alt[^>]*><a href="([^"]+)"[^>]*>([^<]+)</.exec(html)?.slice(1);
const visible = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');

describe('notificationEmail', () => {
  it.each((TEMPLATES as readonly TemplateDefinition[]).filter((t) => t.channels.EMAIL).map((t) => [t.key, t] as const))('%s: built-in wording has a named button, no bare link and nothing unfilled', (key, t) => {
    const e = t.channels.EMAIL!;
    const html = notificationEmail(key, renderTemplate(e.subject!, SAMPLE_VARIABLES), renderTemplate(e.body, SAMPLE_VARIABLES), SAMPLE_VARIABLES, origin);
    expect(button(html)?.[0]).toBe(link);
    expect(button(html)?.[1]).not.toBe('Open Hajjly');
    expect(visible(html)).not.toContain(link);
    expect(visible(html)).not.toMatch(/\{\{|undefined/);
  });

  it('keeps wording an admin wrote without the button line, and still offers a button', () => {
    const html = notificationEmail('SEAT_HELD', 'Held', `Hi Aisha,\n\nSee ${link} for your seat.`, { link }, origin);
    expect(visible(html)).toContain(`See ${link} for your seat.`);
    expect(button(html)).toEqual([link, 'Open Hajjly']);
  });

  it('puts the reason in the highlighted box, even with markup in it', () => {
    const html = notificationEmail('DOCUMENT_NEEDS_FIXING', 'Fix', 'Hello.\n\nWhat went wrong: <img src=x>', { link, reason: '<img src=x>' }, origin);
    expect(html).toMatch(/class="warn"[\s\S]*What went wrong[\s\S]*&lt;img src=x&gt;/);
    expect(html).not.toContain('<img src=x>');
  });

  it('an older queued notice without the price breakdown still renders', () => {
    expect(notificationEmail('SEAT_HELD', 'Held', 'Hello.', { link, amount: '₦1' }, origin)).toContain('Total');
  });
});
