import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  applicationName: 'Pulse',
  title: {
    default: 'Pulse — Personal Ops & SEO Dashboard',
    template: '%s · Pulse',
  },
  description:
    'Lightweight self-hosted operations, multi-Coolify infrastructure, UptimeRobot, and Google Search Console dashboard.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    title: 'Pulse',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: {
    telephone: false,
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f4f5' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const DESIGN_INIT_SCRIPT = `try{var r=document.documentElement,s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=s;}var a=localStorage.getItem("pulse:accent");if(a==="emerald"||a==="violet"||a==="amber"||a==="rose"||a==="slate")r.setAttribute("data-accent",a);var sf=localStorage.getItem("pulse:surface");if(sf==="glass"||sf==="sharp")r.setAttribute("data-surface",sf);var d=localStorage.getItem("pulse:density");if(d==="compact")r.setAttribute("data-density",d);var rd=localStorage.getItem("pulse:radius");if(rd==="sharp"||rd==="soft")r.setAttribute("data-radius",rd);}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{ __html: DESIGN_INIT_SCRIPT }}
        />
      </head>
      <body className="min-h-dvh bg-canvas font-sans text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
