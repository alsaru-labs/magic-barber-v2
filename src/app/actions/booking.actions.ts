'use server';

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { headers } from 'next/headers';
import {
  BARBER_SHOP_CONFIG,
  getServiceById,
  getServiceByNameOrId,
  isPastTimeSlot,
} from '@/config/services';
import {
  getBarberAvailabilityOnDate,
  hasTimeConflictForBarber,
} from '@/lib/availability';
import {
  type ActionResponse,
  type BarberoDTO,
  type BookedIntervalDTO,
  type BookingConfirmationDTO,
  type CreateBookingInput,
  CreateBookingSchema,
  extractZodFieldErrors,
  FechaIsoSchema,
  toBarberoDTO,
  toCitaDTO,
} from '@/lib/schemas/booking.schema';
import {
  AppwriteException,
  buildActiveSlotKey,
  createAdminClient,
  ID,
  isAppwriteConfigured,
  Query,
} from '@/lib/server/appwrite';

const TURNSTILE_VERIFY_ENDPOINT =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Clave secreta oficial de pruebas de Cloudflare (exclusiva para entorno local de desarrollo) */
const CLOUDFLARE_DEV_TEST_SECRET = '1x0000000000000000000000000000000AA';

interface TurnstileVerifyPayload {
  success: boolean;
  'error-codes'?: string[];
}

function mapRowToBookedInterval(
  row: Record<string, unknown>
): BookedIntervalDTO | null {
  const hora = typeof row.hora === 'string' ? row.hora.trim() : '';
  if (!hora) return null;

  const servicio = typeof row.servicio === 'string' ? row.servicio.trim() : '';
  const rawDuracion = Number(row.duracion_min);
  const durationMinutes =
    Number.isFinite(rawDuracion) && rawDuracion >= 15
      ? rawDuracion
      : (getServiceByNameOrId(servicio)?.durationMinutes ?? 30);

  const barberoId =
    typeof row.barbero_id === 'string' && row.barbero_id.trim().length > 0
      ? row.barbero_id.trim()
      : null;

  return {
    hora,
    durationMinutes,
    barberoId,
  };
}

export interface PublicBarbersCatalogDTO {
  readonly barbers: BarberoDTO[];
  readonly hasConfiguredTeam: boolean;
}

/**
 * Obtiene el listado público de barberos cacheado bajo la etiqueta `'barberos'`.
 * Oculta teléfonos, notas internas y cualquier motivo privado (`baja` o `vacaciones`).
 */
export async function getPublicBarbersCatalog(): Promise<PublicBarbersCatalogDTO> {
  if (!isAppwriteConfigured()) {
    return { barbers: [], hasConfiguredTeam: false };
  }

  const getCachedBarbers = unstable_cache(
    async (): Promise<PublicBarbersCatalogDTO> => {
      const { tablesDB, config } = createAdminClient();

      const response = await tablesDB.listRows({
        databaseId: config.databaseId,
        tableId: config.barberosCollectionId,
        queries: [
          Query.select([
            '$id',
            '$createdAt',
            'nombre',
            'especialidad',
            'estado',
            'ausencia_desde',
            'ausencia_hasta',
          ]),
          Query.orderAsc('nombre'),
          Query.limit(50),
        ],
        total: false,
      });

      const hasConfiguredTeam = response.rows.length > 0;

      const barbers = response.rows
        .map((row) => {
          const dto = toBarberoDTO(row as unknown as Record<string, unknown>);
          return {
            ...dto,
            // Normalizamos cualquier ausencia programada para no exponer "baja" frente a "vacaciones" en red
            estado:
              dto.estado === 'activo'
                ? ('activo' as const)
                : ('vacaciones' as const),
            telefono: '',
            notaAusencia: '',
          };
        })
        .filter((dto) => {
          // Si está ausente indefinidamente (sin rango de fechas), ni siquiera viaja al cliente
          if (
            dto.estado !== 'activo' &&
            !dto.ausenciaDesde &&
            !dto.ausenciaHasta
          ) {
            return false;
          }
          return true;
        });

      return {
        barbers,
        hasConfiguredTeam,
      };
    },
    ['public-barbers-catalog-v2'],
    {
      tags: ['barberos'],
      revalidate: 3600,
    }
  );

  try {
    return await getCachedBarbers();
  } catch (error) {
    console.error('[getPublicBarbersCatalog] Error consultando barberos:', error);
    return { barbers: [], hasConfiguredTeam: false };
  }
}

