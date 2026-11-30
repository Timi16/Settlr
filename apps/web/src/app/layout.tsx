import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Settlr: payment checks for Stellar merchants', template: '%s · Settlr' },
  description:
    'Settlr checks each payment to your Stellar account against its order. Exact matches are marked paid. The rest comes to you with a reason.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0c0c0d' };

// Runs before paint so a saved light choice does not flash. Public pages are always dark.
const theme = `try{if(location.pathname.startsWith('/app')&&localStorage.getItem('theme')==='light')document.documentElement.dataset.theme='light'}catch{}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
