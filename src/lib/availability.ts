import {
  BUSINESS_HOURS,
  BUSINESS_TIME_SLOTS,
  isPastTimeSlot,
} from '@/config/services';
import type {
  BarberoDTO,
  BookedIntervalDTO,
} from '@/lib/schemas/booking.schema';

export interface BarberDateAvailability {
  readonly available: boolean;
  readonly badgeShort: string | null;
  readonly reasonLabel: string | null;
}

export function parseHoraToMinutes(hora: string): number {
  const [hStr, mStr] = hora.split(':');
  return (
    Number.parseInt(hStr ?? '0', 10) * 60 +
    Number.parseInt(mStr ?? '0', 10)
  );
}

export function formatShortDayMonth(fechaIso: string): string {
  const [, mm, dd] = fechaIso.split('-');
  if (!mm || !dd) return fechaIso;
  return `${dd}/${mm}`;
}

export function getBarberInitials(nombre: string): string {
  const parts = nombre
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) return 'MB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

/**
 * Evalúa si un barbero está disponible en una fecha concreta ('YYYY-MM-DD')
 * considerando su estado ('activo' | 'vacaciones' | 'baja') y su rango opcional
 * de fechas (`ausenciaDesde` .. `ausenciaHasta`).
 */
export function getBarberAvailabilityOnDate(
  barber: Pick<
    BarberoDTO,
    'estado' | 'ausenciaDesde' | 'ausenciaHasta' | 'notaAusencia'
  >,
  fecha: string
): BarberDateAvailability {
  if (barber.estado === 'activo') {
    return {
      available: true,
      badgeShort: null,
      reasonLabel: null,
    };
  }

  const baseLabel =
    barber.estado === 'vacaciones' ? 'De vacaciones' : 'De baja';
  const badgeShort =
    barber.estado === 'vacaciones' ? 'Vacaciones' : 'De baja';

  const desde = barber.ausenciaDesde?.trim() || null;
  const hasta = barber.ausenciaHasta?.trim() || null;

  let isAbsentOnDate = false;
  let rangeSuffix = '';

  if (!desde && !hasta) {
    isAbsentOnDate = true;
  } else if (desde && hasta) {
    isAbsentOnDate = fecha >= desde && fecha <= hasta;
    rangeSuffix = ` (${formatShortDayMonth(desde)} – ${formatShortDayMonth(hasta)})`;
  } else if (desde && !hasta) {
    isAbsentOnDate = fecha >= desde;
    rangeSuffix = ` (desde ${formatShortDayMonth(desde)})`;
  } else if (!desde && hasta) {
    isAbsentOnDate = fecha <= hasta;
    rangeSuffix = ` (hasta ${formatShortDayMonth(hasta)})`;
  }

  if (!isAbsentOnDate) {
    return {
      available: true,
      badgeShort: null,
      reasonLabel: null,
    };
  }

  return {
    available: false,
    badgeShort,
    reasonLabel: `${baseLabel}${rangeSuffix}`,
  };
}

/**
 * Determina si un tramo horario `hora` para un servicio de `serviceDurationMinutes`
 * entra en conflicto con otra cita existente del mismo barbero o rebasa la hora de cierre (20:30).
 */
export function hasTimeConflictForBarber(params: {
  hora: string;
  serviceDurationMinutes: number;
  barberoId: string | null;
  dayBookings: readonly BookedIntervalDTO[];
  totalBarbersCount: number;
}): boolean {
  const {
    hora,
    serviceDurationMinutes,
    barberoId,
    dayBookings,
    totalBarbersCount,
  } = params;

  const candStart = parseHoraToMinutes(hora);
  const candEnd = candStart + serviceDurationMinutes;

  // La barbería cierra 30 min después del último inicio de cita (20:00 + 30 = 20:30)
  const shopCloseMinutes =
    BUSINESS_HOURS.closeHour * 60 + BUSINESS_HOURS.slotIntervalMinutes;
  if (candEnd > shopCloseMinutes) {
    return true;
  }

  const relevantBookings = dayBookings.filter((booking) => {
    if (!barberoId) {
      return true;
    }
    if (booking.barberoId === barberoId) {
      return true;
    }
    // Si solo hay 1 barbero en la barbería, respetamos citas previas sin barbero asignado
    if (totalBarbersCount <= 1 && !booking.barberoId) {
      return true;
    }
    return false;
  });

  return relevantBookings.some((booking) => {
    const existingStart = parseHoraToMinutes(booking.hora);
    const existingEnd = existingStart + (booking.durationMinutes || 30);
    return candStart < existingEnd && existingStart < candEnd;
  });
}

