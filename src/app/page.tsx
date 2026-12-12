import { MapPin, Scissors } from 'lucide-react';
import { getBookedSlotsByDate } from '@/app/actions/booking.actions';
import { BookingWizard } from '@/components/booking/BookingWizard';
import {
  BARBER_SHOP_CONFIG,
  generateAvailableDates,
} from '@/config/services';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Promise<{ servicio?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const availableDates = generateAvailableDates();
  const initialFecha = availableDates[0]?.fecha ?? '';
  const initialBookedSlots = initialFecha
    ? await getBookedSlotsByDate(initialFecha)
    : [];

  return (
    <main className="flex flex-1 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-amber-300/90">
            <Scissors className="h-3.5 w-3.5" />
            {BARBER_SHOP_CONFIG.subtitle}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
            <MapPin className="h-3.5 w-3.5 text-zinc-500" />
            Madrid
          </span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
          {BARBER_SHOP_CONFIG.name}
        </h1>
        <p className="text-sm leading-relaxed text-zinc-400">
          {BARBER_SHOP_CONFIG.tagline} Reserva tu cita en tres toques, sin
          contraseñas ni esperas.
        </p>
      </header>

      <BookingWizard
        availableDates={availableDates}
        initialFecha={initialFecha}
        initialBookedSlots={initialBookedSlots}
        preselectedServiceId={params.servicio}
      />
    </main>
  );
}
