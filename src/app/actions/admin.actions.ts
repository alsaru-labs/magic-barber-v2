'use server';

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  type ActionResponse,
  type AdminBookingsFilterInput,
  AdminBookingsFilterSchema,
  type AdminBookingsPageDTO,
  type AdminLoginInput,
  AdminLoginSchema,
  type BarberoDTO,
  type CitaDTO,
  type CreateBarberoInput,
  CreateBarberoSchema,
  type DeleteBarberoInput,
  DeleteBarberoSchema,
  extractZodFieldErrors,
  toBarberoDTO,
  toCitaDTO,
  type UpdateBarberoStatusInput,
  UpdateBarberoStatusSchema,
  type UpdateBookingStatusInput,
  UpdateBookingStatusSchema,
} from '@/lib/schemas/booking.schema';
import {
  ADMIN_SESSION_COOKIE,
  AdminAuthError,
  AppwriteException,
  type AuthenticatedAdminDTO,
  buildActiveSlotKey,
  buildCancelledSlotKey,
  createAdminClient,
  createSessionClient,
  ID,
  isAppwriteConfigured,
  Query,
  verifyAdminTeamAccess,
} from '@/lib/server/appwrite';

const ADMIN_PAGE_LIMIT = 25;

/**
 * Calcula la fecha final ('YYYY-MM-DD') sumando `days` días a una fecha ISO
 * para la vista semanal del panel del barbero.
 */
function addDaysToIsoDate(fechaIso: string, days: number): string {
  const [y, m, d] = fechaIso.split('-').map((n) => Number.parseInt(n, 10));
  const target = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const yyyy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(target.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Autentica al dueño/barbero mediante Appwrite Auth, verifica pertenencia obligatoria
 * al Appwrite Team `Admins` antes de emitir cookie, y establece sesión `HttpOnly`.
 */
export async function loginAdminAction(
  rawInput: AdminLoginInput
): Promise<ActionResponse<AuthenticatedAdminDTO>> {
  const parsed = AdminLoginSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Verifica tu correo electrónico y contraseña.',
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    };
  }

  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error:
        'Las variables de entorno APPWRITE_* no están configuradas en el servidor.',
    };
  }

  const { email, password } = parsed.data;

  try {
    // Usamos AdminClient para que Appwrite SSR devuelva `session.secret`
    const { account } = createAdminClient();
    const session = await account.createEmailPasswordSession({
      email,
      password,
    });

    if (!session.secret) {
      return {
        ok: false,
        code: 'SERVER_ERROR',
        error:
          'Appwrite no devolvió el secreto de sesión SSR. Verifica que APPWRITE_API_KEY tenga permisos de sesiones/usuarios.',
      };
    }

    // Verificación estricta de autorización RBAC: pertenencia a `team:Admins`
    let adminProfile: AuthenticatedAdminDTO;
    try {
      adminProfile = await verifyAdminTeamAccess(session.secret);
    } catch (authErr) {
      // Revocamos de inmediato la sesión recién creada si el usuario NO es del Team Admins
      try {
        const { account: tempSessionAccount } = await createSessionClient(
          session.secret
        );
        await tempSessionAccount.deleteSession({ sessionId: 'current' });
      } catch {
        // Ignorar error secundario al limpiar sesión no autorizada
      }

      return {
        ok: false,
        code: 'UNAUTHORIZED',
        error:
          authErr instanceof AdminAuthError
            ? authErr.message
            : 'Tu cuenta no tiene permisos de administrador (Team Admins).',
      };
    }

    const cookieStore = await cookies();
    cookieStore.set(ADMIN_SESSION_COOKIE, session.secret, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: new Date(session.expire),
    });

    return {
      ok: true,
      data: adminProfile,
    };
  } catch (error) {
    if (
      error instanceof AppwriteException &&
      (error.code === 401 || error.code === 429)
    ) {
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        error:
          error.code === 429
            ? 'Demasiados intentos de acceso. Espera unos minutos antes de reintentar.'
            : 'Credenciales incorrectas. Revisa tu email y contraseña.',
      };
    }

    console.error('[loginAdminAction] Error en autenticación:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Error al conectar con el servidor de autenticación.',
    };
  }
}

