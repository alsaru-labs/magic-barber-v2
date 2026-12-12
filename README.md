# Magic Barber v2 — Reservas Mobile-First (Apple Liquid Glass + Appwrite Cloud)

Aplicación web de reservas para barbería diseñada con arquitectura **Server-Only** sobre **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS v4**, **Zod**, **Cloudflare Turnstile** y **Appwrite Cloud (`node-appwrite`)**.

## Arquitectura de Optimización Extrema de Cuotas (Appwrite Free Tier)

Appwrite Cloud factura lecturas y escrituras **por documento/fila afectada**. Magic Barber implementa 6 estrategias de control de cuota:

1. **SDK Exclusivo de Servidor (`node-appwrite` + `server-only`):** Cero exposición del SDK cliente ni de consultas directas desde el navegador; `APPWRITE_API_KEY` permanece estrictamente en el servidor.
2. **Modelo Desnormalizado de Colección Única (`citas`):** El catálogo de servicios y tramos horarios vive tipado en `src/config/services.ts` (**0 lecturas** al cargar servicios).
3. **Control de Concurrencia Atómico sin Lectura Previa (`slot_key` Unique Index):** Inserción directa de `slot_key = "${fecha}_${hora}"`. Las colisiones concurrentes disparan `409 (document_already_exists)` a nivel de motor MariaDB. Al cancelar una cita, el barbero libera el hueco renombrando `slot_key = "cancelled_${docId}_${fecha}_${hora}"`.
4. **Caché Granular por Fecha (`unstable_cache` + `revalidateTag`):** `getBookedSlotsByDate(fecha)` usa `Query.equal('fecha', fecha)`, `Query.notEqual('estado', 'cancelada')`, `Query.select(['hora'])`, `Query.limit(50)` y `total: false` bajo la etiqueta `slots-${fecha}` (`revalidate: 3600`). Crear, confirmar o cancelar invalida exclusivamente `slots-${fecha}` y `admin-citas`.
5. **Paginación Estricta por Cursor en Panel Admin:** `Query.limit(25)` + `Query.cursorAfter(lastId)` (sin `Query.offset()`).
6. **Cron Job Anti-Pausa (`/api/keep-alive` + `vercel.json`):** Ejecutado cada 3 días con validación en tiempo constante de `Authorization: Bearer ${CRON_SECRET}` y lectura mínima de 1 fila (`Query.limit(1)`, `Query.select(['$id'])`, ~10 lecturas/mes).

## Puesta en Marcha

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.example .env.local

# 3. Aprovisionar colección `citas`, atributos, índice único `slot_key` y Team `Admins`
npm run setup:appwrite

# 4. Iniciar servidor de desarrollo
npm run dev
```

### Autorización del Barbero (`team:Admins`)
1. Crea el usuario del barbero en **Appwrite Console → Auth → Users**.
2. Añádelo al equipo **`Admins`** en **Appwrite Console → Auth → Teams → Admins** (creado automáticamente por `npm run setup:appwrite`).
3. Accede desde `/admin/login`.
