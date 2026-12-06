import type { Metadata, Viewport } from 'next';
import { Noto_Sans_JP, Plus_Jakarta_Sans } from 'next/font/google';
import { PersistentAppNavbar } from '@/components/app-navbar';
import { AssistantProvider } from '@/components/assistant/assistant-provider';
import { FloatingMascotChat } from '@/components/assistant/floating-mascot-chat';
import { AuthProvider } from '@/components/auth-provider';
import { ThemeProvider } from '@/components/theme-provider';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
  display: 'swap',
});

const notoSansJp = Noto_Sans_JP({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-noto-jp',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'KotoFlow — Học Tiếng Nhật Chuẩn JLPT N5–N2',
  description:
    'Nền tảng web học tiếng Nhật tích hợp FSRS-5, Japanese NLP (SudachiPy), Shadowing Studio và AI Tutor.',
  robots: {
    index: true,
    follow: true,
    nocache: false,
    googleBot: {
      index: true,
      follow: true,
      noimageindex: true,
    },
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var k='kotoflow-color-scheme',s=localStorage.getItem(k),v=(s==='light'||s==='dark')?s:null,m=document.querySelector('meta[name="color-scheme"]'),r=document.documentElement;if(m)m.setAttribute('content',v||'light dark');if(v){r.dataset.theme=v;}else{delete r.dataset.theme;}var d=v?v==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;r.classList.toggle('dark',d);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${notoSansJp.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light dark" suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <ThemeProvider>
          <AuthProvider>
            <AssistantProvider>
              <PersistentAppNavbar />
              {children}
              <FloatingMascotChat />
            </AssistantProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
