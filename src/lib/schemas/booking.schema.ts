import { z } from 'zod';
import {
  BARBER_SHOP_CONFIG,
  BUSINESS_TIME_SLOTS,
  SERVICES_CATALOG,
} from '@/config/services';

export const CitaEstadoSchema = z.enum([
  'pendiente',
  'confirmada',
  'cancelada',
]);

export type CitaEstado = z.infer<typeof CitaEstadoSchema>;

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
  fecha: OpenShopFechaSchema,
  hora: HoraSlotSchema,
  turnstileToken: z
    .string()
    .trim()
    .min(1, 'Completa la verificación de seguridad anti-bots'),
});

export type CreateBookingInput = z.infer<typeof CreateBookingSchema>;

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
  lastId: z
    .string()
    .trim()
    .min(1)
    .max(36)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Cursor inválido')
    .optional(),
});

export type AdminBookingsFilterInput = z.infer<
  typeof AdminBookingsFilterSchema
>;

export const UpdateBookingStatusSchema = z.object({
  citaId: z
    .string()
    .trim()
    .min(1, 'Identificador de cita requerido')
    .max(36)
    .regex(/^[a-zA-Z0-9._-]+$/, 'ID de cita inválido'),
  estado: z.enum(['confirmada', 'cancelada']),
});

export type UpdateBookingStatusInput = z.infer<
  typeof UpdateBookingStatusSchema
>;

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
      readonly code?: 'SLOT_TAKEN' | 'TURNSTILE_FAILED' | 'VALIDATION_ERROR' | 'UNAUTHORIZED' | 'SERVER_ERROR';
      readonly fieldErrors?: Record<string, string>;
    };

/**
 * Convierte un documento crudo de Appwrite en un CitaDTO tipado e inmutable.
 */
export function toCitaDTO(rawDoc: Record<string, unknown>): CitaDTO {
  const rawEstado = String(rawDoc.estado ?? 'pendiente');
  const parsedEstado = CitaEstadoSchema.safeParse(rawEstado);

  return {
    id: String(rawDoc.$id ?? ''),
    nombre: String(rawDoc.nombre ?? ''),
    apellidos: String(rawDoc.apellidos ?? ''),
    telefono: String(rawDoc.telefono ?? ''),
    servicio: String(rawDoc.servicio ?? ''),
    fecha: String(rawDoc.fecha ?? ''),
    hora: String(rawDoc.hora ?? ''),
    estado: parsedEstado.success ? parsedEstado.data : 'pendiente',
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
