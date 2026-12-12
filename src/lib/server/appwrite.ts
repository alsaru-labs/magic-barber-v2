import 'server-only';

import { cookies } from 'next/headers';
import {
  Account,
  AppwriteException,
  Client,
  Databases,
  ID,
  Query,
  TablesDB,
  Teams,
} from 'node-appwrite';

export { AppwriteException, ID, Query };

export const ADMIN_SESSION_COOKIE = 'mb_admin_session';
export const ADMINS_TEAM_NAME = 'Admins';

export class AdminAuthError extends Error {
  public readonly statusCode: 401 | 403;

  constructor(message: string, statusCode: 401 | 403 = 401) {
    super(message);
    this.name = 'AdminAuthError';
    this.statusCode = statusCode;
  }
}

export interface AppwriteServerConfig {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
  readonly databaseId: string;
  readonly citasCollectionId: string;
  readonly barberosCollectionId: string;
  readonly adminTeamId?: string;
}

export const DEFAULT_APPWRITE_ENDPOINT = 'https://fra.cloud.appwrite.io/v1';
export const DEFAULT_APPWRITE_PROJECT_ID = '6b1ca574002171723d64';

/**
 * Comprueba si las credenciales de servidor de Appwrite están presentes en el entorno.
 * Útil para evitar fallos durante compilaciones estáticas o entornos CI sin secretos.
 */
export function isAppwriteConfigured(): boolean {
  const endpoint =
    process.env.APPWRITE_ENDPOINT?.trim() || DEFAULT_APPWRITE_ENDPOINT;
  const projectId =
    process.env.APPWRITE_PROJECT_ID?.trim() || DEFAULT_APPWRITE_PROJECT_ID;
  const apiKey =
    process.env.APPWRITE_SERVER_KEY?.trim() ||
    process.env.APPWRITE_API_KEY?.trim();

  return Boolean(
    endpoint &&
      projectId &&
      apiKey &&
      (process.env.APPWRITE_DATABASE_ID?.trim() || 'magic_barber_db')
  );
}

/**
 * Lee y valida en tiempo de ejecución las variables de entorno estrictamente de servidor
 * (sin prefijo NEXT_PUBLIC_ para proteger APPWRITE_API_KEY).
 */
export function getAppwriteConfig(): AppwriteServerConfig {
  const endpoint =
    process.env.APPWRITE_ENDPOINT?.trim() || DEFAULT_APPWRITE_ENDPOINT;
  const projectId =
    process.env.APPWRITE_PROJECT_ID?.trim() || DEFAULT_APPWRITE_PROJECT_ID;
  const apiKey =
    process.env.APPWRITE_SERVER_KEY?.trim() ||
    process.env.APPWRITE_API_KEY?.trim();
  const databaseId =
    process.env.APPWRITE_DATABASE_ID?.trim() || 'magic_barber_db';
  const citasCollectionId =
    process.env.APPWRITE_COLLECTION_CITAS_ID?.trim() || 'citas';
  const barberosCollectionId =
    process.env.APPWRITE_COLLECTION_BARBEROS_ID?.trim() || 'barberos';
  const adminTeamId = process.env.APPWRITE_ADMIN_TEAM_ID?.trim() || undefined;

  const missing: string[] = [];
  if (!endpoint) missing.push('APPWRITE_ENDPOINT');
  if (!projectId) missing.push('APPWRITE_PROJECT_ID');
  if (!apiKey) missing.push('APPWRITE_API_KEY');
  if (!databaseId) missing.push('APPWRITE_DATABASE_ID');

  if (missing.length > 0) {
    throw new Error(
      `[Appwrite Config] Faltan variables de entorno de servidor obligatorias: ${missing.join(', ')}`
    );
  }

  return {
    endpoint: endpoint!,
    projectId: projectId!,
    apiKey: apiKey!,
    databaseId: databaseId!,
    citasCollectionId,
    barberosCollectionId,
    adminTeamId,
  };
}

