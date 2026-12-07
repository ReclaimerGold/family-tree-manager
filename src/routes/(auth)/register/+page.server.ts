import { fail, redirect } from '@sveltejs/kit';
import { createSession, rateLimited } from '#lib/server/auth.ts';
import { UserError } from '#lib/server/people.ts';
import { registerUser, validateRegistration } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const fd = await request.formData();
		const input = {
			given: String(fd.get('given') ?? '').trim(),
			surname: String(fd.get('surname') ?? '').trim(),
			dob: String(fd.get('dob') ?? '').trim(),
			email: String(fd.get('email') ?? '').trim(),
			password: String(fd.get('password') ?? '')
		};
		const echo = { given: input.given, surname: input.surname, dob: input.dob, email: input.email };

		if (rateLimited(`register:${getClientAddress()}`, 8, 60 * 60_000)) {
			return fail(429, { ...echo, error: 'Too many registrations from this address. Please try again later.' });
		}
		const problem = validateRegistration(input);
		if (problem) return fail(400, { ...echo, error: problem });

		try {
			const result = await registerUser(input);
			createSession(result.userId, cookies);
		} catch (e) {
			if (e instanceof UserError) return fail(400, { ...echo, error: e.message });
			throw e;
		}
		redirect(303, '/');
	}
};
