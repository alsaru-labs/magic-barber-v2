export interface BarberService {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly category: 'corte' | 'barba' | 'combo';
  readonly description: string;
  readonly durationMinutes: number;
  readonly priceEur: number;
  readonly featured?: boolean;
}

export interface DateOption {
  /** Formato ISO local 'YYYY-MM-DD' */
  readonly fecha: string;
  /** Ej: 'Sáb' */
  readonly weekdayShort: string;
  /** Ej: '12' */
  readonly dayNumber: string;
  /** Ej: 'Dic' */
  readonly monthShort: string;
  /** Ej: 'Sábado, 12 de diciembre' */
  readonly fullLabel: string;
  readonly isToday: boolean;
}

export const BARBER_SHOP_CONFIG = {
  name: 'Magic Barber',
  subtitle: 'Studio & Grooming Club',
  tagline: 'Precisión artesanal, ritual clásico y estética contemporánea.',
  address: 'Calle de Serrano 78, Salamanca · 28006 Madrid',
  scheduleSummary: 'Lunes a Sábado · 10:00 – 20:30 (Domingos cerrado)',
  phoneDisplay: '+34 612 345 678',
  /** Número internacional sin '+' para enlaces directos https://wa.me/ */
  defaultWhatsappNumber: '34612345678',
  timezone: 'Europe/Madrid',
  /** 0 = Domingo cerrado */
  closedWeekdays: [0] as readonly number[],
  /** Horizonte máximo de días abiertos para reserva online */
  bookingHorizonDays: 21,
} as const;

export const BUSINESS_HOURS = {
  openHour: 10,
  closeHour: 20,
  slotIntervalMinutes: 30,
} as const;

/**
 * Catálogo estático tipado en código: consume 0 lecturas de base de datos en Appwrite Cloud.
 */
export const SERVICES_CATALOG: readonly BarberService[] = [
  {
    id: 'corte-signature',
    name: 'Corte Signature',
    shortName: 'Corte',
    category: 'corte',
    description:
      'Diagnóstico de visagismo, degradado o corte clásico a tijera y navaja, lavado revitalizante y styling mate.',
    durationMinutes: 30,
    priceEur: 19,
  },
  {
    id: 'ritual-barba',
    name: 'Ritual de Barba & Toalla Caliente',
    shortName: 'Barba',
    category: 'barba',
    description:
      'Esculpido geométrico a navaja, aromaterapia con toalla caliente, aceites esenciales de cedro y bálsamo calmante.',
    durationMinutes: 30,
    priceEur: 15,
  },
  {
    id: 'combo-magic',
    name: 'Combo Magic (Corte + Barba)',
    shortName: 'Combo',
    category: 'combo',
    description:
      'La experiencia insignia de la casa: Corte Signature personalizado unido al ritual completo de barba con vapor de ozono.',
    durationMinutes: 60,
    priceEur: 30,
    featured: true,
  },
  {
    id: 'ritual-ejecutivo',
    name: 'Combo Ejecutivo & Detox Facial',
    shortName: 'Ejecutivo',
    category: 'combo',
    description:
      'Corte de alta precisión, diseño de barba con toalla caliente, exfoliación facial carbón activo y masaje craneal.',
    durationMinutes: 60,
    priceEur: 38,
  },
] as const;

/**
 * Genera de forma determinista los tramos horarios de 10:00 a 20:00 cada 30 minutos.
 * Resultado: ['10:00', '10:30', ..., '19:30', '20:00'] (21 tramos).
 */
function buildBusinessTimeSlots(): readonly string[] {
  const slots: string[] = [];
  const startMinutes = BUSINESS_HOURS.openHour * 60;
  const endMinutes = BUSINESS_HOURS.closeHour * 60;

  for (
    let totalMinutes = startMinutes;
    totalMinutes <= endMinutes;
    totalMinutes += BUSINESS_HOURS.slotIntervalMinutes
  ) {
    const hours = Math.floor(totalMinutes / 60)
      .toString()
      .padStart(2, '0');
    const minutes = (totalMinutes % 60).toString().padStart(2, '0');
    slots.push(`${hours}:${minutes}`);
  }

  return Object.freeze(slots);
}

