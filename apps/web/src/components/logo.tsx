/** A ring with one gap, and the payment that closes it. */
export function Mark({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d="M17.6 5.1A9 9 0 1 0 21 12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <circle cx="20.1" cy="7.4" r="2.6" fill="#f26b1d" />
    </svg>
  );
}
export function Logo({ className = '', size = 22 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2 text-[16px] font-semibold tracking-[-0.03em] ${className}`}>
      <Mark size={size} />
      Settlr
    </span>
  );
}
