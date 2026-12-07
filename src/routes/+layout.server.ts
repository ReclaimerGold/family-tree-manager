import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	user: locals.user
		? {
				given: locals.user.given,
				surname: locals.user.surname,
				status: locals.user.status,
				personId: locals.user.personId,
				photo: locals.user.photo,
				...locals.user.access
			}
		: null
});
