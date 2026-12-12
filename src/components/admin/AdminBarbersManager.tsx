'use client';

import { useState, useTransition } from 'react';
import {
  AlertCircle,
  Briefcase,
  CalendarOff,
  Check,
  Loader2,
  Phone,
  Plus,
  Stethoscope,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createBarberAction,
  deleteBarberAction,
  updateBarberStatusAction,
} from '@/app/actions/admin.actions';
import { getBarberInitials } from '@/lib/availability';
import type { BarberoDTO, BarberoEstado } from '@/lib/schemas/booking.schema';

interface AdminBarbersManagerProps {
  readonly barbers: BarberoDTO[];
  readonly onBarbersChange: (nextBarbers: BarberoDTO[]) => void;
}

function formatIsoDateHuman(fechaIso: string | null): string {
  if (!fechaIso) return '';
  const [yyyy, mm, dd] = fechaIso.split('-');
  if (!yyyy || !mm || !dd) return fechaIso;
  return `${dd}/${mm}/${yyyy}`;
}

function formatAbsenceSummary(barber: BarberoDTO): string {
  if (barber.estado === 'activo') return 'Disponible para reservas';

  const prefix =
    barber.estado === 'vacaciones' ? 'De vacaciones' : 'De baja';
  const desde = formatIsoDateHuman(barber.ausenciaDesde);
  const hasta = formatIsoDateHuman(barber.ausenciaHasta);

  if (desde && hasta) return `${prefix} · ${desde} al ${hasta}`;
  if (desde) return `${prefix} · desde ${desde}`;
  if (hasta) return `${prefix} · hasta ${hasta}`;
  return `${prefix} · indefinido`;
}