/**
 * Devuelve la lista de horas ('HH:MM') libres para un barbero, fecha y duración de servicio.
 */
export function getAvailableSlotsForBarber(params: {
  fecha: string;
  serviceDurationMinutes: number;
  barbero: BarberoDTO | null;
  dayBookings: readonly BookedIntervalDTO[];
  totalBarbersCount: number;
  referenceDate?: Date;
}): string[] {
  const {
    fecha,
    serviceDurationMinutes,
    barbero,
    dayBookings,
    totalBarbersCount,
    referenceDate,
  } = params;

  if (barbero && !getBarberAvailabilityOnDate(barbero, fecha).available) {
    return [];
  }

  return BUSINESS_TIME_SLOTS.filter((hora) => {
    if (isPastTimeSlot(fecha, hora, referenceDate)) {
      return false;
    }

    return !hasTimeConflictForBarber({
      hora,
      serviceDurationMinutes,
      barberoId: barbero?.id ?? null,
      dayBookings,
      totalBarbersCount,
    });
  });
}

/**
 * Comprueba si un barbero concreto puede atender una cita en `(fecha, hora)`
 * verificando simultáneamente:
 * 1) Que no esté de vacaciones ni de baja en esa fecha.
 * 2) Que la hora no haya pasado.
 * 3) Que no tenga otra cita que se solape con `serviceDurationMinutes` ni supere el cierre.
 */
export function isBarberAvailableAtDateTime(params: {
  barbero: BarberoDTO;
  fecha: string;
  hora: string;
  serviceDurationMinutes: number;
  dayBookings: readonly BookedIntervalDTO[];
  totalBarbersCount: number;
  referenceDate?: Date;
}): boolean {
  const {
    barbero,
    fecha,
    hora,
    serviceDurationMinutes,
    dayBookings,
    totalBarbersCount,
    referenceDate,
  } = params;

  if (!getBarberAvailabilityOnDate(barbero, fecha).available) {
    return false;
  }

  if (isPastTimeSlot(fecha, hora, referenceDate)) {
    return false;
  }

  return !hasTimeConflictForBarber({
    hora,
    serviceDurationMinutes,
    barberoId: barbero.id,
    dayBookings,
    totalBarbersCount,
  });
}

/**
 * Devuelve las horas del día en las que existe AL MENOS un barbero disponible
 * (activo, sin vacaciones/baja ese día y sin otra cita solapada).
 * Si aún no hay barberos dados de alta, calcula sobre la disponibilidad general del local.
 */
export function getTeamAvailableSlotsForDate(params: {
  fecha: string;
  serviceDurationMinutes: number;
  barbers: readonly BarberoDTO[];
  dayBookings: readonly BookedIntervalDTO[];
  hasConfiguredTeam?: boolean;
  referenceDate?: Date;
}): string[] {
  const {
    fecha,
    serviceDurationMinutes,
    barbers,
    dayBookings,
    hasConfiguredTeam = barbers.length > 0,
    referenceDate,
  } = params;

  if (!hasConfiguredTeam && barbers.length === 0) {
    return getAvailableSlotsForBarber({
      fecha,
      serviceDurationMinutes,
      barbero: null,
      dayBookings,
      totalBarbersCount: 0,
      referenceDate,
    });
  }

  if (barbers.length === 0) {
    return [];
  }

  return BUSINESS_TIME_SLOTS.filter((hora) =>
    barbers.some((barbero) =>
      isBarberAvailableAtDateTime({
        barbero,
        fecha,
        hora,
        serviceDurationMinutes,
        dayBookings,
        totalBarbersCount: barbers.length,
        referenceDate,
      })
    )
  );
}
