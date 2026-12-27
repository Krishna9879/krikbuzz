import './globals.css';

export const viewport = {
  themeColor: '#070d1f',
};

export const metadata = {
  title: 'Krikbuzz Live — Real-Time Cricket Match Centre',
  description: 'Ball-by-ball live cricket scoreboard, predictions, fan chat, and grounded AI match Q&A.',
  manifest: '/manifest.json',
  openGraph: {
    title: 'Krikbuzz Live',
    description: 'Real-time cricket match centre with live ball-by-ball feed, predictions, and AI commentary.',
    type: 'website',
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
