/**
 * Script idempotente de aprovisionamiento para Appwrite Cloud 2.8+ (`node-appwrite` TablesDB).
 * Crea la base de datos, la tabla/colección única `citas`, sus 8 columnas,
 * el índice Key por `fecha`, el Índice Único (`unique`) por `slot_key` y el Team `Admins`.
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
const tableId = process.env.APPWRITE_COLLECTION_CITAS_ID || 'citas';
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

  await safeRun(`Tabla/Colección única (${tableId})`, () =>
    tablesDB.createTable({
      databaseId,
      tableId,
      name: 'Citas',
      permissions: [],
      rowSecurity: false,
      enabled: true,
    })
  );

  const stringColumns = [
    { key: 'nombre', size: 80, required: true },
    { key: 'apellidos', size: 100, required: true },
    { key: 'telefono', size: 25, required: true },
    { key: 'servicio', size: 100, required: true },
    { key: 'fecha', size: 10, required: true },
    { key: 'hora', size: 5, required: true },
    { key: 'slot_key', size: 60, required: true },
  ];

  for (const col of stringColumns) {
    await safeRun(`Columna string '${col.key}' (max ${col.size})`, () =>
      tablesDB.createStringColumn({
        databaseId,
        tableId,
        key: col.key,
        size: col.size,
        required: col.required,
      })
    );
  }

  await safeRun("Columna enum 'estado'", () =>
    tablesDB.createEnumColumn({
      databaseId,
      tableId,
      key: 'estado',
      elements: ['pendiente', 'confirmada', 'cancelada'],
      required: false,
      xdefault: 'pendiente',
    })
  );

  console.log('Esperando 4s a que Appwrite materialice las columnas antes de crear índices...');
  await new Promise((resolve) => setTimeout(resolve, 4000));

  await safeRun("Índice Key 'idx_fecha' sobre ['fecha']", () =>
    tablesDB.createIndex({
      databaseId,
      tableId,
      key: 'idx_fecha',
      type: TablesDBIndexType.Key,
      columns: ['fecha'],
    })
  );

  await safeRun("Índice ÚNICO 'idx_slot_key_unique' sobre ['slot_key']", () =>
    tablesDB.createIndex({
      databaseId,
      tableId,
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

  console.log('\n¡Aprovisionamiento completado con éxito en Magic Barber DEV!');
}

main().catch((error) => {
  console.error('Error durante el aprovisionamiento:', error);
  process.exit(1);
});
