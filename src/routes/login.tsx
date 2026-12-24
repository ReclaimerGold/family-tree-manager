import { Form, Link, useNavigation } from 'react-router';
import AuthShell from '#lib/AuthShell.tsx';
import { clearRateLimit, createSession, dummyVerify, rateLimited, verifyPassword } from '#lib/server/auth.ts';
import { getClientAddress, getCookies, getUser } from '#lib/server/context.ts';
import { audit, getDb } from '#lib/server/db.ts';
import { fail, redirect } from '#lib/server/http.ts';
import type { Route } from './+types/login';

export function loader({ context }: Route.LoaderArgs) {
	if (getUser(context)) redirect(303, '/');
	return null;
}

export async function action({ request, context }: Route.ActionArgs) {
	const fd = await request.formData();
	const email = String(fd.get('email') ?? '').trim();
	const password = String(fd.get('password') ?? '');

	const key = `login:${getClientAddress(context)}:${email.toLowerCase()}`;
	if (rateLimited(key)) return fail(429, { email, error: 'Too many attempts. Please wait a few minutes and try again.' });

	const row = getDb()
		.prepare('SELECT id, password_hash AS hash, status FROM users WHERE email = ?')
		.get(email) as { id: number; hash: string; status: string } | undefined;

	const ok = row ? await verifyPassword(password, row.hash) : await dummyVerify(password);
	if (!row || !ok || row.status === 'disabled') {
		return fail(400, { email, error: 'Incorrect email or password.' });
	}

	clearRateLimit(key);
	createSession(row.id, getCookies(context));
	audit(row.id, 'login');
	redirect(303, '/');
}

export default function Login({ actionData: form }: Route.ComponentProps) {
	const busy = useNavigation().state === 'submitting';
	return (
		<>
			<title>Sign in · Family Tree Manager</title>
			<AuthShell title="Welcome back" lead="Sign in to see the family tree and everyone’s stories.">
				<Form method="post">
					{form?.error && <div className="error" role="alert">{form.error}</div>}
					<label htmlFor="email">Email</label>
					<input id="email" name="email" type="email" autoComplete="email" required defaultValue={form?.email ?? ''} key={form?.email} />
					<label htmlFor="password">Password</label>
					<input id="password" name="password" type="password" autoComplete="current-password" required />
					<button className="primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
				</Form>
				<p className="muted swap">
					New here? <Link to="/register">Join with your name and date of birth</Link>
				</p>
			</AuthShell>
		</>
	);
}
