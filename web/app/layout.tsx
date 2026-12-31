import type { Metadata, Viewport } from 'next';
import '@fontsource/familjen-grotesk/latin-400.css';
import '@fontsource/familjen-grotesk/latin-500.css';
import '@fontsource/familjen-grotesk/latin-700.css';
import './globals.css';

const title = 'Came Back: New York closed the heat complaint, then its own inspector wrote a violation';
const description = 'Type a New York address and see each heat complaint the city closed as fixed, days before its own inspector wrote a violation in the same apartment.';
// Link previews need whole addresses, so these name the live page and not a path.
const live = 'https://anudeepb.tech/hackathon/beyondtomorrow';
const image = { url: `${live}/link-preview.png`, width: 1200, height: 630, alt: 'A pigeon with a red leg band stands on a closed no hot water complaint and holds a violation.' };

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: 'website', siteName: 'Came Back', url: live, title, description, images: [image] },
  twitter: { card: 'summary_large_image', title, description, images: [image] },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