export const BUSINESS_TIME_SLOTS: readonly string[] = buildBusinessTimeSlots();

export function getServiceById(serviceId: string): BarberService | undefined {
  return SERVICES_CATALOG.find((service) => service.id === serviceId);
}

export function getServiceByNameOrId(value: string): BarberService | undefined {
  return SERVICES_CATALOG.find(
    (service) => service.id === value || service.name === value
  );
}

/**
 * Obtiene la fecha actual en la zona horaria de la barbería en formato 'YYYY-MM-DD'
 * y los minutos transcurridos del día para deshabilitar horas pasadas.
 */
export function getShopNowParts(referenceDate: Date = new Date()): {
  todayIso: string;
  currentMinutes: number;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BARBER_SHOP_CONFIG.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(referenceDate);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hour = Number.parseInt(getPart('hour'), 10);
  const minute = Number.parseInt(getPart('minute'), 10);

  return {
    todayIso: `${year}-${month}-${day}`,
    currentMinutes: hour * 60 + minute,
  };
}

/**
 * Determina si un tramo horario ('HH:MM') de una fecha ('YYYY-MM-DD') ya ha pasado
 * respecto a la hora local actual de la barbería (con margen de 15 min).
 */
export function isPastTimeSlot(
  fecha: string,
  hora: string,
  referenceDate: Date = new Date()
): boolean {
  const { todayIso, currentMinutes } = getShopNowParts(referenceDate);
  if (fecha < todayIso) return true;
  if (fecha > todayIso) return false;

  const [hStr, mStr] = hora.split(':');
  const slotMinutes =
    Number.parseInt(hStr ?? '0', 10) * 60 + Number.parseInt(mStr ?? '0', 10);

  return slotMinutes <= currentMinutes + 15;
}

/**
 * Genera los próximos días hábiles (excluyendo domingos/días cerrados) para el
 * selector horizontal Mobile-First.
 */
export function generateAvailableDates(
  daysToGenerate: number = BARBER_SHOP_CONFIG.bookingHorizonDays,
  referenceDate: Date = new Date()
): DateOption[] {
  const { todayIso } = getShopNowParts(referenceDate);
  const [startYear, startMonth, startDay] = todayIso
    .split('-')
    .map((n) => Number.parseInt(n, 10));

  const weekdayShortFmt = new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const monthShortFmt = new Intl.DateTimeFormat('es-ES', {
    month: 'short',
    timeZone: 'UTC',
  });
  const fullLabelFmt = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const dates: DateOption[] = [];
  let offset = 0;

  while (dates.length < daysToGenerate && offset < daysToGenerate + 14) {
    const candidate = new Date(
      Date.UTC(startYear, startMonth - 1, startDay + offset, 12, 0, 0)
    );
    offset += 1;

    const weekday = candidate.getUTCDay();
    if (BARBER_SHOP_CONFIG.closedWeekdays.includes(weekday)) {
      continue;
    }

    const yyyy = candidate.getUTCFullYear();
    const mm = String(candidate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(candidate.getUTCDate()).padStart(2, '0');
    const fecha = `${yyyy}-${mm}-${dd}`;

    const rawWeekday = weekdayShortFmt.format(candidate).replace('.', '');
    const rawMonth = monthShortFmt.format(candidate).replace('.', '');
    const rawFull = fullLabelFmt.format(candidate);

    dates.push({
      fecha,
      weekdayShort: rawWeekday.charAt(0).toUpperCase() + rawWeekday.slice(1),
      dayNumber: dd,
      monthShort: rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1),
      fullLabel: rawFull.charAt(0).toUpperCase() + rawFull.slice(1),
      isToday: fecha === todayIso,
    });
  }

  return dates;
}
