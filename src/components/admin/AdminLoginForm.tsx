'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { loginAdminAction } from '@/app/actions/admin.actions';
import {
  AdminLoginSchema,
  extractZodFieldErrors,
} from '@/lib/schemas/booking.schema';

interface AdminLoginFormProps {
  readonly isServerConfigured: boolean;
}

export function AdminLoginForm({ isServerConfigured }: AdminLoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const parsed = AdminLoginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error.issues));
      return;
    }

    setFieldErrors({});

    startTransition(async () => {
      const result = await loginAdminAction(parsed.data);

      if (!result.ok) {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setFormError(result.error);
        return;
      }

      router.replace('/admin/dashboard');
      router.refresh();
    });
  };

  return (
    <form
      id="admin-login-form"
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      {!isServerConfigured && (
        <div
          role="status"
          className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200"
        >
          <strong>Entorno pendiente de configurar:</strong> añade{' '}
          <code className="font-mono">APPWRITE_ENDPOINT</code>,{' '}
          <code className="font-mono">APPWRITE_PROJECT_ID</code>,{' '}
          <code className="font-mono">APPWRITE_API_KEY</code> y{' '}
          <code className="font-mono">APPWRITE_DATABASE_ID</code> en{' '}
          <code className="font-mono">.env.local</code> para autenticar contra
          Appwrite Cloud.
        </div>
      )}

      {formError && (
        <div
          id="admin-login-error"
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/50 px-4 py-3 text-xs leading-relaxed text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{formError}</span>
        </div>
      )}

      <div className="matte-panel flex flex-col gap-4 rounded-2xl p-5">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="admin-email"
            className="text-xs font-medium text-zinc-300"
          >
            Correo electrónico
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="barbero@magicbarber.es"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-3 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
            />
          </div>
          {fieldErrors.email && (
            <p className="text-xs text-rose-400">{fieldErrors.email}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="admin-password"
            className="text-xs font-medium text-zinc-300"
          >
            Contraseña
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="admin-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-3 pl-10 pr-11 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
            />
            <button
              id="btn-toggle-password"
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={
                showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
              }
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:text-zinc-200"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p className="text-xs text-rose-400">{fieldErrors.password}</p>
          )}
        </div>

        <p className="flex items-start gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-3 text-[11px] leading-relaxed text-zinc-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            Sesión protegida por cookie <code className="font-mono">HttpOnly</code>{' '}
            y validación obligatoria en servidor de membresía en el equipo{' '}
            <strong className="text-zinc-200">Admins</strong> de Appwrite.
          </span>
        </p>
      </div>

      <button
        id="btn-admin-login-submit"
        type="submit"
        disabled={isPending}
        className="liquid-glass-cta flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-semibold tracking-tight"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Verificando credenciales…</span>
          </>
        ) : (
          <span>Entrar al panel del barbero</span>
        )}
      </button>
    </form>
  );
}
