import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  createAdminClient,
  isAppwriteConfigured,
  Query,
} from '@/lib/server/appwrite';

export const dynamic = 'force-dynamic';

function isValidBearerSecret(
  authHeader: string | null,
  expectedSecret: string | undefined
): boolean {
  if (!authHeader || !expectedSecret) {
    return false;
  }

  const expectedHeader = `Bearer ${expectedSecret}`;
  const providedBuffer = Buffer.from(authHeader, 'utf8');
  const expectedBuffer = Buffer.from(expectedHeader, 'utf8');

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
}

/**
 * Cron Job Anti-Pausa para Appwrite Cloud (Plan Gratuito).
 * Ejecutado cada 3 días por Vercel Cron enviando `Authorization: Bearer ${CRON_SECRET}`.
 * Consume exactamente 1 lectura (`Query.limit(1)` + `Query.select(['$id'])`, ~10 lecturas/mes).
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    return NextResponse.json(
      {
        ok: false,
        error: 'CRON_SECRET is not configured on the server.',
      },
      {
        status: 500,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!isValidBearerSecret(authHeader, cronSecret)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unauthorized cron invocation.',
      },
      {
        status: 401,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  if (!isAppwriteConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Appwrite server environment variables are missing.',
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  try {
    const { databases, config } = createAdminClient();

    const pingResult = await databases.listDocuments({
      databaseId: config.databaseId,
      collectionId: config.citasCollectionId,
      queries: [Query.limit(1), Query.select(['$id'])],
      total: false,
    });

    return NextResponse.json(
      {
        ok: true,
        service: 'magic-barber-keep-alive',
        rowsSampled: pingResult.documents.length,
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (error) {
    console.error('[keep-alive] Error ejecutando heartbeat en Appwrite:', error);

    return NextResponse.json(
      {
        ok: false,
        error: 'Appwrite keep-alive query failed.',
      },
      {
        status: 502,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
