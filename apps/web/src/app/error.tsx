'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div><h1 className="text-[22px] font-semibold tracking-[-0.03em]">Something went wrong on this page</h1><p className="mt-1 text-[14px] text-faint">Your orders and payments are not affected.</p><button className="btn btn-primary mt-6" onClick={reset}>Try again</button></div>
    </main>
  );
}
