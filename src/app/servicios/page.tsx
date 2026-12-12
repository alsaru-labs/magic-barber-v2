import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowUpRight,
  Clock,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  BARBER_SHOP_CONFIG,
  SERVICES_CATALOG,
} from '@/config/services';

export const metadata: Metadata = {
  title: 'Servicios y Estudio',
  description:
    'Consulta nuestra carta de cortes clásicos, degradados a navaja, ritual de barba con toalla caliente, precios y horario en Madrid.',
};

export default function ServiciosInfoPage() {
  const whatsappDirectUrl = `https://wa.me/${BARBER_SHOP_CONFIG.defaultWhatsappNumber}`;

  return (
    <main className="flex flex-1 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-amber-300/90">
          Carta & Estudio
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
          Servicios y tarifas
        </h1>
        <p className="text-sm leading-relaxed text-zinc-400">
          Trabajamos exclusivamente con cita previa en tramos dedicados para
          garantizar puntualidad absoluta y atención personalizada.
        </p>
      </header>

      {/* Catálogo estático (0 lecturas de base de datos en Appwrite) */}
      <section aria-label="Lista de servicios" className="flex flex-col gap-3">
        {SERVICES_CATALOG.map((service) => (
          <article
            key={service.id}
            className={`flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5 ${
              service.featured ? 'liquid-glass' : 'matte-panel'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-zinc-50">
                    {service.name}
                  </h2>
                  {service.featured && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-300/30 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                      <Sparkles className="h-2.5 w-2.5" />
                      Favorito
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-zinc-300">
                  {service.description}
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className="text-lg font-semibold text-zinc-50">
                  {service.priceEur} €
                </p>
                <p className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3" />
                  {service.durationMinutes} min
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Link
                id={`link-book-${service.id}`}
                href={`/?servicio=${service.id}`}
                className={
                  service.featured
                    ? 'liquid-glass-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold'
                    : 'inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/90 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:border-amber-400/60 hover:text-amber-200'
                }
              >
                <span>Reservar este ritual</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </article>
        ))}
      </section>

      {/* Información del Estudio y Política de Puntualidad */}
      <section
        aria-labelledby="studio-info-heading"
        className="matte-panel flex flex-col gap-4 rounded-2xl p-5"
      >
        <h2
          id="studio-info-heading"
          className="text-sm font-semibold tracking-tight text-zinc-100"
        >
          Información del estudio
        </h2>

        <div className="flex flex-col gap-3 text-xs text-zinc-300">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-zinc-100">Ubicación</p>
              <p className="mt-0.5 text-zinc-400">
                {BARBER_SHOP_CONFIG.address}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-zinc-100">Horario de apertura</p>
              <p className="mt-0.5 text-zinc-400">
                {BARBER_SHOP_CONFIG.scheduleSummary}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-zinc-100">
                Reserva sin cuenta & cancelación flexible
              </p>
              <p className="mt-0.5 text-zinc-400">
                Si no puedes acudir, avísanos por WhatsApp con al menos 2 horas
                de antelación para liberar tu tramo a otro cliente.
              </p>
            </div>
          </div>
        </div>

        <a
          id="btn-direct-whatsapp-inquiry"
          href={whatsappDirectUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-zinc-50"
        >
          <MessageCircle className="h-4 w-4 text-emerald-400" />
          <span>Consultar dudas por WhatsApp ({BARBER_SHOP_CONFIG.phoneDisplay})</span>
        </a>
      </section>
    </main>
  );
}
