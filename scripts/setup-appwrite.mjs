/**
 * Script idempotente de aprovisionamiento para Appwrite Cloud 2.8+ (`node-appwrite` TablesDB).
 * Crea y actualiza:
 *  - Base de datos `magic_barber_db`
 *  - Tabla `citas` (columnas de reserva, `barbero_id`, `barbero_nombre`, `duracion_min` e índices `idx_fecha`, `idx_citas_fecha_barbero`, `idx_slot_key_unique`)
 *  - Tabla `barberos` (alta de barberos, especialidad, teléfono, estado `activo`/`vacaciones`/`baja` y rango de fechas de ausencia)
 *  - Team `Admins`
 *
 * Uso:
 *   npm run setup:appwrite
 */
import { Client, TablesDB, TablesDBIndexType, Teams } from 'node-appwrite';

const endpoint =
  process.env.APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1';
const projectId = process.env.APPWRITE_PROJECT_ID || '6b1ca574002171723d64';
const apiKey =
  process.env.APPWRITE_SERVER_KEY || process.env.APPWRITE_API_KEY;
const databaseId = process.env.APPWRITE_DATABASE_ID || 'magic_barber_db';
const citasTableId = process.env.APPWRITE_COLLECTION_CITAS_ID || 'citas';
const barberosTableId =
  process.env.APPWRITE_COLLECTION_BARBEROS_ID || 'barberos';
const adminTeamId = process.env.APPWRITE_ADMIN_TEAM_ID || 'admins';

if (!endpoint || !projectId || !apiKey) {
  console.error(
    'Faltan variables obligatorias: APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_API_KEY'
  );
  process.exit(1);
}

const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId)
  .setKey(apiKey);

const tablesDB = new TablesDB(client);
const teams = new Teams(client);

async function safeRun(label, fn) {
  try {
    await fn();
    console.log(`✓ ${label}`);
  } catch (err) {
    if (err?.code === 409) {
      console.log(`• ${label} (ya existe)`);
    } else {
      throw err;
    }
  }
}

async function main() {
  console.log('Iniciando aprovisionamiento de Magic Barber en Appwrite Cloud...');

  await safeRun(`Base de datos (${databaseId})`, async () => {
    try {
      await tablesDB.get({ databaseId });
    } catch (err) {
      if (err?.code === 404) {
        await tablesDB.create({
          databaseId,
          name: 'Magic Barber DB',
          enabled: true,
        });
        return;
      }
      throw err;
    }
  });

  // ============================================================================
  // 1. TABLA DE BARBEROS (`barberos`)
  // ============================================================================
  await safeRun(`Tabla de barberos (${barberosTableId})`, () =>
    tablesDB.createTable({
      databaseId,
      tableId: barberosTableId,
      name: 'Barberos',
      permissions: [],
      rowSecurity: false,
      enabled: true,
    })
  );

  const barberosStringColumns = [
    { key: 'nombre', size: 80, required: true },
    { key: 'especialidad', size: 100, required: false },
    { key: 'telefono', size: 25, required: false },
    { key: 'ausencia_desde', size: 10, required: false },
    { key: 'ausencia_hasta', size: 10, required: false },
    { key: 'nota_ausencia', size: 120, required: false },
  ];

  for (const col of barberosStringColumns) {
    await safeRun(
      `[barberos] Columna string '${col.key}' (max ${col.size})`,
      () =>
        tablesDB.createStringColumn({
          databaseId,
          tableId: barberosTableId,
          key: col.key,
          size: col.size,
          required: col.required,
        })
    );
  }

  await safeRun("[barberos] Columna enum 'estado'", () =>
    tablesDB.createEnumColumn({
      databaseId,
      tableId: barberosTableId,
      key: 'estado',
      elements: ['activo', 'vacaciones', 'baja'],
      required: false,
      xdefault: 'activo',
    })
  );

  // ============================================================================
  // 2. TABLA DE CITAS (`citas`)
  // ============================================================================
  await safeRun(`Tabla de citas (${citasTableId})`, () =>
    tablesDB.createTable({
      databaseId,
      tableId: citasTableId,
      name: 'Citas',
      permissions: [],
      rowSecurity: false,
      enabled: true,
    })
  );

  const citasStringColumns = [
    { key: 'nombre', size: 80, required: true },
    { key: 'apellidos', size: 100, required: true },
    { key: 'telefono', size: 25, required: true },
    { key: 'servicio', size: 100, required: true },
    { key: 'fecha', size: 10, required: true },
    { key: 'hora', size: 5, required: true },
    { key: 'slot_key', size: 60, required: true },
    { key: 'barbero_id', size: 36, required: false },
    { key: 'barbero_nombre', size: 80, required: false },
  ];

  for (const col of citasStringColumns) {
    await safeRun(`[citas] Columna string '${col.key}' (max ${col.size})`, () =>
      tablesDB.createStringColumn({
        databaseId,
        tableId: citasTableId,
        key: col.key,
        size: col.size,
        required: col.required,
      })
    );
  }

  await safeRun("[citas] Columna integer 'duracion_min'", () =>
    tablesDB.createIntegerColumn({
      databaseId,
      tableId: citasTableId,
      key: 'duracion_min',
      required: false,
      min: 15,
      max: 240,
      xdefault: 30,
    })
  );

  await safeRun("[citas] Columna enum 'estado'", () =>
    tablesDB.createEnumColumn({
      databaseId,
      tableId: citasTableId,
      key: 'estado',
      elements: ['pendiente', 'confirmada', 'cancelada'],
      required: false,
      xdefault: 'pendiente',
    })
  );

  console.log('Esperando 4s a que Appwrite materialice las columnas antes de crear índices...');
  await new Promise((resolve) => setTimeout(resolve, 4000));

  await safeRun("[barberos] Índice Key 'idx_barberos_estado' sobre ['estado']", () =>
    tablesDB.createIndex({
      databaseId,
      tableId: barberosTableId,
      key: 'idx_barberos_estado',
      type: TablesDBIndexType.Key,
      columns: ['estado'],
    })
  );

  await safeRun("[citas] Índice Key 'idx_fecha' sobre ['fecha']", () =>
    tablesDB.createIndex({
      databaseId,
      tableId: citasTableId,
      key: 'idx_fecha',
      type: TablesDBIndexType.Key,
      columns: ['fecha'],
    })
  );

  await safeRun(
    "[citas] Índice Key 'idx_citas_fecha_barbero' sobre ['fecha', 'barbero_id']",
    () =>
      tablesDB.createIndex({
        databaseId,
        tableId: citasTableId,
        key: 'idx_citas_fecha_barbero',
        type: TablesDBIndexType.Key,
        columns: ['fecha', 'barbero_id'],
      })
  );

  await safeRun("[citas] Índice ÚNICO 'idx_slot_key_unique' sobre ['slot_key']", () =>
    tablesDB.createIndex({
      databaseId,
      tableId: citasTableId,
      key: 'idx_slot_key_unique',
      type: TablesDBIndexType.Unique,
      columns: ['slot_key'],
    })
  );

  await safeRun(`Appwrite Team 'Admins' (${adminTeamId})`, () =>
    teams.create({
      teamId: adminTeamId,
      name: 'Admins',
    })
  );

  console.log('\n¡Aprovisionamiento completado con éxito en Magic Barber!');
}

main().catch((error) => {
  console.error('Error durante el aprovisionamiento:', error);
  process.exit(1);
});
