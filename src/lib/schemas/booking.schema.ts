import { z } from 'zod';
import {
  BARBER_SHOP_CONFIG,
  BUSINESS_TIME_SLOTS,
  getServiceByNameOrId,
  SERVICES_CATALOG,
} from '@/config/services';

export const CitaEstadoSchema = z.enum([
  'pendiente',
  'confirmada',
  'cancelada',
]);

export type CitaEstado = z.infer<typeof CitaEstadoSchema>;

export const BarberoEstadoSchema = z.enum([
  'activo',
  'vacaciones',
  'baja',
]);

export type BarberoEstado = z.infer<typeof BarberoEstadoSchema>;

export const AppwriteRowIdSchema = z
  .string()
  .trim()
  .min(1, 'Identificador requerido')
  .max(36, 'Identificador demasiado largo')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Identificador no válido');

export const FechaIsoSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Selecciona una fecha válida (YYYY-MM-DD)')
  .refine((value) => {
    const [y, m, d] = value.split('-').map((n) => Number.parseInt(n, 10));
    const parsed = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getUTCFullYear() === y &&
      parsed.getUTCMonth() === m - 1 &&
      parsed.getUTCDate() === d
    );
  }, 'La fecha indicada no existe en el calendario');

export const OpenShopFechaSchema = FechaIsoSchema.refine((value) => {
  const [y, m, d] = value.split('-').map((n) => Number.parseInt(n, 10));
  const weekday = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return !BARBER_SHOP_CONFIG.closedWeekdays.includes(weekday);
}, 'La barbería permanece cerrada en el día seleccionado');

export const HoraSlotSchema = z
  .string()
  .trim()
  .regex(/^\d{2}:\d{2}$/, 'Formato de hora no válido (HH:MM)')
  .refine(
    (hora) => BUSINESS_TIME_SLOTS.includes(hora),
    'La hora seleccionada está fuera del horario comercial (10:00 - 20:00)'
  );

export const TelefonoWhatsappSchema = z
  .string()
  .trim()
  .min(9, 'Introduce un teléfono móvil válido')
  .max(25, 'El teléfono no puede superar 25 caracteres')
  .regex(
    /^[+\d][\d\s()-]{7,24}$/,
    'Usa solo dígitos y prefijo opcional (ej. +34 612 345 678)'
  )
  .refine((val) => {
    const digitsCount = val.replace(/\D/g, '').length;
    return digitsCount >= 9 && digitsCount <= 15;
  }, 'El número de WhatsApp debe contener entre 9 y 15 dígitos');

export const CreateBookingSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, 'Introduce tu nombre (mínimo 2 caracteres)')
    .max(80, 'El nombre no puede superar 80 caracteres'),
  apellidos: z
    .string()
    .trim()
    .min(2, 'Introduce tus apellidos (mínimo 2 caracteres)')
    .max(100, 'Los apellidos no pueden superar 100 caracteres'),
  telefono: TelefonoWhatsappSchema,
  servicioId: z
    .string()
    .trim()
    .min(1, 'Selecciona un servicio')
    .refine(
      (id) => SERVICES_CATALOG.some((service) => service.id === id),
      'El servicio seleccionado no existe en el catálogo'
    ),
  barberoId: z
    .string()
    .trim()
    .max(36, 'Barbero seleccionado no válido')
    .refine(
      (val) => !val || /^[a-zA-Z0-9._-]+$/.test(val),
      'Identificador de barbero no válido'
    )
    .optional()
    .default(''),
  fecha: OpenShopFechaSchema,
  hora: HoraSlotSchema,
  turnstileToken: z
    .string()
    .trim()
    .min(1, 'Completa la verificación de seguridad anti-bots'),
});

export type CreateBookingInput = z.input<typeof CreateBookingSchema>;

