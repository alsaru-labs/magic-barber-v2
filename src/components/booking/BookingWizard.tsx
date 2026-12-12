'use client';

import { useCallback, useMemo, useState, useTransition } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  Shield,
  Sparkles,
  User,
} from 'lucide-react';
import {
  createBookingAction,
  getBookedSlotsByDate,
} from '@/app/actions/booking.actions';
import {
  type BarberService,
  BUSINESS_TIME_SLOTS,
  type DateOption,
  getServiceById,
  isPastTimeSlot,
  SERVICES_CATALOG,
} from '@/config/services';
import {
  type BookingConfirmationDTO,
  CreateBookingSchema,
  extractZodFieldErrors,
} from '@/lib/schemas/booking.schema';
import { TurnstileWidget } from '@/components/booking/TurnstileWidget';

type WizardStep = 1 | 2 | 3;

interface BookingWizardProps {
  readonly availableDates: DateOption[];
  readonly initialFecha: string;
  readonly initialBookedSlots: string[];
  readonly preselectedServiceId?: string;
}

export function BookingWizard({
  availableDates,
  initialFecha,
  initialBookedSlots,
  preselectedServiceId,
}: BookingWizardProps) {
  const validPreselected = useMemo(
    () =>
      preselectedServiceId && getServiceById(preselectedServiceId)
        ? preselectedServiceId
        : SERVICES_CATALOG.find((s) => s.featured)?.id ?? SERVICES_CATALOG[0].id,
    [preselectedServiceId]
  );

  const [step, setStep] = useState<WizardStep>(
    preselectedServiceId && getServiceById(preselectedServiceId) ? 2 : 1
  );
  const [selectedServiceId, setSelectedServiceId] =
    useState<string>(validPreselected);
  const [selectedFecha, setSelectedFecha] = useState<string>(initialFecha);
  const [selectedHora, setSelectedHora] = useState<string>('');
  const [bookedSlots, setBookedSlots] = useState<string[]>(initialBookedSlots);

  const [nombre, setNombre] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [telefono, setTelefono] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetCount, setTurnstileResetCount] = useState(0);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<BookingConfirmationDTO | null>(null);

  const [isLoadingSlots, startSlotsTransition] = useTransition();
  const [isSubmitting, startSubmitTransition] = useTransition();

  const selectedService: BarberService =
    getServiceById(selectedServiceId) ?? SERVICES_CATALOG[0];

  const selectedDateObj: DateOption | undefined = useMemo(
    () => availableDates.find((d) => d.fecha === selectedFecha),
    [availableDates, selectedFecha]
  );

  const bookedSet = useMemo(() => new Set(bookedSlots), [bookedSlots]);

  const handleSelectDate = (nuevaFecha: string) => {
    if (nuevaFecha === selectedFecha) return;
    setSelectedFecha(nuevaFecha);
    setSelectedHora('');
    setBannerError(null);

    startSlotsTransition(async () => {
      const occupied = await getBookedSlotsByDate(nuevaFecha);
      setBookedSlots(occupied);
    });
  };

  const handleTurnstileVerify = useCallback((token: string) => {
    setTurnstileToken(token);
    setFieldErrors((prev) => {
      if (!prev.turnstileToken) return prev;
      const next = { ...prev };
      delete next.turnstileToken;
      return next;
    });
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken('');
  }, []);

  const handleConfirmBooking = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBannerError(null);

    const payload = {
      nombre,
      apellidos,
      telefono,
      servicioId: selectedService.id,
      fecha: selectedFecha,
      hora: selectedHora,
      turnstileToken,
    };

    const clientValidation = CreateBookingSchema.safeParse(payload);
    if (!clientValidation.success) {
      setFieldErrors(extractZodFieldErrors(clientValidation.error.issues));
      return;
    }

    setFieldErrors({});

    startSubmitTransition(async () => {
      const response = await createBookingAction(clientValidation.data);

      if (response.ok) {
        setConfirmation(response.data);
        return;
      }

      // El token de Turnstile es de un solo uso: reiniciamos el widget ante cualquier fallo
      setTurnstileToken('');
      setTurnstileResetCount((c) => c + 1);

      if (response.fieldErrors) {
        setFieldErrors(response.fieldErrors);
      }

      if (response.code === 'SLOT_TAKEN') {
        const refreshedSlots = await getBookedSlotsByDate(selectedFecha);
        setBookedSlots(refreshedSlots);
        setSelectedHora('');
        setBannerError(response.error);
        setStep(2);
        return;
      }

      setBannerError(response.error);
    });
  };

  const handleResetForNewBooking = () => {
    setConfirmation(null);
    setSelectedHora('');
    setTurnstileToken('');
    setTurnstileResetCount((c) => c + 1);
    setBannerError(null);
    setFieldErrors({});
    setStep(1);

    startSlotsTransition(async () => {
      const refreshed = await getBookedSlotsByDate(selectedFecha);
      setBookedSlots(refreshed);
    });
  };

  // ============================================================================
  // MODAL / TARJETA DESTACADA DE CONFIRMACIÓN (Liquid Glass High-Value Surface)
  // ============================================================================
  if (confirmation) {
    const shortRef = confirmation.cita.id.slice(-6).toUpperCase();

    return (
      <section
        id="booking-confirmation-card"
        aria-live="polite"
        className="liquid-glass relative overflow-hidden rounded-3xl p-6 sm:p-8"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-400/15 border border-emerald-400/30 text-emerald-300">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <span className="rounded-full bg-zinc-900/90 border border-white/10 px-3 py-1 font-mono text-xs text-zinc-300">
            REF #{shortRef}
          </span>
        </div>

        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-zinc-50">
          Solicitud registrada
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
          Tu hueco ha quedado bloqueado con estado{' '}
          <span className="font-medium text-amber-300">pendiente</span>. Pulsa el
          botón inferior para enviar el mensaje pre-rellenado de confirmación por
          WhatsApp en un toque.
        </p>

        <dl className="matte-panel mt-6 divide-y divide-zinc-800/80 rounded-2xl px-4 py-1 text-sm">
          <div className="flex items-center justify-between py-3">
            <dt className="text-zinc-400">Servicio</dt>
            <dd className="font-medium text-zinc-100 text-right">
              {selectedService.name} · {selectedService.priceEur} €
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-zinc-400">Fecha y hora</dt>
            <dd className="font-medium text-amber-300 text-right">
              {selectedDateObj?.fullLabel ?? confirmation.cita.fecha} ·{' '}
              {confirmation.cita.hora} h
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-zinc-400">Cliente</dt>
            <dd className="font-medium text-zinc-100 text-right">
              {confirmation.cita.nombre} {confirmation.cita.apellidos}
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-col gap-3">
          <a
            id="btn-whatsapp-confirm"
            href={confirmation.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="liquid-glass-cta flex w-full items-center justify-center gap-2.5 rounded-2xl px-5 py-4 text-sm font-semibold tracking-tight"
          >
            <MessageCircle className="h-5 w-5" />
            <span>Confirmar ahora por WhatsApp</span>
          </a>

          <button
            id="btn-new-booking"
            type="button"
            onClick={handleResetForNewBooking}
            className="w-full rounded-2xl border border-zinc-800 bg-zinc-900/90 px-4 py-3.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
          >
            Realizar otra reserva
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Indicador compacto de progreso en 3 pasos */}
      <ol
        aria-label="Pasos de reserva"
        className="matte-panel grid grid-cols-3 gap-1.5 rounded-2xl p-1.5"
      >
        {(
          [
            { num: 1, label: 'Servicio' },
            { num: 2, label: 'Horario' },
            { num: 3, label: 'Tus datos' },
          ] as const
        ).map((item) => {
          const isCurrent = step === item.num;
          const isCompleted = step > item.num;
          const canNavigate =
            item.num === 1 ||
            (item.num === 2 && Boolean(selectedServiceId)) ||
            (item.num === 3 && Boolean(selectedServiceId && selectedHora));

          return (
            <li key={item.num}>
              <button
                id={`wizard-step-tab-${item.num}`}
                type="button"
                disabled={!canNavigate}
                onClick={() => {
                  setBannerError(null);
                  setStep(item.num);
                }}
                className={`flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'bg-zinc-800/95 text-zinc-50 border border-white/10'
                    : isCompleted
                      ? 'text-amber-300 hover:bg-zinc-900'
                      : 'text-zinc-500 disabled:cursor-not-allowed'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                    isCurrent
                      ? 'bg-amber-400 text-zinc-950'
                      : isCompleted
                        ? 'bg-amber-400/20 text-amber-300'
                        : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {isCompleted ? <Check className="h-2.5 w-2.5" /> : item.num}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {bannerError && (
        <div
          id="booking-error-banner"
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-rose-500/35 bg-rose-950/50 px-4 py-3.5 text-xs leading-relaxed text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{bannerError}</span>
        </div>
      )}

      {/* ======================================================================
          PASO 1: SELECCIÓN DE SERVICIO (0 lecturas a Appwrite Cloud)
          ====================================================================== */}
      {step === 1 && (
        <section aria-labelledby="step-1-heading" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between">
            <h2
              id="step-1-heading"
              className="text-base font-semibold tracking-tight text-zinc-100"
            >
              Elige tu ritual
            </h2>
            <span className="text-xs text-zinc-400">Precios IVA incl.</span>
          </div>

          <div role="radiogroup" aria-label="Catálogo de servicios" className="flex flex-col gap-3">
            {SERVICES_CATALOG.map((service) => {
              const isSelected = service.id === selectedServiceId;

              return (
                <button
                  key={service.id}
                  id={`service-option-${service.id}`}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelectedServiceId(service.id)}
                  className={`group relative flex w-full flex-col gap-2.5 rounded-2xl p-4 text-left transition-all ${
                    service.featured && isSelected
                      ? 'liquid-glass border-amber-300/45'
                      : isSelected
                        ? 'bg-zinc-900 border border-amber-400/55 shadow-[0_10px_28px_-12px_rgba(245,158,11,0.28)]'
                        : 'matte-panel hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold tracking-tight text-zinc-50">
                          {service.name}
                        </span>
                        {service.featured && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-300/30 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            <Sparkles className="h-2.5 w-2.5" />
                            Recomendado
                          </span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-zinc-400">
                        {service.description}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-end">
                      <span className="text-lg font-semibold tracking-tight text-zinc-50">
                        {service.priceEur} €
                      </span>
                      <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-zinc-400">
                        <Clock className="h-3 w-3 text-zinc-500" />
                        {service.durationMinutes} min
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            id="btn-continue-to-step-2"
            type="button"
            onClick={() => setStep(2)}
            className="liquid-glass-cta mt-1 flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-semibold tracking-tight"
          >
            <span>Elegir fecha y hora</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </section>
      )}

      {/* ======================================================================
          PASO 2: CALENDARIO HORIZONTAL + GRILLA DE HORAS (Superficie Mate 60fps)
          ====================================================================== */}
      {step === 2 && (
        <section aria-labelledby="step-2-heading" className="flex flex-col gap-5">
          {/* Resumen flotante compacto del servicio elegido */}
          <div className="liquid-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">
                Servicio seleccionado
              </p>
              <p className="truncate text-sm font-semibold text-zinc-50">
                {selectedService.name} · {selectedService.priceEur} € (
                {selectedService.durationMinutes} min)
              </p>
            </div>
            <button
              id="btn-change-service"
              type="button"
              onClick={() => setStep(1)}
              className="shrink-0 rounded-xl border border-white/15 bg-zinc-900/75 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Cambiar
            </button>
          </div>

          {/* Selector horizontal táctil de fechas */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2
                id="step-2-heading"
                className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100"
              >
                <Calendar className="h-4 w-4 text-amber-400" />
                <span>Selecciona día</span>
              </h2>
              <span className="text-xs text-zinc-400">
                {selectedDateObj?.fullLabel}
              </span>
            </div>

            <div
              role="listbox"
              aria-label="Días disponibles"
              className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 py-0.5"
            >
              {availableDates.map((day) => {
                const isSelected = day.fecha === selectedFecha;

                return (
                  <button
                    key={day.fecha}
                    id={`date-pill-${day.fecha}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectDate(day.fecha)}
                    className={`flex min-w-[66px] shrink-0 snap-start flex-col items-center justify-center rounded-2xl border py-2.5 px-2.5 transition-colors ${
                      isSelected
                        ? 'border-amber-300 bg-amber-400 text-zinc-950 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    <span
                      className={`text-[10px] uppercase tracking-wider ${
                        isSelected ? 'text-zinc-900' : 'text-zinc-400'
                      }`}
                    >
                      {day.isToday ? 'Hoy' : day.weekdayShort}
                    </span>
                    <span className="mt-0.5 text-lg font-bold leading-none">
                      {day.dayNumber}
                    </span>
                    <span
                      className={`mt-1 text-[10px] ${
                        isSelected ? 'text-zinc-900/85' : 'text-zinc-500'
                      }`}
                    >
                      {day.monthShort}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grilla densa de horas (10:00 a 20:00 cada 30 min) sobre superficie limpia sin blur */}
          <div className="matte-panel flex flex-col gap-3.5 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                <Clock className="h-4 w-4 text-amber-400" />
                <span>Horas disponibles</span>
              </h3>
              {isLoadingSlots ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-amber-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Actualizando…
                </span>
              ) : (
                <span className="text-[11px] text-zinc-400">
                  Tramos de 30 min
                </span>
              )}
            </div>

            <div
              role="radiogroup"
              aria-label="Tramos horarios de 10:00 a 20:00"
              className={`grid grid-cols-3 gap-2 sm:grid-cols-4 transition-opacity ${
                isLoadingSlots ? 'opacity-55 pointer-events-none' : 'opacity-100'
              }`}
            >
              {BUSINESS_TIME_SLOTS.map((hora) => {
                const isOccupied = bookedSet.has(hora);
                const isPast = isPastTimeSlot(selectedFecha, hora);
                const isDisabled = isOccupied || isPast;
                const isSelected = selectedHora === hora && !isDisabled;

                return (
                  <button
                    key={hora}
                    id={`time-slot-${hora.replace(':', '-')}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isDisabled}
                    onClick={() => setSelectedHora(hora)}
                    className={`rounded-xl border py-2.5 px-2 text-center font-mono text-xs font-medium transition-colors ${
                      isDisabled
                        ? 'cursor-not-allowed border-zinc-900 bg-zinc-950/75 text-zinc-600 line-through'
                        : isSelected
                          ? 'border-amber-300 bg-amber-400 font-semibold text-zinc-950'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-100 hover:border-zinc-600 active:bg-zinc-800'
                    }`}
                  >
                    {hora}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4 pt-1 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-zinc-200" />
                Libre
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Elegida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-zinc-700" />
                Ocupada
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              id="btn-back-to-step-1"
              type="button"
              onClick={() => setStep(1)}
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-4 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Atrás</span>
            </button>

            <button
              id="btn-continue-to-step-3"
              type="button"
              disabled={!selectedHora || isLoadingSlots}
              onClick={() => setStep(3)}
              className="liquid-glass-cta flex flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-semibold tracking-tight"
            >
              <span>
                {selectedHora
                  ? `Continuar (${selectedHora} h)`
                  : 'Selecciona una hora'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* ======================================================================
          PASO 3: DATOS DEL CLIENTE + ZOD + CLOUDFLARE TURNSTILE (Cero Registro)
          ====================================================================== */}
      {step === 3 && (
        <form
          id="booking-client-form"
          onSubmit={handleConfirmBooking}
          noValidate
          className="flex flex-col gap-4"
        >
          {/* Tarjeta destacada Liquid Glass con resumen de la cita */}
          <div className="liquid-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-zinc-50">
                {selectedService.name} · {selectedService.priceEur} €
              </p>
              <p className="mt-0.5 text-xs text-amber-300">
                {selectedDateObj?.fullLabel ?? selectedFecha} a las{' '}
                {selectedHora} h
              </p>
            </div>
            <button
              id="btn-change-datetime"
              type="button"
              onClick={() => setStep(2)}
              className="shrink-0 rounded-xl border border-white/15 bg-zinc-900/75 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Editar
            </button>
          </div>

          {/* Formulario limpio de alto contraste para accesibilidad WCAG */}
          <div className="matte-panel flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Datos de contacto (sin crear cuenta)
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-nombre"
                  className="text-xs font-medium text-zinc-300"
                >
                  Nombre *
                </label>
                <input
                  id="input-nombre"
                  name="nombre"
                  type="text"
                  required
                  maxLength={80}
                  autoComplete="given-name"
                  placeholder="Ej. Alejandro"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.nombre)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                />
                {fieldErrors.nombre && (
                  <p className="text-xs text-rose-400">{fieldErrors.nombre}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-apellidos"
                  className="text-xs font-medium text-zinc-300"
                >
                  Apellidos *
                </label>
                <input
                  id="input-apellidos"
                  name="apellidos"
                  type="text"
                  required
                  maxLength={100}
                  autoComplete="family-name"
                  placeholder="Ej. Mendoza Ruiz"
                  value={apellidos}
                  onChange={(e) => setApellidos(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.apellidos)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                />
                {fieldErrors.apellidos && (
                  <p className="text-xs text-rose-400">
                    {fieldErrors.apellidos}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="input-telefono"
                className="text-xs font-medium text-zinc-300"
              >
                Teléfono móvil (WhatsApp) *
              </label>
              <input
                id="input-telefono"
                name="telefono"
                type="tel"
                inputMode="tel"
                required
                maxLength={25}
                autoComplete="tel"
                placeholder="Ej. +34 612 345 678"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                aria-invalid={Boolean(fieldErrors.telefono)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
              />
              {fieldErrors.telefono && (
                <p className="text-xs text-rose-400">{fieldErrors.telefono}</p>
              )}
            </div>

            {/* Protección Cloudflare Turnstile antes de escribir en Appwrite */}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="text-xs font-medium text-zinc-300">
                Verificación anti-bots
              </span>
              <TurnstileWidget
                onVerify={handleTurnstileVerify}
                onExpire={handleTurnstileExpire}
                resetSignal={turnstileResetCount}
              />
              {fieldErrors.turnstileToken && (
                <p className="text-xs text-rose-400">
                  {fieldErrors.turnstileToken}
                </p>
              )}
            </div>

            <p className="flex items-start gap-2 rounded-xl bg-zinc-950/80 border border-zinc-800/80 p-3 text-[11px] leading-relaxed text-zinc-400">
              <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/90" />
              <span>
                Privacidad RGPD: no creamos perfiles permanentes ni almacenamos
                contraseñas. Tus datos se emplean únicamente para gestionar esta
                reserva.
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              id="btn-back-to-step-2"
              type="button"
              disabled={isSubmitting}
              onClick={() => setStep(2)}
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-4 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Atrás</span>
            </button>

            <button
              id="btn-submit-booking"
              type="submit"
              disabled={isSubmitting}
              className="liquid-glass-cta flex flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-semibold tracking-tight"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Reservando hueco…</span>
                </>
              ) : (
                <>
                  <span>Confirmar reserva</span>
                  <Check className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
