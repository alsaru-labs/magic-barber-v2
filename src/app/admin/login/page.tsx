import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { AdminLoginForm } from '@/components/admin/AdminLoginForm';
import {
  isAppwriteConfigured,
  verifyAdminTeamAccess,
} from '@/lib/server/appwrite';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Acceso Barbero',
  description:
    'Panel privado de gestión de citas para el equipo administrativo de Magic Barber.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLoginPage() {
  const configured = isAppwriteConfigured();

  if (configured) {
    let hasValidAdminSession = false;
    try {
      await verifyAdminTeamAccess();
      hasValidAdminSession = true;
    } catch {
      hasValidAdminSession = false;
    }

    if (hasValidAdminSession) {
      redirect('/admin/dashboard');
    }
  }

  return (
    <main className="flex flex-1 flex-col justify-center gap-6 py-4">
      <header className="liquid-glass flex flex-col gap-2.5 rounded-3xl p-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400/15 border border-amber-300/30 text-amber-300">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">
          Acceso Barbero
        </h1>
        <p className="text-xs leading-relaxed text-zinc-300">
          Inicia sesión con tu cuenta autorizada del equipo{' '}
          <strong className="text-zinc-100">Admins</strong> para gestionar la
          agenda diaria, confirmar reservas o liberar huecos cancelados.
        </p>
      </header>

      <AdminLoginForm isServerConfigured={configured} />
    </main>
  );
}