/**
 * Cierra la sesión activa en Appwrite Cloud y destruye la cookie HttpOnly.
 */
export async function logoutAdminAction(): Promise<void> {
  try {
    const { account } = await createSessionClient();
    await account.deleteSession({ sessionId: 'current' });
  } catch {
    // La sesión puede haber expirado previamente en Appwrite
  }

  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE);
  redirect('/admin/login');
}

/**
 * Obtiene citas para el panel del barbero usando estrictamente paginación por cursor
 * (`Query.limit(25)` + `Query.cursorAfter(lastId)`), evitando `Query.offset()`.
 * Protegida en servidor por membresía en `team:Admins`.
 */
export async function getAdminBookingsAction(
  rawFilter: Partial<AdminBookingsFilterInput> = {}
): Promise<ActionResponse<AdminBookingsPageDTO>> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'Sesión administrativa no válida.',
    };
  }

  const parsedFilter = AdminBookingsFilterSchema.safeParse(rawFilter);
  if (!parsedFilter.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Filtros de búsqueda inválidos.',
    };
  }

  const { fecha, mode, barberoId, lastId } = parsedFilter.data;

  const fetchCachedAdminPage = unstable_cache(
    async (): Promise<AdminBookingsPageDTO> => {
      const { tablesDB, config } = createAdminClient();

      const queries: string[] = [
        Query.select([
          '$id',
          '$createdAt',
          'nombre',
          'apellidos',
          'telefono',
          'servicio',
          'fecha',
          'hora',
          'estado',
          'barbero_id',
          'barbero_nombre',
          'duracion_min',
        ]),
        Query.limit(ADMIN_PAGE_LIMIT),
      ];

      if (barberoId) {
        queries.push(Query.equal('barbero_id', barberoId));
      }

      if (mode === 'day' && fecha) {
        queries.push(Query.equal('fecha', fecha));
        queries.push(Query.orderAsc('hora'));
      } else if (mode === 'week' && fecha) {
        const weekEnd = addDaysToIsoDate(fecha, 6);
        queries.push(Query.greaterThanEqual('fecha', fecha));
        queries.push(Query.lessThanEqual('fecha', weekEnd));
        queries.push(Query.orderAsc('fecha'));
        queries.push(Query.orderAsc('hora'));
      } else {
        queries.push(Query.orderDesc('fecha'));
        queries.push(Query.orderAsc('hora'));
      }

      if (lastId) {
        queries.push(Query.cursorAfter(lastId));
      }

      const response = await tablesDB.listRows({
        databaseId: config.databaseId,
        tableId: config.citasCollectionId,
        queries,
        total: false,
      });

      const citas: CitaDTO[] = response.rows.map((row) =>
        toCitaDTO(row as unknown as Record<string, unknown>)
      );

      const hasMore = citas.length === ADMIN_PAGE_LIMIT;
      const nextCursor = hasMore ? citas[citas.length - 1]?.id ?? null : null;

      return {
        citas,
        nextCursor,
        hasMore,
      };
    },
    [
      'admin-bookings-page',
      mode,
      fecha ?? 'all',
      barberoId ?? 'all-barbers',
      lastId ?? 'first',
    ],
    {
      tags: ['admin-citas'],
      revalidate: 120,
    }
  );

  try {
    const pageData = await fetchCachedAdminPage();
    return {
      ok: true,
      data: pageData,
    };
  } catch (error) {
    console.error('[getAdminBookingsAction] Error listando citas:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'No se pudieron cargar las citas desde Appwrite.',
    };
  }
}

/**
 * Confirma o cancela una cita verificando `team:Admins`.
 * Si el barbero cancela (`estado = 'cancelada'`), libera el índice único renombrando
 * `slot_key = "cancelled_${docId}_${fecha}_${hora}"` e invalida únicamente `slots-${fecha}`.
 */
