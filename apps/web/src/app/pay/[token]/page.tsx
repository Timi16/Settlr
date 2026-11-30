import type { Metadata } from 'next';
import { PayView } from '@/components/pay-view';
export const metadata: Metadata = { title: 'Payment', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PayView token={(await params).token} />;
}
