'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarCheck2, Scissors, ShieldCheck } from 'lucide-react';

interface DockItem {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly icon: typeof CalendarCheck2;
  readonly matches: (pathname: string) => boolean;
}

const DOCK_ITEMS: readonly DockItem[] = [
  {
    id: 'nav-dock-reservar',
    label: 'Reservar',
    href: '/',
    icon: CalendarCheck2,
    matches: (pathname) => pathname === '/',
  },
  {
    id: 'nav-dock-servicios',
    label: 'Servicios/Info',
    href: '/servicios',
    icon: Scissors,
    matches: (pathname) => pathname.startsWith('/servicios'),
  },
  {
    id: 'nav-dock-barbero',
    label: 'Acceso Barbero',
    href: '/admin/dashboard',
    icon: ShieldCheck,
    matches: (pathname) => pathname.startsWith('/admin'),
  },
] as const;

/**
 * Menú Flotante Inferior estilo Apple Liquid Glass (Patrones 2026/2027).
 * Píldora translúcida multicapa con refracción `backdrop-blur-2xl backdrop-saturate-150`,
 * borde especular interno, cápsula activa con física de resorte y soporte `safe-area-inset-bottom`.
 */
export function LiquidGlassDock() {
  const pathname = usePathname() || '/';

  const resolvedIndex = DOCK_ITEMS.findIndex((item) => item.matches(pathname));
  const activeIndex = resolvedIndex >= 0 ? resolvedIndex : 0;

  return (
    <nav
      id="liquid-glass-bottom-dock"
      aria-label="Navegación principal"
      style={{
        bottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
      }}
      className="fixed bottom-5 inset-x-4 max-w-md mx-auto rounded-full z-50 backdrop-blur-2xl backdrop-saturate-150 bg-zinc-900/60 border border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.3),0_20px_44px_-12px_rgba(0,0,0,0.82)] p-1.5 select-none"
    >
      {/* Reflejo especular superior */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
      />

      <div className="relative grid grid-cols-3 items-center">
        {/* Cápsula activa con transición tipo resorte (spring) */}
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
          }}
          className="spring-capsule pointer-events-none absolute inset-y-0 left-0 w-1/3 rounded-full bg-white/[0.11] border border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_6px_18px_rgba(0,0,0,0.4)]"
        />

        {DOCK_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const isActive = idx === activeIndex;

          return (
            <Link
              key={item.id}
              id={item.id}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-full py-2 px-2 text-center transition-colors duration-200 ${
                isActive
                  ? 'text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200 active:text-zinc-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 transition-transform duration-300 ${
                  isActive
                    ? 'scale-105 text-amber-300'
                    : 'scale-100 text-zinc-400'
                }`}
                strokeWidth={isActive ? 2.2 : 1.8}
              />
              <span className="text-[11px] font-medium leading-tight tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
