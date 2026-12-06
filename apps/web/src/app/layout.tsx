import type { Metadata, Viewport } from 'next';
import { Noto_Sans_JP, Plus_Jakarta_Sans } from 'next/font/google';
import { PersistentAppNavbar } from '@/components/app-navbar';
import { AuthProvider } from '@/components/auth-provider';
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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${plusJakarta.variable} ${notoSansJp.variable}`}>
      <body className="min-h-dvh antialiased">
        <AuthProvider>
          <PersistentAppNavbar />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
