import './globals.css';
import type { Metadata, Viewport } from 'next';
import { ThemeProvider } from '@/components/theme-provider';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from "@vercel/speed-insights/next";
import { TooltipProvider } from '@/components/ui/tooltip';
import { CustomToastProvider } from '@/components/ui/custom-toast';
import { MotionPreferencesProvider } from '@/components/motion-preferences-provider';
import { AnswerFontProvider } from '@/components/answer-font-provider';
import { StorageDurabilityBootstrap } from '@/components/storage-durability-bootstrap';
import { JetBrains_Mono, Source_Serif_4 } from 'next/font/google';

const jetbrainsMono = JetBrains_Mono({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
});

const sourceSerif = Source_Serif_4({
  weight: 'variable',
  subsets: ['latin'],
  variable: '--font-source-serif',
  display: 'swap',
  preload: false,
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  interactiveWidget: 'resizes-content',
};

export const metadata: Metadata = {
  title: 'Paradox',
  description: 'Minimilastic AI chat interface',
  icons: {
    icon: [
      {
        url: '/chaticons/favicon-32.png',
        sizes: '32x32',
        type: 'image/png'
      }
    ],
    shortcut: [
      {
        url: '/chaticons/favicon-32.png',
        type: 'image/png'
      }
    ],
    apple: [
      {
        url: '/chaticons/apple-icon-180.png',
        sizes: '180x180',
        type: 'image/png'
      }
    ]
  }
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=switzer@1&display=swap"
        />
      </head>
      <body className={`${jetbrainsMono.variable} ${sourceSerif.variable} font-sans antialiased`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
        >
          <TooltipProvider>
            <MotionPreferencesProvider>
              <AnswerFontProvider>
                <CustomToastProvider>
                  <StorageDurabilityBootstrap />
                  {children}
                  <Analytics />
                  <SpeedInsights />
                </CustomToastProvider>
              </AnswerFontProvider>
            </MotionPreferencesProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