/**
 * Cliente Administrativo de Appwrite (Server-Only).
 * Autenticado mediante APPWRITE_API_KEY para operaciones controladas de base de datos
 * y creación de sesiones SSR que devuelven session.secret.
 */
export function createAdminClient() {
  const config = getAppwriteConfig();

  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);

  return {
    client,
    config,
    tablesDB: new TablesDB(client),
    databases: new Databases(client),
    account: new Account(client),
    teams: new Teams(client),
  };
}

/**
 * Cliente de Sesión de Usuario (SSR Cookie HttpOnly).
 * Actúa exclusivamente con los permisos del usuario autenticado, sin API Key maestra.
 */
export async function createSessionClient(explicitSecret?: string) {
  const config = getAppwriteConfig();
  const sessionSecret =
    explicitSecret ?? (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;

  if (!sessionSecret) {
    throw new AdminAuthError('Sesión no iniciada o expirada.', 401);
  }

  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setSession(sessionSecret);

  return {
    client,
    config,
    account: new Account(client),
    teams: new Teams(client),
  };
}

export interface AuthenticatedAdminDTO {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
}

/**
 * Verifica criptográficamente contra Appwrite Auth y Teams API que:
 * 1) La cookie HttpOnly contiene una sesión activa válida.
 * 2) El usuario autenticado pertenece explícitamente al Appwrite Team `Admins`.
 */
export async function verifyAdminTeamAccess(
  explicitSecret?: string
): Promise<AuthenticatedAdminDTO> {
  try {
    const { account, teams, config } = await createSessionClient(explicitSecret);

    const [user, membershipsTeamList] = await Promise.all([
      account.get(),
      teams.list({ total: false }),
    ]);

    const belongsToAdmins = membershipsTeamList.teams.some((team) => {
      if (config.adminTeamId && team.$id === config.adminTeamId) {
        return true;
      }
      return (
        team.name.trim().toLowerCase() === ADMINS_TEAM_NAME.toLowerCase() ||
        team.$id.toLowerCase() === ADMINS_TEAM_NAME.toLowerCase()
      );
    });

    if (!belongsToAdmins) {
      throw new AdminAuthError(
        'Acceso denegado: tu usuario no pertenece al equipo autorizado Admins.',
        403
      );
    }

    return {
      userId: user.$id,
      email: user.email,
      name: user.name || 'Barbero Admin',
    };
  } catch (error) {
    if (error instanceof AdminAuthError) {
      throw error;
    }
    if (error instanceof AppwriteException && error.code === 401) {
      throw new AdminAuthError('Tu sesión ha caducado. Inicia sesión de nuevo.', 401);
    }
    throw new AdminAuthError(
      'No se pudo verificar la sesión administrativa con Appwrite.',
      401
    );
  }
}

/**
 * Genera la clave atómica de índice único para bloquear colisiones concurrentes por barbero
 * (o global si aún no hay barberos) sin lectura previa ni superar 60 caracteres.
 * Ejemplo con barbero: "675a9f2b1e4d3c2a1b0f_2026-12-12_10:30" (37 caracteres <= max 60).
 */
export function buildActiveSlotKey(
  fecha: string,
  hora: string,
  barberoId?: string | null
): string {
  const cleanBarberId = barberoId?.trim();
  if (cleanBarberId) {
    return `${cleanBarberId}_${fecha}_${hora}`.slice(0, 60);
  }
  return `${fecha}_${hora}`;
}

/**
 * Libera el slot_key original al cancelar una cita manteniendo trazabilidad e invariante <= 60 chars.
 * Ejemplo: "cancelled_675a9f2b1e4d3c2a1b0f_2026-12-12_10:30" (47 caracteres <= max 60).
 */
export function buildCancelledSlotKey(
  docId: string,
  fecha: string,
  hora: string
): string {
  return `cancelled_${docId}_${fecha}_${hora}`.slice(0, 60);
}