/**
 * Consulta todos los intervalos ocupados de una fecha ('YYYY-MM-DD') con su barbero y duración:
 * - Cacheada con `unstable_cache` por etiqueta dinámica `slots-${fecha}` (TTL 3600s).
 * - Permite cambiar de barbero o servicio en el cliente en 0 ms y con 0 lecturas extra.
 */
export async function getDayBookedIntervals(
  fecha: string
): Promise<BookedIntervalDTO[]> {
  const parsedFecha = FechaIsoSchema.safeParse(fecha);
  if (!parsedFecha.success) {
    return [];
  }

  if (!isAppwriteConfigured()) {
    return [];
  }

  const validFecha = parsedFecha.data;

  const getCachedIntervals = unstable_cache(
    async (): Promise<BookedIntervalDTO[]> => {
      const { tablesDB, config } = createAdminClient();

      const response = await tablesDB.listRows({
        databaseId: config.databaseId,
        tableId: config.citasCollectionId,
        queries: [
          Query.equal('fecha', validFecha),
          Query.notEqual('estado', 'cancelada'),
          Query.select(['hora', 'servicio', 'barbero_id', 'duracion_min']),
          Query.limit(200),
        ],
        total: false,
      });

      return response.rows
        .map((row) =>
          mapRowToBookedInterval(row as unknown as Record<string, unknown>)
        )
        .filter((item): item is BookedIntervalDTO => item !== null);
    },
    ['booked-intervals-by-date', validFecha],
    {
      tags: [`slots-${validFecha}`],
      revalidate: 3600,
    }
  );

  try {
    return await getCachedIntervals();
  } catch (error) {
    console.error(
      `[getDayBookedIntervals] Error consultando slots para ${validFecha}:`,
      error
    );
    return [];
  }
}

/**
 * Verifica en el servidor el token de Cloudflare Turnstile antes de consumir
 * una sola lectura o escritura en Appwrite Cloud.
 */
async function verifyTurnstileToken(
  token: string,
  remoteIp?: string
): Promise<boolean> {
  const configuredSecret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const secret =
    configuredSecret ||
    (process.env.NODE_ENV !== 'production'
      ? CLOUDFLARE_DEV_TEST_SECRET
      : undefined);

  if (!secret) {
    console.error(
      '[Turnstile] Falta TURNSTILE_SECRET_KEY en entorno de producción.'
    );
    return false;
  }

  try {
    const formData = new URLSearchParams();
    formData.set('secret', secret);
    formData.set('response', token);
    if (remoteIp) {
      formData.set('remoteip', remoteIp);
    }

    const res = await fetch(TURNSTILE_VERIFY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
      cache: 'no-store',
    });

    if (!res.ok) {
      return false;
    }

    const payload = (await res.json()) as TurnstileVerifyPayload;
    return Boolean(payload.success);
  } catch (error) {
    console.error('[Turnstile] Error de red validando token:', error);
    return false;
  }
}

function normalizeInternationalPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 9 && /^[6789]/.test(digits)) {
    return `34${digits}`;
  }
  return digits;
}

