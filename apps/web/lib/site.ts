/** Public contact address, from the brand guideline. */
export const CONTACT_EMAIL = 'hello@yusufabdullahi.com';

/** Builds a mailto: link with an optional subject and body. */
export function mailto(subject?: string, body?: string): string {
  const parts = [subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean);
  return `mailto:${CONTACT_EMAIL}${parts.length ? `?${parts.join('&')}` : ''}`;
}
