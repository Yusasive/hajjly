import type { ReactNode } from 'react';

/**
 * Renders the small Markdown subset used in package terms (## headings,
 * paragraphs, "- " bullets, **bold**) as React elements. No HTML is ever
 * injected, so operator-written text cannot run script. Server-rendered: no JS.
 */
export function SimpleMarkdown({ source }: { source: string }) {
  const blocks = source.replace(/\r\n/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-3 text-ink/80">
      {blocks.map((block, i) => {
        const heading = block.match(/^#{1,3}\s+(.*)$/);
        if (heading) return <h3 key={i} className="mt-2 font-sans text-base font-semibold text-ink">{inline(heading[1]!)}</h3>;
        const lines = block.split('\n');
        if (lines.every((l) => /^[-*]\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ''))}</li>)}
            </ul>
          );
        }
        return <p key={i}>{inline(lines.join(' '))}</p>;
      })}
    </div>
  );
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold text-ink">{part.slice(2, -2)}</strong> : part));
}
