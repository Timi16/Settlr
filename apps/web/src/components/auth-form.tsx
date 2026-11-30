'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { call } from '@/lib/api';
import { explain } from '@/lib/words';
import { ErrorLine } from './ui';

/** Only a path on this site. Anything else would let a link send people elsewhere after sign-in. */
const safe = (next: string | null) => {
  try {
    const url = new URL(next ?? '', location.origin);
    return url.origin === location.origin && /^\/app(\/|$)/.test(url.pathname) && !url.pathname.includes('//') ? url.pathname + url.search : '/app';
  } catch {
    return '/app';
  }
};

export function AuthForm({ mode }: { mode: 'in' | 'up' }) {
  const id = useId();
  const params = useSearchParams();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const up = mode === 'up';
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const name = String(form.get('name') ?? '').trim();
        const email = String(form.get('email') ?? '').trim();
        const password = String(form.get('password') ?? '');
        if (up && !name) return setError('Enter your business name.');
        if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a full email address, such as name@example.com.');
        if (!password) return setError('Enter your password.');
        if (up && password.length < 10) return setError('Use at least 10 characters.');
        setBusy(true);
        setError(null);
        try {
          await call(up ? '/auth/sign-up/email' : '/auth/sign-in/email', up ? { name, email, password } : { email, password });
          // A full page load: nothing a previous person saw is kept.
          location.assign(safe(params.get('next')));
        } catch (err) {
          setError(explain(err));
          setBusy(false);
        }
      }}
    >
      {up && (
        <div>
          <label className="label" htmlFor={`${id}-n`}>Business name</label>
          <input id={`${id}-n`} name="name" className="field" autoComplete="organization" maxLength={100} autoFocus />
          <p className="help">Your customers see this on the payment page.</p>
        </div>
      )}
      <div>
        <label className="label" htmlFor={`${id}-e`}>Email</label>
        <input id={`${id}-e`} name="email" type="email" className="field" autoComplete="email" autoFocus={!up} />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label className="label" htmlFor={`${id}-p`}>Password</label>
          <button type="button" className="min-h-6 text-[13px] font-medium text-blue-ink underline-offset-4 hover:underline" onClick={() => setShow(!show)}>{show ? 'Hide password' : 'Show password'}</button>
        </div>
        <input id={`${id}-p`} name="password" type={show ? 'text' : 'password'} className="field" autoComplete={up ? 'new-password' : 'current-password'} />
        <p className="help">{up ? 'At least 10 characters. Keep it somewhere safe: we cannot email you a reset link yet.' : 'Settlr cannot email you a reset link yet.'}</p>
      </div>
      {error && <ErrorLine>{error}</ErrorLine>}
      <button className="btn btn-primary !min-h-10 w-full !text-[14px]" disabled={busy}>{up ? (busy ? 'Creating account' : 'Create account') : busy ? 'Signing in' : 'Sign in'}</button>
      <p className="text-[13.5px] text-faint">
        {up ? 'Already have an account? ' : 'New to Settlr? '}
        <Link className="font-medium text-blue-ink underline underline-offset-4" href={up ? '/signin' : '/signup'}>{up ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </form>
  );
}
