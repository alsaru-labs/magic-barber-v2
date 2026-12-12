import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  getAdminBarbersAction,
  getAdminBookingsAction,
} from '@/app/actions/admin.actions';
import { AdminDashboardClient } from '@/components/admin/AdminDashboardClient';
import { getShopNowParts } from '@/config/services';
import {
  type AuthenticatedAdminDTO,
  isAppwriteConfigured,
  verifyAdminTeamAccess,
} from '@/lib/server/appwrite';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Panel de Citas y Barberos',
  description:
    'Gestión diaria y semanal de reservas y equipo de barberos de Magic Barber.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminDashboardPage() {
  if (!isAppwriteConfigured()) {
    redirect('/admin/login');
  }

  let adminProfile: AuthenticatedAdminDTO;
  try {
    adminProfile = await verifyAdminTeamAccess();
  } catch {
    redirect('/admin/login');
  }

  const { todayIso } = getShopNowParts();

  const [initialPageResult, initialBarbersResult] = await Promise.all([
    getAdminBookingsAction({
      mode: 'day',
      fecha: todayIso,
    }),
    getAdminBarbersAction(),
  ]);

  const initialData = initialPageResult.ok
    ? initialPageResult.data
    : { citas: [], nextCursor: null, hasMore: false };

  const initialBarbers = initialBarbersResult.ok
    ? initialBarbersResult.data
    : [];

  return (
    <main className="flex flex-1 flex-col gap-5">
      <AdminDashboardClient
        admin={adminProfile}
        todayIso={todayIso}
        initialCitas={initialData.citas}
        initialNextCursor={initialData.nextCursor}
        initialHasMore={initialData.hasMore}
        initialBarbers={initialBarbers}
      />
    </main>
  );
}