export async function updateBookingStatusAction(
  rawInput: UpdateBookingStatusInput
): Promise<ActionResponse<CitaDTO>> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'No autorizado para modificar citas.',
    };
  }

  const parsed = UpdateBookingStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Datos de actualización de estado no válidos.',
    };
  }

  const { citaId, estado } = parsed.data;

  try {
    const { tablesDB, config } = createAdminClient();

    // Lectura mínima de 1 fila con proyección estricta para conocer fecha/hora/estado/barbero actual
    const existingRow = await tablesDB.getRow({
      databaseId: config.databaseId,
      tableId: config.citasCollectionId,
      rowId: citaId,
      queries: [
        Query.select(['$id', 'fecha', 'hora', 'estado', 'barbero_id']),
      ],
    });

    const fecha = String(existingRow.fecha ?? '');
    const hora = String(existingRow.hora ?? '');
    const estadoActual = String(existingRow.estado ?? '');
    const barberoId =
      typeof existingRow.barbero_id === 'string' &&
      existingRow.barbero_id.trim().length > 0
        ? existingRow.barbero_id.trim()
        : null;

    const patchPayload: Record<string, string> = {
      estado,
    };

    if (estado === 'cancelada') {
      patchPayload.slot_key = buildCancelledSlotKey(citaId, fecha, hora);
    } else if (estado === 'confirmada' && estadoActual === 'cancelada') {
      // Si se reactiva una cita previamente cancelada, restauramos el bloqueo único del barbero
      patchPayload.slot_key = buildActiveSlotKey(fecha, hora, barberoId);
    }

    const updatedRow = await tablesDB.updateRow({
      databaseId: config.databaseId,
      tableId: config.citasCollectionId,
      rowId: citaId,
      data: patchPayload,
    });

    // Invalidación estrictamente granular de la fecha de la cita y del panel admin
    if (fecha) {
      revalidateTag(`slots-${fecha}`, { expire: 0 });
    }
    revalidateTag('admin-citas', { expire: 0 });
    revalidatePath('/');
    revalidatePath('/admin/dashboard');

    return {
      ok: true,
      data: toCitaDTO(updatedRow as unknown as Record<string, unknown>),
    };
  } catch (error) {
    if (
      error instanceof AppwriteException &&
      (error.code === 409 ||
        error.type === 'document_already_exists' ||
        error.type === 'row_already_exists')
    ) {
      return {
        ok: false,
        code: 'SLOT_TAKEN',
        error:
          'No se puede reactivar esta cita porque otro cliente ya reservó ese tramo horario con este barbero.',
      };
    }

    console.error('[updateBookingStatusAction] Error actualizando cita:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'No se pudo actualizar el estado de la cita.',
    };
  }
}

// ============================================================================
// GESTIÓN DE BARBEROS (ALTA, VACACIONES, BAJAS Y ELIMINACIÓN) — TEAM ADMINS
// ============================================================================

/**
 * Obtiene la plantilla completa de barberos para el panel administrativo
 * (incluyendo teléfonos internos y notas de vacaciones/baja).
 */
export async function getAdminBarbersAction(): Promise<
  ActionResponse<BarberoDTO[]>
> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'Sesión administrativa no válida.',
    };
  }

  const fetchCachedAdminBarbers = unstable_cache(
    async (): Promise<BarberoDTO[]> => {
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
            'telefono',
            'estado',
            'ausencia_desde',
            'ausencia_hasta',
            'nota_ausencia',
          ]),
          Query.orderAsc('nombre'),
          Query.limit(50),
        ],
        total: false,
      });

      return response.rows.map((row) =>
        toBarberoDTO(row as unknown as Record<string, unknown>)
      );
    },
    ['admin-barbers-list'],
    {
      tags: ['barberos'],
      revalidate: 120,
    }
  );

  try {
    const barberos = await fetchCachedAdminBarbers();
    return {
      ok: true,
      data: barberos,
    };
  } catch (error) {
    console.error('[getAdminBarbersAction] Error listando barberos:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error:
        'No se pudo cargar la plantilla de barberos. Verifica que se haya ejecutado npm run setup:appwrite.',
    };
  }
}

/**
 * Da de alta un nuevo barbero en la colección `barberos` en estado `activo`.
 */
