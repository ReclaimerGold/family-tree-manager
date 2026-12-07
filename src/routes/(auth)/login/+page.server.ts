import { fail, redirect } from '@sveltejs/kit';
import { clearRateLimit, createSession, dummyVerify, rateLimited, verifyPassword } from '#lib/server/auth.ts';
import { audit, getDb } from '#lib/server/db.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const fd = await request.formData();
		const email = String(fd.get('email') ?? '').trim();
		const password = String(fd.get('password') ?? '');

		const key = `login:${getClientAddress()}:${email.toLowerCase()}`;
		if (rateLimited(key)) return fail(429, { email, error: 'Too many attempts. Please wait a few minutes and try again.' });

		const row = getDb()
			.prepare('SELECT id, password_hash AS hash, status FROM users WHERE email = ?')
			.get(email) as { id: number; hash: string; status: string } | undefined;

		const ok = row ? await verifyPassword(password, row.hash) : await dummyVerify(password);
		if (!row || !ok || row.status === 'disabled') {
			return fail(400, { email, error: 'Incorrect email or password.' });
		}

		clearRateLimit(key);
		createSession(row.id, cookies);
		audit(row.id, 'login');
		redirect(303, '/');
	}
};