const BARBER_STATUS_BADGE: Record<BarberoEstado, string> = {
  activo: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  vacaciones: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
  baja: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

const BARBER_STATUS_LABEL: Record<BarberoEstado, string> = {
  activo: 'Activo',
  vacaciones: 'Vacaciones',
  baja: 'De baja',
};

export function AdminBarbersManager({
  barbers,
  onBarbersChange,
}: AdminBarbersManagerProps) {
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(
    barbers.length === 0
  );
  const [nombre, setNombre] = useState('');
  const [especialidad, setEspecialidad] = useState('');
  const [telefono, setTelefono] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState<
    Record<string, string>
  >({});

  // Estado del editor inline de ausencia (vacaciones / baja) por barbero
  const [editingAbsenceId, setEditingAbsenceId] = useState<string | null>(null);
  const [draftEstado, setDraftEstado] = useState<'vacaciones' | 'baja'>(
    'vacaciones'
  );
  const [draftDesde, setDraftDesde] = useState('');
  const [draftHasta, setDraftHasta] = useState('');
  const [draftNota, setDraftNota] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mutatingBarberId, setMutatingBarberId] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const [isCreating, startCreateTransition] = useTransition();

  const sortByNombre = (items: BarberoDTO[]): BarberoDTO[] =>
    [...items].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  const handleCreateSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setCreateFieldErrors({});

    startCreateTransition(async () => {
      const response = await createBarberAction({
        nombre,
        especialidad,
        telefono,
      });

      if (!response.ok) {
        if (response.fieldErrors) {
          setCreateFieldErrors(response.fieldErrors);
        }
        setFeedbackError(response.error);
        return;
      }

      const nextList = sortByNombre([...barbers, response.data]);
      onBarbersChange(nextList);
      setNombre('');
      setEspecialidad('');
      setTelefono('');
      setIsCreateOpen(false);
      setFeedbackSuccess(`${response.data.nombre} ha sido dado de alta.`);
    });
  };

  const openAbsenceEditor = (
    barber: BarberoDTO,
    targetEstado: 'vacaciones' | 'baja'
  ) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConfirmDeleteId(null);
    setEditingAbsenceId(barber.id);
    setDraftEstado(targetEstado);
    setDraftDesde(barber.ausenciaDesde ?? '');
    setDraftHasta(barber.ausenciaHasta ?? '');
    setDraftNota(barber.notaAusencia ?? '');
  };

  const handleSetActivoImmediate = async (barber: BarberoDTO) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setEditingAbsenceId(null);

    if (barber.estado === 'activo') return;

    setMutatingBarberId(barber.id);
    try {
      const response = await updateBarberStatusAction({
        barberoId: barber.id,
        estado: 'activo',
      });

      if (!response.ok) {
        setFeedbackError(response.error);
        return;
      }

      onBarbersChange(
        barbers.map((item) => (item.id === barber.id ? response.data : item))
      );
      setFeedbackSuccess(`${barber.nombre} vuelve a estar activo para citas.`);
    } finally {
      setMutatingBarberId(null);
    }
  };

  const handleSaveAbsence = async (barberId: string) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setMutatingBarberId(barberId);

    try {
      const response = await updateBarberStatusAction({
        barberoId: barberId,
        estado: draftEstado,
        ausenciaDesde: draftDesde,
        ausenciaHasta: draftHasta,
        notaAusencia: draftNota,
      });

      if (!response.ok) {
        setFeedbackError(response.error);
        return;
      }

      onBarbersChange(
        barbers.map((item) => (item.id === barberId ? response.data : item))
      );
      setEditingAbsenceId(null);
      setFeedbackSuccess(
        `Estado de ${response.data.nombre} actualizado a ${
          draftEstado === 'vacaciones' ? 'vacaciones' : 'baja'
        }.`
      );
    } finally {
      setMutatingBarberId(null);
    }
  };

  const handleDeleteBarber = async (barber: BarberoDTO) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setMutatingBarberId(barber.id);

    try {
      const response = await deleteBarberAction({ barberoId: barber.id });
      if (!response.ok) {
        setFeedbackError(response.error);
        return;
      }

      const nextList = barbers.filter((item) => item.id !== barber.id);
      onBarbersChange(nextList);
      setConfirmDeleteId(null);
      setFeedbackSuccess(`${barber.nombre} ha sido eliminado del equipo.`);
    } finally {
      setMutatingBarberId(null);
    }
  };

  return (
    <section aria-label="Gestión de barberos" className="flex flex-col gap-4">
      {/* Cabecera de acción para dar de alta barberos */}
      <div className="matte-panel flex items-center justify-between gap-3 rounded-2xl p-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">
            Plantilla de Barberos ({barbers.length})
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Da de alta profesionales y gestiona vacaciones o bajas médicas.
          </p>
        </div>

        <button
          id="btn-toggle-create-barber"
          type="button"
          onClick={() => {
            setFeedbackError(null);
            setFeedbackSuccess(null);
            setIsCreateOpen((prev) => !prev);
          }}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
            isCreateOpen
              ? 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
              : 'liquid-glass-cta'
          }`}
        >
          {isCreateOpen ? (
            <>
              <X className="h-3.5 w-3.5" />
              <span>Cerrar</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              <span>Alta barbero</span>
            </>
          )}
        </button>
      </div>

      {feedbackError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/50 px-4 py-3 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{feedbackError}</span>
        </div>
      )}

      {feedbackSuccess && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200"
        >
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{feedbackSuccess}</span>
        </div>
      )}

      {/* Formulario de alta de nuevo barbero */}
      {isCreateOpen && (
        <form
          id="form-create-barber"
          onSubmit={handleCreateSubmit}
          noValidate
          className="liquid-glass flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-amber-300" />
            <h3 className="text-sm font-semibold text-zinc-50">
              Dar de alta nuevo barbero
            </h3>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="input-barber-nombre"
              className="text-xs font-medium text-zinc-200"
            >
              Nombre del barbero *
            </label>
            <input
              id="input-barber-nombre"
              type="text"
              required
              maxLength={80}
              placeholder="Ej. Carlos Mendoza"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
            {createFieldErrors.nombre && (
              <p className="text-xs text-rose-300">{createFieldErrors.nombre}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="input-barber-especialidad"
                className="text-xs font-medium text-zinc-200"
              >
                Especialidad (opcional)
              </label>
              <input
                id="input-barber-especialidad"
                type="text"
                maxLength={100}
                placeholder="Ej. Degradados & Navaja"
                value={especialidad}
                onChange={(e) => setEspecialidad(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              {createFieldErrors.especialidad && (
                <p className="text-xs text-rose-300">
                  {createFieldErrors.especialidad}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="input-barber-telefono"
                className="text-xs font-medium text-zinc-200"
              >
                WhatsApp directo (opcional)
              </label>
              <input
                id="input-barber-telefono"
                type="tel"
                inputMode="tel"
                maxLength={25}
                placeholder="Ej. +34 612 345 678"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              {createFieldErrors.telefono && (
                <p className="text-xs text-rose-300">
                  {createFieldErrors.telefono}
                </p>
              )}
            </div>
          </div>

          <p className="text-[11px] text-zinc-400">
            Si dejas el WhatsApp vacío, las confirmaciones de sus citas usarán el
            número general de la barbería.
          </p>

          <button
            id="btn-submit-create-barber"
            type="submit"
            disabled={isCreating}
            className="liquid-glass-cta mt-1 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-semibold"
          >
            {isCreating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Guardando barbero…</span>
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                <span>Guardar y activar barbero</span>
              </>
            )}
          </button>
        </form>
      )}

      {/* Listado de barberos dados de alta */}
      {barbers.length === 0 ? (
        <div className="matte-panel flex flex-col items-center justify-center gap-2 rounded-2xl px-6 py-10 text-center">
          <Users className="h-7 w-7 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-200">
            Aún no hay barberos registrados
          </p>
          <p className="max-w-xs text-xs text-zinc-400">
            Da de alta a los barberos del equipo para que los clientes puedan
            elegir profesional y consultar su disponibilidad real.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {barbers.map((barber) => {
            const isMutating = mutatingBarberId === barber.id;
            const isEditingAbsence = editingAbsenceId === barber.id;
            const isConfirmingDelete = confirmDeleteId === barber.id;

            return (
              <article
                key={barber.id}
                id={`admin-barber-card-${barber.id}`}
                className="matte-panel flex flex-col gap-3.5 rounded-2xl p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-400/10 font-semibold text-xs text-amber-300">
                      {getBarberInitials(barber.nombre)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-zinc-50">
                        {barber.nombre}
                      </h3>
                      {barber.especialidad ? (
                        <p className="mt-0.5 inline-flex items-center gap-1 truncate text-xs text-zinc-400">
                          <Briefcase className="h-3 w-3 shrink-0 text-zinc-500" />
                          <span className="truncate">{barber.especialidad}</span>
                        </p>
                      ) : (
                        <p className="mt-0.5 text-xs text-zinc-500">
                          Barbero profesional
                        </p>
                      )}
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      BARBER_STATUS_BADGE[barber.estado]
                    }`}
                  >
                    {BARBER_STATUS_LABEL[barber.estado]}
                  </span>
                </div>

                {/* Detalle de disponibilidad actual, teléfono y notas */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    {barber.estado === 'activo' ? (
                      <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <CalendarOff className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span>{formatAbsenceSummary(barber)}</span>
                  </span>

                  {barber.telefono && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                      <Phone className="h-3 w-3 text-zinc-500" />
                      {barber.telefono}
                    </span>
                  )}
                </div>

                {barber.notaAusencia && barber.estado !== 'activo' && (
                  <p className="text-xs italic text-zinc-400 px-1">
                    Nota: “{barber.notaAusencia}”
                  </p>
                )}

                {/* Controles táctiles de estado: Activo / Vacaciones / De baja */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    id={`btn-barber-activo-${barber.id}`}
                    type="button"
                    disabled={isMutating}
                    onClick={() => handleSetActivoImmediate(barber)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors ${
                      barber.estado === 'activo' && !isEditingAbsence
                        ? 'border-emerald-400/45 bg-emerald-400/15 text-emerald-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {isMutating && !isEditingAbsence ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5" />
                    )}
                    <span>Activo</span>
                  </button>

                  <button
                    id={`btn-barber-vacaciones-${barber.id}`}
                    type="button"
                    disabled={isMutating}
                    onClick={() => openAbsenceEditor(barber, 'vacaciones')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors ${
                      (isEditingAbsence && draftEstado === 'vacaciones') ||
                      (!isEditingAbsence && barber.estado === 'vacaciones')
                        ? 'border-sky-400/45 bg-sky-400/15 text-sky-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Vacaciones</span>
                  </button>

                  <button
                    id={`btn-barber-baja-${barber.id}`}
                    type="button"
                    disabled={isMutating}
                    onClick={() => openAbsenceEditor(barber, 'baja')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors ${
                      (isEditingAbsence && draftEstado === 'baja') ||
                      (!isEditingAbsence && barber.estado === 'baja')
                        ? 'border-rose-500/45 bg-rose-500/15 text-rose-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <Stethoscope className="h-3.5 w-3.5" />
                    <span>De baja</span>
                  </button>
                </div>

                {/* Panel desplegable para configurar rango de fechas de vacaciones o baja */}
                {isEditingAbsence && (
                  <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/25 bg-zinc-950/90 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-300">
                        {draftEstado === 'vacaciones'
                          ? 'Configurar periodo de vacaciones'
                          : 'Configurar baja / ausencia'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingAbsenceId(null)}
                        className="text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        Cancelar
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`absence-from-${barber.id}`}
                          className="text-[11px] text-zinc-400"
                        >
                          Desde (opcional)
                        </label>
                        <input
                          id={`absence-from-${barber.id}`}
                          type="date"
                          value={draftDesde}
                          onChange={(e) => setDraftDesde(e.target.value)}
                          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`absence-to-${barber.id}`}
                          className="text-[11px] text-zinc-400"
                        >
                          Hasta (opcional)
                        </label>
                        <input
                          id={`absence-to-${barber.id}`}
                          type="date"
                          value={draftHasta}
                          onChange={(e) => setDraftHasta(e.target.value)}
                          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`absence-note-${barber.id}`}
                        className="text-[11px] text-zinc-400"
                      >
                        Nota interna (opcional)
                      </label>
                      <input
                        id={`absence-note-${barber.id}`}
                        type="text"
                        maxLength={120}
                        placeholder={
                          draftEstado === 'vacaciones'
                            ? 'Ej. Vacaciones de Navidad'
                            : 'Ej. Baja médica temporal'
                        }
                        value={draftNota}
                        onChange={(e) => setDraftNota(e.target.value)}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <p className="text-[11px] leading-relaxed text-zinc-400">
                      Si dejas las fechas en blanco, quedará bloqueado desde este
                      momento para todos los días hasta que pulses{' '}
                      <strong className="text-zinc-200">Activo</strong>. Si eliges
                      fechas, solo se bloqueará durante ese intervalo.
                    </p>

                    <button
                      id={`btn-save-absence-${barber.id}`}
                      type="button"
                      disabled={isMutating}
                      onClick={() => handleSaveAbsence(barber.id)}
                      className="liquid-glass-cta flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 px-4 text-xs font-semibold"
                    >
                      {isMutating ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Guardando…</span>
                        </>
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {draftEstado === 'vacaciones'
                              ? 'Confirmar vacaciones'
                              : 'Confirmar baja'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Pie con opción segura en 2 pasos para eliminar barbero */}
                <div className="flex items-center justify-end border-t border-zinc-800/70 pt-2">
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-rose-300">
                        ¿Eliminar del equipo?
                      </span>
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleDeleteBarber(barber)}
                        className="rounded-lg bg-rose-500/20 border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
                      >
                        Sí, eliminar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-zinc-800 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      id={`btn-delete-barber-${barber.id}`}
                      type="button"
                      onClick={() => {
                        setEditingAbsenceId(null);
                        setConfirmDeleteId(barber.id);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition-colors hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Dar de baja definitiva</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