export async function createBarberAction(
  rawInput: CreateBarberoInput
): Promise<ActionResponse<BarberoDTO>> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'No autorizado para dar de alta barberos.',
    };
  }

  const parsed = CreateBarberoSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Revisa los datos del nuevo barbero.',
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    };
  }

  const { nombre, especialidad, telefono } = parsed.data;

  try {
    const { tablesDB, config } = createAdminClient();

    const createdRow = await tablesDB.createRow({
      databaseId: config.databaseId,
      tableId: config.barberosCollectionId,
      rowId: ID.unique(),
      data: {
        nombre,
        especialidad: especialidad || null,
        telefono: telefono || null,
        estado: 'activo',
        ausencia_desde: null,
        ausencia_hasta: null,
        nota_ausencia: null,
      },
    });

    revalidateTag('barberos', { expire: 0 });
    revalidatePath('/');
    revalidatePath('/servicios');
    revalidatePath('/admin/dashboard');

    return {
      ok: true,
      data: toBarberoDTO(createdRow as unknown as Record<string, unknown>),
    };
  } catch (error) {
    console.error('[createBarberAction] Error creando barbero:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'No se pudo dar de alta al barbero en Appwrite.',
    };
  }
}

/**
 * Actualiza el estado operativo de un barbero (`activo` | `vacaciones` | `baja`)
 * junto con su rango opcional de fechas y motivo de ausencia.
 */
export async function updateBarberStatusAction(
  rawInput: UpdateBarberoStatusInput
): Promise<ActionResponse<BarberoDTO>> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'No autorizado para modificar barberos.',
    };
  }

  const parsed = UpdateBarberoStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error:
        parsed.error.issues[0]?.message ??
        'Revisa las fechas de ausencia introducidas.',
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    };
  }

  const { barberoId, estado, ausenciaDesde, ausenciaHasta, notaAusencia } =
    parsed.data;

  try {
    const { tablesDB, config } = createAdminClient();

    const isActivo = estado === 'activo';

    const updatedRow = await tablesDB.updateRow({
      databaseId: config.databaseId,
      tableId: config.barberosCollectionId,
      rowId: barberoId,
      data: {
        estado,
        ausencia_desde: isActivo ? null : ausenciaDesde || null,
        ausencia_hasta: isActivo ? null : ausenciaHasta || null,
        nota_ausencia: isActivo ? null : notaAusencia || null,
      },
    });

    revalidateTag('barberos', { expire: 0 });
    revalidatePath('/');
    revalidatePath('/servicios');
    revalidatePath('/admin/dashboard');

    return {
      ok: true,
      data: toBarberoDTO(updatedRow as unknown as Record<string, unknown>),
    };
  } catch (error) {
    console.error(
      '[updateBarberStatusAction] Error actualizando estado de barbero:',
      error
    );
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'No se pudo actualizar la disponibilidad del barbero.',
    };
  }
}

/**
 * Elimina un barbero de la plantilla activa.
 */
export async function deleteBarberAction(
  rawInput: DeleteBarberoInput
): Promise<ActionResponse<{ readonly deletedId: string }>> {
  if (!isAppwriteConfigured()) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'Variables de entorno APPWRITE_* pendientes de configurar.',
    };
  }

  try {
    await verifyAdminTeamAccess();
  } catch (error) {
    return {
      ok: false,
      code: 'UNAUTHORIZED',
      error:
        error instanceof AdminAuthError
          ? error.message
          : 'No autorizado para eliminar barberos.',
    };
  }

  const parsed = DeleteBarberoSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Identificador de barbero no válido.',
    };
  }

  const { barberoId } = parsed.data;

  try {
    const { tablesDB, config } = createAdminClient();

    await tablesDB.deleteRow({
      databaseId: config.databaseId,
      tableId: config.barberosCollectionId,
      rowId: barberoId,
    });

    revalidateTag('barberos', { expire: 0 });
    revalidatePath('/');
    revalidatePath('/servicios');
    revalidatePath('/admin/dashboard');

    return {
      ok: true,
      data: { deletedId: barberoId },
    };
  } catch (error) {
    console.error('[deleteBarberAction] Error eliminando barbero:', error);
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: 'No se pudo eliminar el barbero seleccionado.',
    };
  }
}
