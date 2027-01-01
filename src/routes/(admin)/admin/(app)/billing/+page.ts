import { redirect } from '@sveltejs/kit';
import { subscriptionsEnabled } from '$lib/licenseMode';
import type { PageLoad } from './$types';

// Sold deployments have no billing to manage.
export const load: PageLoad = () => {
  if (!subscriptionsEnabled) throw redirect(307, '/admin/dashboard');
};