export const CreateBarberoSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, 'Introduce el nombre del barbero (mínimo 2 caracteres)')
    .max(80, 'El nombre no puede superar 80 caracteres'),
  especialidad: z
    .string()
    .trim()
    .max(100, 'La especialidad no puede superar 100 caracteres')
    .optional()
    .default(''),
  telefono: z
    .string()
    .trim()
    .max(25, 'El teléfono no puede superar 25 caracteres')
    .optional()
    .default('')
    .refine(
      (val) => !val || TelefonoWhatsappSchema.safeParse(val).success,
      'Introduce un WhatsApp válido (ej. +34 612 345 678) o déjalo vacío'
    ),
});

export type CreateBarberoInput = z.input<typeof CreateBarberoSchema>;

export const UpdateBarberoStatusSchema = z
  .object({
    barberoId: AppwriteRowIdSchema,
    estado: BarberoEstadoSchema,
    ausenciaDesde: z
      .string()
      .trim()
      .optional()
      .default('')
      .refine(
        (val) => !val || FechaIsoSchema.safeParse(val).success,
        'Fecha de inicio no válida (YYYY-MM-DD)'
      ),
    ausenciaHasta: z
      .string()
      .trim()
      .optional()
      .default('')
      .refine(
        (val) => !val || FechaIsoSchema.safeParse(val).success,
        'Fecha de fin no válida (YYYY-MM-DD)'
      ),
    notaAusencia: z
      .string()
      .trim()
      .max(120, 'El motivo no puede superar 120 caracteres')
      .optional()
      .default(''),
  })
  .refine(
    (data) => {
      if (data.ausenciaDesde && data.ausenciaHasta) {
        return data.ausenciaDesde <= data.ausenciaHasta;
      }
      return true;
    },
    {
      message: 'La fecha de inicio no puede ser posterior a la de fin',
      path: ['ausenciaHasta'],
    }
  );

export type UpdateBarberoStatusInput = z.input<
  typeof UpdateBarberoStatusSchema
>;

export const DeleteBarberoSchema = z.object({
  barberoId: AppwriteRowIdSchema,
});

export type DeleteBarberoInput = z.infer<typeof DeleteBarberoSchema>;

export const AdminLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(5, 'Introduce tu correo electrónico')
    .max(160, 'Correo demasiado largo')
    .regex(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      'Introduce un correo electrónico válido'
    ),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(256, 'Contraseña demasiado larga'),
});

export type AdminLoginInput = z.infer<typeof AdminLoginSchema>;

export const AdminBookingsFilterSchema = z.object({
  fecha: FechaIsoSchema.optional(),
  mode: z.enum(['day', 'week', 'all']).default('day'),
  barberoId: AppwriteRowIdSchema.optional(),
  lastId: AppwriteRowIdSchema.optional(),
});

export type AdminBookingsFilterInput = z.infer<
  typeof AdminBookingsFilterSchema
>;

export const UpdateBookingStatusSchema = z.object({
  citaId: AppwriteRowIdSchema,
  estado: z.enum(['confirmada', 'cancelada']),
});

export type UpdateBookingStatusInput = z.infer<
  typeof UpdateBookingStatusSchema
>;

export interface BarberoDTO {
  readonly id: string;
  readonly nombre: string;
  readonly especialidad: string;
  readonly telefono: string;
  readonly estado: BarberoEstado;
  readonly ausenciaDesde: string | null;
  readonly ausenciaHasta: string | null;
  readonly notaAusencia: string;
  readonly createdAt: string;
}

/**
 * Intervalo reservado de un día para calcular en cliente y servidor qué tramos
 * quedan bloqueados por barbero y por duración del servicio elegido.
 */
export interface BookedIntervalDTO {
  readonly hora: string;
  readonly durationMinutes: number;
  readonly barberoId: string | null;
}

/**
 * DTO limpio desacoplado de metadatos internos ($permissions, $databaseId, $collectionId)
 * de Appwrite para no filtrar estructura interna al cliente.
 */
export interface CitaDTO {
  readonly id: string;
  readonly nombre: string;
  readonly apellidos: string;
  readonly telefono: string;
  readonly servicio: string;
  readonly fecha: string;
  readonly hora: string;
  readonly estado: CitaEstado;
  readonly barberoId: string | null;
  readonly barberoNombre: string | null;
  readonly duracionMin: number;
  readonly createdAt: string;
}

