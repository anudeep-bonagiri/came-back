import type { Metadata, Viewport } from 'next';
import '@fontsource/familjen-grotesk/latin-400.css';
import '@fontsource/familjen-grotesk/latin-500.css';
import '@fontsource/familjen-grotesk/latin-700.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Came Back: 311 complaints that flew back to your building',
  description: 'Type a New York address and see each heat complaint the city closed as fixed, days before its own inspector wrote a violation in the same apartment.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