function buildBarberWhatsappConfirmationUrl(params: {
  citaId: string;
  nombreCompleto: string;
  telefonoCliente: string;
  servicioNombre: string;
  precioEur: number;
  duracionMin: number;
  fecha: string;
  hora: string;
  barberoNombre: string | null;
  barberoTelefono: string | null;
}): string {
  const rawPhone =
    params.barberoTelefono?.trim() ||
    process.env.BARBER_PHONE?.trim() ||
    process.env.NEXT_PUBLIC_BARBER_WHATSAPP?.trim() ||
    BARBER_SHOP_CONFIG.defaultWhatsappNumber;

  const sanitizedBarberPhone = normalizeInternationalPhone(rawPhone);
  const shortRef = params.citaId.slice(-6).toUpperCase();

  const [yyyy, mm, dd] = params.fecha.split('-');
  const formattedDate = `${dd}/${mm}/${yyyy}`;

  const lines = [
    `Hola *${BARBER_SHOP_CONFIG.name}*, quiero confirmar mi reserva:`,
    ``,
    `• *Ref:* #${shortRef}`,
    `• *Cliente:* ${params.nombreCompleto}`,
    `• *Servicio:* ${params.servicioNombre} (${params.precioEur}€ · ${params.duracionMin} min)`,
  ];

  if (params.barberoNombre) {
    lines.push(`• *Barbero:* ${params.barberoNombre}`);
  }

  lines.push(
    `• *Fecha:* ${formattedDate}`,
    `• *Hora:* ${params.hora} h`,
    `• *WhatsApp:* ${params.telefonoCliente}`,
    ``,
    `¡Gracias!`
  );

  return `https://wa.me/${sanitizedBarberPhone}?text=${encodeURIComponent(
    lines.join('\n')
  )}`;
}

/**
 * Crea una reserva pública (0 cuentas de usuario / RGPD) verificando:
 * 1) Disponibilidad laboral del barbero en `fecha` (ni vacaciones ni baja).
 * 2) Ausencia de solapamiento horario con otras citas del barbero según duración del servicio.
 * 3) Índice único atómico `slot_key = "${barberoId}_${fecha}_${hora}"` contra condiciones de carrera.
 */
