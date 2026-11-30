import Image from 'next/image';
import Link from 'next/link';
import { Suspense } from 'react';
import { AuthForm } from './auth-form';
import { Logo } from './logo';

export function AuthPage({ mode }: { mode: 'in' | 'up' }) {
  return (
    <div className="relative isolate grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <Image src="/scene.webp" quality={92} alt="" fill priority sizes="100vw" className="-z-20 object-cover object-[50%_35%]" aria-hidden="true" />
      <div className="absolute inset-0 -z-10 bg-[#080809]/45" aria-hidden="true" />
      <main className="rise w-full max-w-[400px] rounded-2xl border border-line bg-panel p-6 shadow-[0_40px_120px_rgb(0_0_0/0.7)] sm:p-8">
        <Link href="/" className="inline-block"><Logo /></Link>
        <h1 className="mt-7 text-[22px] font-semibold tracking-[-0.035em]">{mode === 'up' ? 'Create your account' : 'Sign in'}</h1>
        <p className="mb-6 mt-0.5 text-[14px] text-faint">{mode === 'up' ? 'Early access. Settlr never asks for a secret key.' : 'See which orders were paid.'}</p>
        <Suspense><AuthForm mode={mode} /></Suspense>
      </main>
    </div>
  );
}
