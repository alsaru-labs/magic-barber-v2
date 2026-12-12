import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { BARBER_SHOP_CONFIG } from '@/config/services';
import { LiquidGlassDock } from '@/components/ui/LiquidGlassDock';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: {
    default: `${BARBER_SHOP_CONFIG.name} · Reserva Online en Madrid`,
    template: `%s · ${BARBER_SHOP_CONFIG.name}`,
  },
  description:
    'Reserva tu cita de corte, ritual de barba con toalla caliente o Combo Magic en segundos. Sin registro de cuenta y con confirmación directa por WhatsApp.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} dark`}
    >
      <body className="bg-zinc-950 text-zinc-50 antialiased selection:bg-amber-400 selection:text-zinc-950">
        {/* Malla fija de luz ambiental sutil en tonos ámbar y titanio */}
        <div
          aria-hidden="true"
          className="ambient-light-mesh pointer-events-none fixed inset-0 z-0"
        />

        <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pt-6 page-safe-pb sm:px-6">
          {children}
        </div>

        <LiquidGlassDock />
      </body>
    </html>
  );
}