export async function createBookingAction(
  rawInput: CreateBookingInput
): Promise<ActionResponse<BookingConfirmationDTO>> {
  const parsed = CreateBookingSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Por favor, revisa los datos introducidos en el formulario.',
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    };
  }

  const {
    nombre,
    apellidos,
    telefono,
    servicioId,
    barberoId,
    fecha,
    hora,
    turnstileToken,
  } = parsed.data;

  if (isPastTimeSlot(fecha, hora)) {
    return {
      ok: false,
      code: 'SLOT_TAKEN',
      error:
        'Ese tramo horario ya no está disponible para hoy. Selecciona una hora posterior.',
    };
  }

  const requestHeaders = await headers();
  const clientIp =
    requestHeaders.get('cf-connecting-ip') ??
    requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim();

  const isHuman = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!isHuman) {
    return {
      ok: false,
      code: 'TURNSTILE_FAILED',
      error:
        'La verificación anti-bots ha expirado o fallado. Vuelve a validarla para continuar.',
    };
  }

  const selectedService = getServiceById(servicioId);
  if (!selectedService) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'El servicio seleccionado no es válido.',
    };
  }

  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error:
        'Servicio de base de datos pendiente de configurar variables APPWRITE_* en el servidor.',
    };
  }

  try {
    const { tablesDB, config } = createAdminClient();

    // Consultamos barberos actuales y citas activas del día en paralelo para validar estado y solapamientos
    const [barbersResponse, dayCitasResponse] = await Promise.all([
      tablesDB.listRows({
        databaseId: config.databaseId,
        tableId: config.barberosCollectionId,
        queries: [
          Query.select([
            '$id',
            '$createdAt',
            'nombre',
            'especialidad',
            'telefono',
            'estado',
            'ausencia_desde',
            'ausencia_hasta',
          ]),
          Query.limit(50),
        ],
        total: false,
      }),
      tablesDB.listRows({
        databaseId: config.databaseId,
        tableId: config.citasCollectionId,
        queries: [
          Query.equal('fecha', fecha),
          Query.notEqual('estado', 'cancelada'),
          Query.select(['hora', 'servicio', 'barbero_id', 'duracion_min']),
          Query.limit(200),
        ],
        total: false,
      }),
    ]);

    const allBarbers = barbersResponse.rows.map((row) =>
      toBarberoDTO(row as unknown as Record<string, unknown>)
    );

    let chosenBarber: BarberoDTO | null = null;

    if (allBarbers.length > 0) {
      if (!barberoId) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Selecciona un barbero disponible para tu cita.',
          fieldErrors: {
            barberoId: 'Selecciona un barbero',
          },
        };
      }

      chosenBarber = allBarbers.find((b) => b.id === barberoId) ?? null;

      if (!chosenBarber) {
        revalidateTag('barberos', { expire: 0 });
        return {
          ok: false,
          code: 'BARBER_UNAVAILABLE',
          error:
            'El barbero seleccionado ya no está disponible. Por favor, elige otro profesional.',
        };
      }

      const barberAvailability = getBarberAvailabilityOnDate(
        chosenBarber,
        fecha
      );
      if (!barberAvailability.available) {
        revalidateTag('barberos', { expire: 0 });
        return {
          ok: false,
          code: 'BARBER_UNAVAILABLE',
          error: `${chosenBarber.nombre} no está disponible en la fecha seleccionada. Elige otro barbero u otro día.`,
        };
      }
    }

    const dayBookings: BookedIntervalDTO[] = dayCitasResponse.rows
      .map((row) =>
        mapRowToBookedInterval(row as unknown as Record<string, unknown>)
      )
      .filter((item): item is BookedIntervalDTO => item !== null);

    const hasConflict = hasTimeConflictForBarber({
      hora,
      serviceDurationMinutes: selectedService.durationMinutes,
      barberoId: chosenBarber?.id ?? null,
      dayBookings,
      totalBarbersCount: allBarbers.length,
    });

    if (hasConflict) {
      revalidateTag(`slots-${fecha}`, { expire: 0 });
      return {
        ok: false,
        code: 'SLOT_TAKEN',
        error: chosenBarber
          ? `${chosenBarber.nombre} ya tiene una cita en ese tramo horario. Selecciona otra hora o profesional.`
          : `Las ${hora} ya no están disponibles para la duración de este servicio. Elige otra hora.`,
      };
    }

    const slotKey = buildActiveSlotKey(fecha, hora, chosenBarber?.id ?? null);

    const createdDoc = await tablesDB.createRow({
      databaseId: config.databaseId,
      tableId: config.citasCollectionId,
      rowId: ID.unique(),
      data: {
        nombre,
        apellidos,
        telefono,
        servicio: selectedService.name,
        fecha,
        hora,
        slot_key: slotKey,
        estado: 'pendiente',
        barbero_id: chosenBarber?.id ?? null,
        barbero_nombre: chosenBarber?.nombre ?? null,
        duracion_min: selectedService.durationMinutes,
      },
    });

    // Invalidación granular exclusiva del día afectado y listado admin
    revalidateTag(`slots-${fecha}`, { expire: 0 });
    revalidateTag('admin-citas', { expire: 0 });
    revalidatePath('/');
    revalidatePath('/admin/dashboard');

    const cita = toCitaDTO(createdDoc as unknown as Record<string, unknown>);
    const whatsappUrl = buildBarberWhatsappConfirmationUrl({
      citaId: cita.id,
      nombreCompleto: `${cita.nombre} ${cita.apellidos}`,
      telefonoCliente: cita.telefono,
      servicioNombre: selectedService.name,
      precioEur: selectedService.priceEur,
      duracionMin: selectedService.durationMinutes,
      fecha: cita.fecha,
      hora: cita.hora,
      barberoNombre: cita.barberoNombre,
      barberoTelefono: chosenBarber?.telefono ?? null,
    });

    return {
      ok: true,
      data: {
        cita,
        whatsappUrl,
      },
    };
  } catch (error) {
    if (
      error instanceof AppwriteException &&
      (error.code === 409 ||
        error.type === 'document_already_exists' ||
        error.type === 'row_already_exists')
    ) {
      // Refrescamos únicamente la caché del día afectado para que la grilla se actualice al instante
      revalidateTag(`slots-${fecha}`, { expire: 0 });

      return {
        ok: false,
        code: 'SLOT_TAKEN',
        error: `Las ${hora} acaban de ser reservadas por otro cliente hace unos segundos. Elige otra hora o barbero disponible.`,
      };
    }

    console.error('[createBookingAction] Error inesperado en Appwrite:', error);

    return {
      ok: false,
      code: 'SERVER_ERROR',
      error:
        'No hemos podido registrar tu reserva en este momento. Por favor, inténtalo de nuevo en unos segundos.',
    };
  }
}
