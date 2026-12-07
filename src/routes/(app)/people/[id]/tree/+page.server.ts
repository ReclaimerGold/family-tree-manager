import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// The map lives on the home page now; keep old links working.
export const load: PageServerLoad = ({ params }) => {
	redirect(308, `/?at=${encodeURIComponent(params.id)}`);
};
