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

const DESIGN_INIT_SCRIPT = `try{var r=document.documentElement,s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=s;}var a=localStorage.getItem("pulse:accent");var c={emerald:["#10b981","#0ea5e9"],violet:["#8b5cf6","#d946ef"],amber:["#f59e0b","#f97316"],rose:["#f43f5e","#ec4899"],slate:["#52525b","#a1a1aa"]};if(a&&c[a]){r.setAttribute("data-accent",a);var l=document.createElement("link");l.rel="icon";l.type="image/svg+xml";l.setAttribute("data-pulse-favicon","1");l.href="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none"><defs><linearGradient id="g" x1="36" y1="256" x2="476" y2="256" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="'+c[a][0]+'"/><stop offset="100%" stop-color="'+c[a][1]+'"/></linearGradient></defs><path d="M44 266 H134 L184 116 L248 396 L314 168 L358 266 H468" stroke="url(#g)" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/></svg>');document.head.appendChild(l);}var t=localStorage.getItem("pulse:bg-tint");if(t!==null){var tn=Number(t);if(Number.isFinite(tn)&&tn>=0&&tn<=100)r.style.setProperty("--bg-tint",String(Math.round(tn)));}var sf=localStorage.getItem("pulse:surface");if(sf==="glass"||sf==="sharp")r.setAttribute("data-surface",sf);var d=localStorage.getItem("pulse:density");if(d==="compact")r.setAttribute("data-density",d);var rd=localStorage.getItem("pulse:radius");if(rd==="sharp"||rd==="soft")r.setAttribute("data-radius",rd);}catch(e){}`;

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
