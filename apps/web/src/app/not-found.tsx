import Link from 'next/link';
import { Logo } from '@/components/logo';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div><Link href="/" className="inline-block"><Logo /></Link><h1 className="mt-8 text-[22px] font-semibold tracking-[-0.03em]">Page not found</h1><p className="mt-1 text-[14px] text-faint">The link may be wrong, or the page has moved.</p><Link href="/" className="btn btn-primary mt-6">Go to the start</Link></div>
    </main>
  );
}
