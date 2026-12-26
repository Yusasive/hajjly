'use client';

import type { TemplatePreview, TemplateView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { TextArea } from '@/components/forms/inputs';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';

const CHANNEL_WORDS: Record<string, string> = { EMAIL: 'Email', SMS: 'SMS', WHATSAPP: 'WhatsApp', IN_APP: 'In-app' };

/** A-10, TRD 11.3: edit wording with a preview on sample data. The next message uses the saved version. */
export default function Templates() {
  const templates = useQuery({ queryKey: ['staff', 'templates'], queryFn: () => api<TemplateView[]>('/staff/templates') });
  const [open, setOpen] = useState<string>();
  const groups = new Map<string, TemplateView[]>();
  for (const t of templates.data ?? []) groups.set(t.key, [...(groups.get(t.key) ?? []), t]);

  return (
    <>
      <PageHeader title="Message templates" subtitle="Use {{variables}} from the list under each template. WhatsApp lists the parameters of the template Meta approved, separated by |." />
      <ul className="flex flex-col gap-3">
        {[...groups.entries()].map(([key, items]) => (
          <li key={key} className="rounded-2xl border border-ink/10 bg-white">
            <button type="button" className="flex w-full items-center justify-between gap-3 p-5 text-left" onClick={() => setOpen(open === key ? undefined : key)} aria-expanded={open === key}>
              <span>
                <span className="font-semibold">{items[0]!.description}</span>
                <span className="block text-xs text-ink/60">{key} · {items[0]!.audience.toLowerCase()} · {items.map((i) => CHANNEL_WORDS[i.channel]).join(', ')}</span>
              </span>
              {items[0]!.essential && <StatusBadge status="ESSENTIAL" />}
            </button>
            {open === key && (
              <div className="ui-rise flex flex-col gap-6 border-t border-ink/10 p-5">
                {items.map((t) => <TemplateEditor key={t.channel} template={t} />)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function TemplateEditor({ template }: { template: TemplateView }) {
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState(template.subject ?? '');
  const [body, setBody] = useState(template.body);
  const [preview, setPreview] = useState<TemplatePreview>();
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string }>();
  const path = `/staff/templates/${template.key}/${template.channel}`;
  const input = { body, ...(template.subject !== null || template.channel === 'EMAIL' ? { subject } : {}) };

  const run = async (fn: () => Promise<void>) => {
    setMsg(undefined);
    try {
      await fn();
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{CHANNEL_WORDS[template.channel]}</h3>
        <span className="text-xs text-ink/60">{template.customised ? `Edited, version ${template.version}` : 'Built-in wording'}</span>
      </div>
      {(template.subject !== null || template.channel === 'EMAIL') && <Field label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />}
      <TextArea label="Message" className="min-h-28" value={body} onChange={(e) => setBody(e.target.value)} hint={template.channel === 'EMAIL' ? 'A line like “Pay for my seat: {{link}}” becomes the button.' : `${body.length} characters`} />
      <p className="text-xs text-ink/60">Variables: {template.variables.map((v) => `{{${v}}}`).join(' ')}</p>
      {preview && (
        <div className="rounded-xl bg-sand-100 p-4 text-sm">
          {preview.subject && <p className="font-semibold">{preview.subject}</p>}
          {preview.html ? (
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="mt-3 h-[640px] w-full rounded-lg border border-ink/10 bg-white" />
          ) : (
            <p className="whitespace-pre-line">{preview.body}</p>
          )}
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => run(async () => setPreview(await api<TemplatePreview>(`${path}/preview`, { method: 'POST', body: input })))}>Preview</Button>
        <Button
          onClick={() =>
            run(async () => {
              await api<TemplateView>(path, { method: 'PATCH', body: input });
              await queryClient.invalidateQueries({ queryKey: ['staff', 'templates'] });
              setMsg({ tone: 'success', text: 'Saved. The next message uses this wording.' });
            })
          }
        >
          Save
        </Button>
      </div>
    </div>
  );
}
