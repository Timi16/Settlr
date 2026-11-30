import type { Metadata } from 'next';
import { AuthPage } from '@/components/auth-page';
export const metadata: Metadata = { title: 'Create your account' };
export default function Page() { return <AuthPage mode="up" />; }
