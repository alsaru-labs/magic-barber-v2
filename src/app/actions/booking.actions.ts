'use server';

import { revalidateTag, unstable_cache } from 'next/cache';
import { headers } from 'next/headers';
import {
  BARBER_SHOP_CONFIG,
  getServiceById,
  isPastTimeSlot,
} from '@/config/services';
import {
  type ActionResponse,
  type BookingConfirmationDTO,
  type CreateBookingInput,
  CreateBookingSchema,
  extractZodFieldErrors,
  FechaIsoSchema,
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

/**
 * Consulta las horas ocupadas de una fecha ('YYYY-MM-DD') minimizando cuota de Appwrite:
 * - Cacheada con `unstable_cache` por etiqueta dinámica `slots-${fecha}` (TTL 3600s).
 * - Proyección estricta `Query.select(['hora'])` y `Query.limit(50)` con `total: false`.
 */
export async function getBookedSlotsByDate(fecha: string): Promise<string[]> {
  const parsedFecha = FechaIsoSchema.safeParse(fecha);
  if (!parsedFecha.success) {
    return [];
  }

  if (!isAppwriteConfigured()) {
    return [];
  }

  const validFecha = parsedFecha.data;

  const getCachedBookedSlots = unstable_cache(
    async (): Promise<string[]> => {
      const { databases, config } = createAdminClient();

      const response = await databases.listDocuments({
        databaseId: config.databaseId,
        collectionId: config.citasCollectionId,
        queries: [
          Query.equal('fecha', validFecha),
          Query.notEqual('estado', 'cancelada'),
          Query.select(['hora']),
          Query.limit(50),
        ],
        total: false,
      });

      const occupied = response.documents
        .map((doc) =>
          typeof doc.hora === 'string' ? doc.hora.trim() : ''
        )
        .filter((hora) => hora.length > 0);

      return Array.from(new Set(occupied));
    },
    ['booked-slots-by-date', validFecha],
    {
      tags: [`slots-${validFecha}`],
      revalidate: 3600,
    }
  );

  try {
    return await getCachedBookedSlots();
  } catch (error) {
    console.error(
      `[getBookedSlotsByDate] Error consultando slots para ${validFecha}:`,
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

function buildBarberWhatsappConfirmationUrl(params: {
  citaId: string;
  nombreCompleto: string;
  telefonoCliente: string;
  servicioNombre: string;
  precioEur: number;
  duracionMin: number;
  fecha: string;
  hora: string;
}): string {
  const rawPhone =
    process.env.BARBER_PHONE?.trim() ||
    process.env.NEXT_PUBLIC_BARBER_WHATSAPP?.trim() ||
    BARBER_SHOP_CONFIG.defaultWhatsappNumber;

  const sanitizedBarberPhone = rawPhone.replace(/\D/g, '');
  const shortRef = params.citaId.slice(-6).toUpperCase();

  const [yyyy, mm, dd] = params.fecha.split('-');
  const formattedDate = `${dd}/${mm}/${yyyy}`;

  const message = [
    `Hola *${BARBER_SHOP_CONFIG.name}*, quiero confirmar mi reserva:`,
    ``,
    `• *Ref:* #${shortRef}`,
    `• *Cliente:* ${params.nombreCompleto}`,
    `• *Servicio:* ${params.servicioNombre} (${params.precioEur}€ · ${params.duracionMin} min)`,
    `• *Fecha:* ${formattedDate}`,
    `• *Hora:* ${params.hora} h`,
    `• *WhatsApp:* ${params.telefonoCliente}`,
    ``,
    `¡Gracias!`,
  ].join('\n');

  return `https://wa.me/${sanitizedBarberPhone}?text=${encodeURIComponent(
    message
  )}`;
}

/**
 * Crea una reserva pública (0 cuentas de usuario / RGPD) con control de concurrencia
 * atómico mediante índice único `slot_key = "${fecha}_${hora}"` (0 lecturas previas).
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

  const slotKey = buildActiveSlotKey(fecha, hora);

  try {
    const { databases, config } = createAdminClient();

    const createdDoc = await databases.createDocument({
      databaseId: config.databaseId,
      collectionId: config.citasCollectionId,
      documentId: ID.unique(),
      data: {
        nombre,
        apellidos,
        telefono,
        servicio: selectedService.name,
        fecha,
        hora,
        slot_key: slotKey,
        estado: 'pendiente',
      },
    });

    // Invalidación granular exclusiva del día afectado y listado admin
    revalidateTag(`slots-${fecha}`, { expire: 0 });
    revalidateTag('admin-citas', { expire: 0 });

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
        error: `Las ${hora} acaban de ser reservadas por otro cliente hace unos segundos. Elige otra hora disponible.`,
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
