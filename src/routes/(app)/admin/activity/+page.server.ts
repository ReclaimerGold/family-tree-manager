import { requireAdmin } from '#lib/server/guards.ts';
import { recentActivity } from '#lib/server/activity.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals.user);
	return { entries: recentActivity(300) };
};
