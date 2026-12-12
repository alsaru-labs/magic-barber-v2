import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getAdminBookingsAction } from '@/app/actions/admin.actions';
import { AdminDashboardClient } from '@/components/admin/AdminDashboardClient';
import { getShopNowParts } from '@/config/services';
import {
  type AuthenticatedAdminDTO,
  isAppwriteConfigured,
  verifyAdminTeamAccess,
} from '@/lib/server/appwrite';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Panel de Citas',
  description: 'Gestión diaria y semanal de reservas de Magic Barber.',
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
  const initialPageResult = await getAdminBookingsAction({
    mode: 'day',
    fecha: todayIso,
  });

  const initialData = initialPageResult.ok
    ? initialPageResult.data
    : { citas: [], nextCursor: null, hasMore: false };

  return (
    <main className="flex flex-1 flex-col gap-5">
      <AdminDashboardClient
        admin={adminProfile}
        todayIso={todayIso}
        initialCitas={initialData.citas}
        initialNextCursor={initialData.nextCursor}
        initialHasMore={initialData.hasMore}
      />
    </main>
  );
}
