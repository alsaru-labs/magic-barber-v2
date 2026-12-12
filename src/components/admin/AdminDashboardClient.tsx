'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Loader2,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  Scissors,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  getAdminBookingsAction,
  logoutAdminAction,
  updateBookingStatusAction,
} from '@/app/actions/admin.actions';
import { AdminBarbersManager } from '@/components/admin/AdminBarbersManager';
import { BARBER_SHOP_CONFIG, getServiceByNameOrId } from '@/config/services';
import type {
  BarberoDTO,
  CitaDTO,
  CitaEstado,
} from '@/lib/schemas/booking.schema';
import type { AuthenticatedAdminDTO } from '@/lib/server/appwrite';

type AdminTab = 'agenda' | 'barberos';
type ViewMode = 'day' | 'week' | 'all';

interface AdminDashboardClientProps {
  readonly admin: AuthenticatedAdminDTO;
  readonly todayIso: string;
  readonly initialCitas: CitaDTO[];
  readonly initialNextCursor: string | null;
  readonly initialHasMore: boolean;
  readonly initialBarbers: BarberoDTO[];
}

function normalizeClientWhatsappPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 9 && /^[6789]/.test(digits)) {
    return `34${digits}`;
  }
  return digits;
}

function buildClientWhatsappLink(cita: CitaDTO): string {
  const cleanPhone = normalizeClientWhatsappPhone(cita.telefono);
  const [yyyy, mm, dd] = cita.fecha.split('-');
  const fechaHumana = `${dd}/${mm}/${yyyy}`;

  const statusText =
    cita.estado === 'confirmada'
      ? 'te confirmamos tu cita'
      : 'te escribimos respecto a tu reserva';

  const barberPart = cita.barberoNombre
    ? ` con *${cita.barberoNombre}*`
    : '';

  const msg = `Hola ${cita.nombre}, te escribimos de *${BARBER_SHOP_CONFIG.name}*: ${statusText} de *${cita.servicio}*${barberPart} para el día *${fechaHumana}* a las *${cita.hora} h*. ¡Te esperamos!`;

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
}

function formatIsoDateShort(fechaIso: string): string {
  const [yyyy, mm, dd] = fechaIso.split('-');
  if (!yyyy || !mm || !dd) return fechaIso;
  return `${dd}/${mm}/${yyyy}`;
}

const STATUS_BADGE_STYLES: Record<CitaEstado, string> = {
  pendiente: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  confirmada: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  cancelada: 'bg-zinc-800 text-zinc-400 border-zinc-700',
};

