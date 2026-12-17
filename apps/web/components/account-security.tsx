'use client';

import type { ActiveSessionView, DataExportResponse } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

export function AccountSecurity() {
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [pwSaving, setPwSaving] = useState(false);

  const [sessionMsg, setSessionMsg] = useState<string>();
  const [revoking, setRevoking] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string>();

  const sessions = useQuery({
    queryKey: ['me', 'sessions'],
    queryFn: () => api<ActiveSessionView[]>('/me/sessions'),
  });

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(undefined);
    setPwSaving(true);
    try {
      await api<void>('/me/password', { method: 'POST', body: { currentPassword, newPassword } });
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ tone: 'success', text: 'Password updated. All other sessions have been signed out.' });
      void queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    } catch (err) {
      setPwMsg({ tone: 'error', text: err instanceof ApiClientError ? err.message : 'Could not update password.' });
    } finally {
      setPwSaving(false);
    }
  };

  const revokeOthers = async () => {
    setRevoking(true);
    setSessionMsg(undefined);
    try {
      await api<void>('/me/sessions/revoke-all', { method: 'POST' });
      setSessionMsg('Signed out of all other devices.');
      void queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    } catch (err) {
      setSessionMsg(err instanceof ApiClientError ? err.message : 'Could not sign out other devices.');
    } finally {
      setRevoking(false);
    }
  };

  const downloadMyData = async () => {
    setExporting(true);
    setExportErr(undefined);
    try {
      const data = await api<DataExportResponse>('/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hajjly-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setExportErr(err instanceof ApiClientError ? err.message : 'Could not export your data.');
    } finally {
      setExporting(false);
    }
  };

  const otherCount = (sessions.data ?? []).filter((s) => !s.current).length;

  return (
    <div className="mt-6 flex flex-col gap-6">
      <Card>
        <h2 className="text-lg font-semibold">Password &amp; security</h2>
        <p className="mt-1 text-sm text-ink/65">Changing your password automatically signs out all other devices.</p>
        <form onSubmit={handlePasswordChange} className="mt-4 flex flex-col gap-4">
          <Field
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Field
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters, including a letter and a number."
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          {pwMsg && <Notice tone={pwMsg.tone}>{pwMsg.text}</Notice>}
          <Button type="submit" loading={pwSaving}>
            Update password
          </Button>
        </form>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Active sessions</h2>
            <p className="mt-1 text-sm text-ink/65">Devices currently signed into your account.</p>
          </div>
          {otherCount > 0 && (
            <Button variant="secondary" loading={revoking} onClick={revokeOthers}>
              Sign out other devices ({otherCount})
            </Button>
          )}
        </div>
        {sessionMsg && (
          <div className="mt-3">
            <Notice tone="success">{sessionMsg}</Notice>
          </div>
        )}
        <ul className="mt-4 divide-y divide-ink/10 text-sm">
          {(sessions.data ?? []).map((s) => (
            <li key={s.familyId} className="flex items-center justify-between gap-4 py-3">
              <div>
                <span className="font-medium text-ink">{s.current ? 'This device' : s.userAgent?.slice(0, 48) || 'Signed-in session'}</span>
                <div className="text-xs text-ink/60">
                  {s.ip ?? 'Unknown IP'} · active {formatDateTime(s.lastActiveAt)}
                </div>
              </div>
              {s.current && <span className="rounded-full bg-[#e5f5ec] px-2.5 py-1 text-xs font-semibold text-[#116447]">Current</span>}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Your data &amp; privacy (NDPA)</h2>
        <p className="mt-1 text-sm text-ink/65">
          Download a JSON copy of your profile, consents, booking references, and support history at any time.
        </p>
        {exportErr && (
          <div className="mt-3">
            <Notice tone="error">{exportErr}</Notice>
          </div>
        )}
        <div className="mt-4">
          <Button variant="secondary" loading={exporting} onClick={downloadMyData}>
            Download my data
          </Button>
        </div>
      </Card>
    </div>
  );
}
