'use client';
import { useEffect, useId, useState } from 'react';
import { PageHead } from '@/components/shell';
import { ErrorLine, Rows, useToast } from '@/components/ui';
import { call, refreshAll, useLive, type Me } from '@/lib/api';
import { explain } from '@/lib/words';

export default function SettingsPage() {
  const me = useLive<Me>('/me', { refreshInterval: 0 });
  return (
    <>
      <PageHead title="Settings" line="Your business and your sign-in." />
      {me.data ? <div className="max-w-2xl space-y-2.5"><Business name={me.data.businessName} /><Password /><Sessions /></div> : <Rows n={4} />}
    </>
  );
}

function Section({ title, line, children }: { title: string; line: string; children: React.ReactNode }) {
  return (
    <section className="card grid gap-4 p-4 sm:grid-cols-[200px_1fr] sm:gap-8">
      <div><h2 className="text-[14px] font-semibold">{title}</h2><p className="mt-0.5 text-[12.5px] text-faint">{line}</p></div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Business({ name }: { name: string }) {
  const id = useId();
  const toast = useToast();
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(name), [name]);
  return (
    <Section title="Business" line="Customers see this on the payment page.">
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return setError('Enter your business name.');
        setError(null);
        try { await call('/me', { businessName: value.trim() }, { method: 'PATCH' }); toast('Business name saved.'); await refreshAll(); } catch (err) { setError(explain(err)); }
      }}>
        <label className="label" htmlFor={id}>Business name</label>
        <input id={id} className="field" maxLength={100} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="organization" />
        {error && <ErrorLine>{error}</ErrorLine>}
        <button className="btn btn-primary mt-3" disabled={value.trim() === name}>Save</button>
      </form>
    </Section>
  );
}

function Password() {
  const id = useId();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Section title="Password" line="Changing it signs out every other device.">
      <form noValidate onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const currentPassword = String(data.get('current'));
        const newPassword = String(data.get('next'));
        if (!currentPassword) return setError('Enter your current password.');
        if (newPassword.length < 10) return setError('Use at least 10 characters.');
        setBusy(true);
        setError(null);
        try {
          await call('/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true });
          form.reset();
          toast('Password changed.');
        } catch (err) {
          setError((err as { code?: string }).code === 'INVALID_PASSWORD' ? 'Your current password is not right.' : explain(err));
        } finally { setBusy(false); }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor={`${id}c`}>Current password</label><input id={`${id}c`} name="current" type="password" className="field" autoComplete="current-password" /></div>
          <div><label className="label" htmlFor={`${id}n`}>New password</label><input id={`${id}n`} name="next" type="password" className="field" autoComplete="new-password" /></div>
        </div>
        {error && <ErrorLine>{error}</ErrorLine>}
        <button className="btn btn-primary mt-3" disabled={busy}>Change password</button>
      </form>
    </Section>
  );
}

function Sessions() {
  const toast = useToast();
  return (
    <Section title="Other devices" line="Everywhere else you are signed in.">
      <button className="btn btn-quiet" onClick={async () => { try { await call('/auth/revoke-other-sessions', {}); toast('Signed out everywhere else.'); } catch (e) { toast(explain(e), 'bad'); } }}>Sign out other devices</button>
    </Section>
  );
}