export interface AdminBookingsPageDTO {
  readonly citas: CitaDTO[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface BookingConfirmationDTO {
  readonly cita: CitaDTO;
  readonly whatsappUrl: string;
}

export type ActionResponse<T> =
  | {
      readonly ok: true;
      readonly data: T;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly code?:
        | 'SLOT_TAKEN'
        | 'BARBER_UNAVAILABLE'
        | 'TURNSTILE_FAILED'
        | 'VALIDATION_ERROR'
        | 'UNAUTHORIZED'
        | 'SERVER_ERROR';
      readonly fieldErrors?: Record<string, string>;
    };

export function toBarberoDTO(rawDoc: Record<string, unknown>): BarberoDTO {
  const rawEstado = String(rawDoc.estado ?? 'activo');
  const parsedEstado = BarberoEstadoSchema.safeParse(rawEstado);

  const rawDesde =
    typeof rawDoc.ausencia_desde === 'string' &&
    rawDoc.ausencia_desde.trim().length > 0
      ? rawDoc.ausencia_desde.trim()
      : null;

  const rawHasta =
    typeof rawDoc.ausencia_hasta === 'string' &&
    rawDoc.ausencia_hasta.trim().length > 0
      ? rawDoc.ausencia_hasta.trim()
      : null;

  return {
    id: String(rawDoc.$id ?? ''),
    nombre: String(rawDoc.nombre ?? '').trim(),
    especialidad:
      typeof rawDoc.especialidad === 'string'
        ? rawDoc.especialidad.trim()
        : '',
    telefono:
      typeof rawDoc.telefono === 'string' ? rawDoc.telefono.trim() : '',
    estado: parsedEstado.success ? parsedEstado.data : 'activo',
    ausenciaDesde: rawDesde,
    ausenciaHasta: rawHasta,
    notaAusencia:
      typeof rawDoc.nota_ausencia === 'string'
        ? rawDoc.nota_ausencia.trim()
        : '',
    createdAt: String(rawDoc.$createdAt ?? new Date().toISOString()),
  };
}

/**
 * Convierte un documento crudo de Appwrite en un CitaDTO tipado e inmutable.
 */
export function toCitaDTO(rawDoc: Record<string, unknown>): CitaDTO {
  const rawEstado = String(rawDoc.estado ?? 'pendiente');
  const parsedEstado = CitaEstadoSchema.safeParse(rawEstado);

  const servicio = String(rawDoc.servicio ?? '');
  const catalogMatch = getServiceByNameOrId(servicio);
  const rawDuracion = Number(rawDoc.duracion_min);
  const duracionMin =
    Number.isFinite(rawDuracion) && rawDuracion >= 15
      ? rawDuracion
      : (catalogMatch?.durationMinutes ?? 30);

  const barberoId =
    typeof rawDoc.barbero_id === 'string' && rawDoc.barbero_id.trim().length > 0
      ? rawDoc.barbero_id.trim()
      : null;

  const barberoNombre =
    typeof rawDoc.barbero_nombre === 'string' &&
    rawDoc.barbero_nombre.trim().length > 0
      ? rawDoc.barbero_nombre.trim()
      : null;

  return {
    id: String(rawDoc.$id ?? ''),
    nombre: String(rawDoc.nombre ?? ''),
    apellidos: String(rawDoc.apellidos ?? ''),
    telefono: String(rawDoc.telefono ?? ''),
    servicio,
    fecha: String(rawDoc.fecha ?? ''),
    hora: String(rawDoc.hora ?? ''),
    estado: parsedEstado.success ? parsedEstado.data : 'pendiente',
    barberoId,
    barberoNombre,
    duracionMin,
    createdAt: String(rawDoc.$createdAt ?? new Date().toISOString()),
  };
}

/**
 * Extrae errores por campo de Zod en un mapa plano ideal para formularios móviles.
 */
export function extractZodFieldErrors(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
