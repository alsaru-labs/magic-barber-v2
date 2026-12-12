/**
 * Script idempotente de aprovisionamiento para Appwrite Cloud (`node-appwrite`).
 * Crea la base de datos, la colección desnormalizada `citas`, sus 8 atributos,
 * el índice Key por `fecha`, el Índice Único (`unique`) por `slot_key` y el Team `Admins`.
 *
 * Uso:
 *   node --env-file=.env.local scripts/setup-appwrite.mjs
 */
import { Client, Databases, DatabasesIndexType, Teams } from 'node-appwrite';

const endpoint =
  process.env.APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1';
const projectId = process.env.APPWRITE_PROJECT_ID || '6b1ca574002171723d64';
const apiKey = process.env.APPWRITE_API_KEY;
const databaseId = process.env.APPWRITE_DATABASE_ID || 'magic_barber_db';
const collectionId = process.env.APPWRITE_COLLECTION_CITAS_ID || 'citas';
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

const databases = new Databases(client);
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

  await safeRun(`Base de datos (${databaseId})`, () =>
    databases.create({
      databaseId,
      name: 'Magic Barber DB',
      enabled: true,
    })
  );

  await safeRun(`Colección única (${collectionId})`, () =>
    databases.createCollection({
      databaseId,
      collectionId,
      name: 'Citas',
      permissions: [],
      documentSecurity: false,
      enabled: true,
    })
  );

  const stringAttributes = [
    { key: 'nombre', size: 80, required: true },
    { key: 'apellidos', size: 100, required: true },
    { key: 'telefono', size: 25, required: true },
    { key: 'servicio', size: 100, required: true },
    { key: 'fecha', size: 10, required: true },
    { key: 'hora', size: 5, required: true },
    { key: 'slot_key', size: 60, required: true },
  ];

  for (const attr of stringAttributes) {
    await safeRun(`Atributo string '${attr.key}' (max ${attr.size})`, () =>
      databases.createStringAttribute({
        databaseId,
        collectionId,
        key: attr.key,
        size: attr.size,
        required: attr.required,
      })
    );
  }

  await safeRun("Atributo enum 'estado'", () =>
    databases.createEnumAttribute({
      databaseId,
      collectionId,
      key: 'estado',
      elements: ['pendiente', 'confirmada', 'cancelada'],
      required: false,
      xdefault: 'pendiente',
    })
  );

  console.log('Esperando 3s a que Appwrite materialice columnas antes de crear índices...');
  await new Promise((resolve) => setTimeout(resolve, 3000));

  await safeRun("Índice Key 'idx_fecha' sobre ['fecha']", () =>
    databases.createIndex({
      databaseId,
      collectionId,
      key: 'idx_fecha',
      type: DatabasesIndexType.Key,
      attributes: ['fecha'],
    })
  );

  await safeRun("Índice ÚNICO 'idx_slot_key_unique' sobre ['slot_key']", () =>
    databases.createIndex({
      databaseId,
      collectionId,
      key: 'idx_slot_key_unique',
      type: DatabasesIndexType.Unique,
      attributes: ['slot_key'],
    })
  );

  await safeRun(`Appwrite Team 'Admins' (${adminTeamId})`, () =>
    teams.create({
      teamId: adminTeamId,
      name: 'Admins',
    })
  );

  console.log('\n¡Aprovisionamiento completado con éxito!');
}

main().catch((error) => {
  console.error('Error durante el aprovisionamiento:', error);
  process.exit(1);
});