export function AdminDashboardClient({
  admin,
  todayIso,
  initialCitas,
  initialNextCursor,
  initialHasMore,
  initialBarbers,
}: AdminDashboardClientProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('agenda');
  const [barbers, setBarbers] = useState<BarberoDTO[]>(initialBarbers);
  const [barberoFilter, setBarberoFilter] = useState<string>('');

  const [mode, setMode] = useState<ViewMode>('day');
  const [fechaFilter, setFechaFilter] = useState<string>(todayIso);
  const [citas, setCitas] = useState<CitaDTO[]>(initialCitas);
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialNextCursor
  );
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const [isLoadingFilter, startFilterTransition] = useTransition();
  const [isLoadingMore, startMoreTransition] = useTransition();
  const [isLoggingOut, startLogoutTransition] = useTransition();

  const stats = useMemo(() => {
    let pendientes = 0;
    let confirmadas = 0;
    for (const c of citas) {
      if (c.estado === 'pendiente') pendientes += 1;
      if (c.estado === 'confirmada') confirmadas += 1;
    }
    return { total: citas.length, pendientes, confirmadas };
  }, [citas]);

  const activeBarbersCount = useMemo(
    () => barbers.filter((b) => b.estado === 'activo').length,
    [barbers]
  );

  const reloadFirstPage = (
    nextMode: ViewMode,
    nextFecha: string,
    nextBarberoId: string
  ) => {
    setErrorBanner(null);
    startFilterTransition(async () => {
      const response = await getAdminBookingsAction({
        mode: nextMode,
        fecha: nextMode === 'all' ? undefined : nextFecha,
        barberoId: nextBarberoId || undefined,
      });

      if (!response.ok) {
        setErrorBanner(response.error);
        return;
      }

      setCitas(response.data.citas);
      setNextCursor(response.data.nextCursor);
      setHasMore(response.data.hasMore);
    });
  };

  const handleModeChange = (nextMode: ViewMode) => {
    setMode(nextMode);
    reloadFirstPage(nextMode, fechaFilter, barberoFilter);
  };

  const handleDateChange = (nextFecha: string) => {
    if (!nextFecha) return;
    setFechaFilter(nextFecha);
    reloadFirstPage(mode, nextFecha, barberoFilter);
  };

  const handleBarberFilterChange = (nextBarberoId: string) => {
    setBarberoFilter(nextBarberoId);
    reloadFirstPage(mode, fechaFilter, nextBarberoId);
  };

  const handleLoadMoreCursor = () => {
    if (!nextCursor || !hasMore) return;
    setErrorBanner(null);

    startMoreTransition(async () => {
      const response = await getAdminBookingsAction({
        mode,
        fecha: mode === 'all' ? undefined : fechaFilter,
        barberoId: barberoFilter || undefined,
        lastId: nextCursor,
      });

      if (!response.ok) {
        setErrorBanner(response.error);
        return;
      }

      setCitas((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const incoming = response.data.citas.filter(
          (item) => !existingIds.has(item.id)
        );
        return [...prev, ...incoming];
      });
      setNextCursor(response.data.nextCursor);
      setHasMore(response.data.hasMore);
    });
  };

  const handleStatusUpdate = async (
    citaId: string,
    nuevoEstado: 'confirmada' | 'cancelada'
  ) => {
    setErrorBanner(null);
    setMutatingId(citaId);

    try {
      const response = await updateBookingStatusAction({
        citaId,
        estado: nuevoEstado,
      });

      if (!response.ok) {
        setErrorBanner(response.error);
        return;
      }

      setCitas((prev) =>
        prev.map((item) => (item.id === citaId ? response.data : item))
      );
    } finally {
      setMutatingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Cabecera destacada Liquid Glass del Barbero */}
      <header className="liquid-glass flex flex-col gap-4 rounded-3xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300">
              Team Admins · Sesión Verificada
            </span>
            <h1 className="mt-0.5 truncate text-xl font-semibold tracking-tight text-zinc-50">
              Panel de {admin.name}
            </h1>
            <p className="truncate text-xs text-zinc-400">{admin.email}</p>
          </div>

          <button
            id="btn-admin-logout"
            type="button"
            disabled={isLoggingOut}
            onClick={() =>
              startLogoutTransition(async () => {
                await logoutAdminAction();
              })
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900/80 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
          >
            {isLoggingOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span>Salir</span>
          </button>
        </div>

        {/* Resumen rápido */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-zinc-950/65 border border-white/10 px-3 py-2.5">
            <p className="text-[11px] text-zinc-400">Citas vista</p>
            <p className="mt-0.5 text-lg font-semibold text-zinc-50">
              {stats.total}
            </p>
          </div>
          <div className="rounded-2xl bg-zinc-950/65 border border-white/10 px-3 py-2.5">
            <p className="text-[11px] text-amber-300/90">Pendientes</p>
            <p className="mt-0.5 text-lg font-semibold text-amber-300">
              {stats.pendientes}
            </p>
          </div>
          <div className="rounded-2xl bg-zinc-950/65 border border-white/10 px-3 py-2.5">
            <p className="text-[11px] text-emerald-300/90">Barberos activos</p>
            <p className="mt-0.5 text-lg font-semibold text-emerald-300">
              {activeBarbersCount}/{barbers.length}
            </p>
          </div>
        </div>
      </header>

      {/* Selector principal de módulo: Agenda de Citas vs Equipo de Barberos */}
      <div
        role="tablist"
        aria-label="Secciones de administración"
        className="matte-panel grid grid-cols-2 gap-1.5 rounded-2xl p-1.5"
      >
        <button
          id="tab-admin-agenda"
          type="button"
          role="tab"
          aria-selected={activeTab === 'agenda'}
          onClick={() => setActiveTab('agenda')}
          className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-semibold transition-colors ${
            activeTab === 'agenda'
              ? 'bg-amber-400 text-zinc-950'
              : 'text-zinc-300 hover:bg-zinc-900'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>Agenda de Citas</span>
        </button>

        <button
          id="tab-admin-barberos"
          type="button"
          role="tab"
          aria-selected={activeTab === 'barberos'}
          onClick={() => setActiveTab('barberos')}
          className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-semibold transition-colors ${
            activeTab === 'barberos'
              ? 'bg-amber-400 text-zinc-950'
              : 'text-zinc-300 hover:bg-zinc-900'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Barberos ({barbers.length})</span>
        </button>
      </div>

      {activeTab === 'barberos' ? (
        <AdminBarbersManager
          barbers={barbers}
          onBarbersChange={(nextList) => {
            setBarbers(nextList);
            if (
              barberoFilter &&
              !nextList.some((item) => item.id === barberoFilter)
            ) {
              handleBarberFilterChange('');
            }
          }}
        />
      ) : (
        <>
          {/* Controles de vista Diaria / Semanal / Historial, Fecha y Filtro por Barbero */}
          <section
            aria-label="Filtros de agenda"
            className="matte-panel flex flex-col gap-3 rounded-2xl p-3.5"
          >
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-950 p-1">
              {(
                [
                  { id: 'day', label: 'Diaria' },
                  { id: 'week', label: 'Semanal' },
                  { id: 'all', label: 'Historial' },
                ] as const
              ).map((tab) => {
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`btn-view-mode-${tab.id}`}
                    type="button"
                    onClick={() => handleModeChange(tab.id)}
                    className={`rounded-lg py-2 px-2 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-amber-400 font-semibold text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {mode !== 'all' && (
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-400" />
                  <input
                    id="admin-date-filter"
                    type="date"
                    value={fechaFilter}
                    onChange={(e) => handleDateChange(e.target.value)}
                    aria-label="Filtrar por fecha"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 pl-9 pr-3 text-xs font-medium text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <button
                  id="btn-filter-today"
                  type="button"
                  onClick={() => handleDateChange(todayIso)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                >
                  Hoy
                </button>

                <button
                  id="btn-refresh-bookings"
                  type="button"
                  disabled={isLoadingFilter}
                  onClick={() =>
                    reloadFirstPage(mode, fechaFilter, barberoFilter)
                  }
                  aria-label="Actualizar citas"
                  className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${
                      isLoadingFilter ? 'animate-spin text-amber-300' : ''
                    }`}
                  />
                </button>
              </div>
            )}

            {barbers.length > 0 && (
              <div
                aria-label="Filtrar agenda por barbero"
                className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleBarberFilterChange('')}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                    barberoFilter === ''
                      ? 'border-amber-300 bg-amber-400/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Todos los barberos
                </button>
                {barbers.map((barber) => {
                  const selected = barberoFilter === barber.id;
                  return (
                    <button
                      key={barber.id}
                      type="button"
                      onClick={() => handleBarberFilterChange(barber.id)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-amber-300 bg-amber-400/15 text-amber-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {barber.nombre}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {errorBanner && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/50 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorBanner}</span>
            </div>
          )}

          {/* Listado de citas sobre superficie limpia de alto contraste (60fps en móvil) */}
          <section
            aria-label="Citas agendadas"
            className={`flex flex-col gap-3 transition-opacity ${
              isLoadingFilter ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {citas.length === 0 ? (
              <div className="matte-panel flex flex-col items-center justify-center gap-2 rounded-2xl px-6 py-12 text-center">
                <CalendarDays className="h-7 w-7 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-200">
                  Sin citas en este tramo
                </p>
                <p className="max-w-xs text-xs text-zinc-400">
                  {mode === 'day'
                    ? `No hay reservas registradas para el ${formatIsoDateShort(fechaFilter)}.`
                    : mode === 'week'
                      ? `No hay reservas en los 7 días desde el ${formatIsoDateShort(fechaFilter)}.`
                      : 'Todavía no se han registrado citas en la base de datos.'}
                </p>
              </div>
            ) : (
              citas.map((cita) => {
                const catalogMatch = getServiceByNameOrId(cita.servicio);
                const isMutating = mutatingId === cita.id;

                return (
                  <article
                    key={cita.id}
                    id={`admin-cita-card-${cita.id}`}
                    className="matte-panel flex flex-col gap-3.5 rounded-2xl p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-xl bg-zinc-950 border border-zinc-800 px-2.5 py-1 font-mono text-xs font-semibold text-amber-300">
                          <Clock className="h-3 w-3" />
                          {cita.hora}
                        </span>
                        {mode !== 'day' && (
                          <span className="rounded-xl bg-zinc-950 border border-zinc-800 px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                            {formatIsoDateShort(cita.fecha)}
                          </span>
                        )}
                        {cita.barberoNombre && (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-zinc-950 border border-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200">
                            <User className="h-3 w-3 text-amber-400" />
                            {cita.barberoNombre}
                          </span>
                        )}
                      </div>

                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${
                          STATUS_BADGE_STYLES[cita.estado]
                        }`}
                      >
                        {cita.estado}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      <h2 className="text-base font-semibold tracking-tight text-zinc-50">
                        {cita.nombre} {cita.apellidos}
                      </h2>
                      <p className="inline-flex items-center gap-1.5 text-xs text-zinc-300">
                        <Scissors className="h-3.5 w-3.5 text-amber-400/90" />
                        <span>
                          {cita.servicio}
                          {catalogMatch
                            ? ` · ${catalogMatch.priceEur} € (${catalogMatch.durationMinutes} min)`
                            : ` (${cita.duracionMin} min)`}
                        </span>
                      </p>
                      <p className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                        <Phone className="h-3.5 w-3.5 text-zinc-500" />
                        <span>{cita.telefono}</span>
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-0.5">
                      <a
                        id={`btn-whatsapp-client-${cita.id}`}
                        href={buildClientWhatsappLink(cita)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 px-2 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </a>

                      <button
                        id={`btn-confirm-cita-${cita.id}`}
                        type="button"
                        disabled={isMutating || cita.estado === 'confirmada'}
                        onClick={() =>
                          handleStatusUpdate(cita.id, 'confirmada')
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-400/15 py-2.5 px-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isMutating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Confirmar</span>
                      </button>

                      <button
                        id={`btn-cancel-cita-${cita.id}`}
                        type="button"
                        disabled={isMutating || cita.estado === 'cancelada'}
                        onClick={() => handleStatusUpdate(cita.id, 'cancelada')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 py-2.5 px-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isMutating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <X className="h-3.5 w-3.5" />
                        )}
                        <span>Cancelar</span>
                      </button>
                    </div>
                  </article>
                );
              })
            )}

            {/* Paginación estricta por cursor (Query.cursorAfter(lastId), 25 por lote) */}
            {hasMore && nextCursor && (
              <button
                id="btn-load-more-cursor"
                type="button"
                disabled={isLoadingMore}
                onClick={handleLoadMoreCursor}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 py-3.5 px-4 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:text-zinc-50 disabled:opacity-50"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
                    <span>Cargando siguiente bloque…</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4 text-amber-400" />
                    <span>Cargar siguientes 25 citas</span>
                  </>
                )}
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
