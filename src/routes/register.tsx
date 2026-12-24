import { Form, Link, useNavigation } from 'react-router';
import AuthShell from '#lib/AuthShell.tsx';
import { scoped } from '#lib/css.ts';
import { createSession, rateLimited } from '#lib/server/auth.ts';
import { getClientAddress, getCookies, getUser } from '#lib/server/context.ts';
import { fail, redirect } from '#lib/server/http.ts';
import { UserError } from '#lib/server/people.ts';
import { registerUser, validateRegistration } from '#lib/server/users.ts';
import type { Route } from './+types/register';
import styles from './register.module.css';

const c = scoped(styles);

export function loader({ context }: Route.LoaderArgs) {
	if (getUser(context)) redirect(303, '/');
	return null;
}

export async function action({ request, context }: Route.ActionArgs) {
	const fd = await request.formData();
	const input = {
		given: String(fd.get('given') ?? '').trim(),
		surname: String(fd.get('surname') ?? '').trim(),
		dob: String(fd.get('dob') ?? '').trim(),
		email: String(fd.get('email') ?? '').trim(),
		password: String(fd.get('password') ?? '')
	};
	const echo = { given: input.given, surname: input.surname, dob: input.dob, email: input.email };

	if (rateLimited(`register:${getClientAddress(context)}`, 8, 60 * 60_000)) {
		return fail(429, { ...echo, error: 'Too many registrations from this address. Please try again later.' });
	}
	const problem = validateRegistration(input);
	if (problem) return fail(400, { ...echo, error: problem });

	try {
		const result = await registerUser(input);
		createSession(result.userId, getCookies(context));
	} catch (e) {
		if (e instanceof UserError) return fail(400, { ...echo, error: e.message });
		throw e;
	}
	redirect(303, '/');
}

export default function Register({ actionData: form }: Route.ComponentProps) {
	const busy = useNavigation().state === 'submitting';
	return (
		<>
			<title>Join · Family Tree Manager</title>
			<AuthShell
				title="Join the family tree"
				lead="Use your name and date of birth as the tree has them. If we find you, you’re in straight away; otherwise an administrator will let you in."
			>
				{/* keyed by the answer, so the fields show what was sent back */}
				<Form method="post" key={form ? JSON.stringify(form) : 'new'}>
					{form?.error && <div className="error" role="alert">{form.error}</div>}
					<div className={c('two')}>
						<div>
							<label htmlFor="given">First name</label>
							<input id="given" name="given" type="text" autoComplete="given-name" required defaultValue={form?.given ?? ''} />
						</div>
						<div>
							<label htmlFor="surname">Last name</label>
							<input id="surname" name="surname" type="text" autoComplete="family-name" required defaultValue={form?.surname ?? ''} />
						</div>
					</div>
					<label htmlFor="dob">Date of birth</label>
					<input id="dob" name="dob" type="date" autoComplete="bday" required defaultValue={form?.dob ?? ''} />
					<label htmlFor="email">Email</label>
					<input id="email" name="email" type="email" autoComplete="email" required defaultValue={form?.email ?? ''} />
					<label htmlFor="password">Password</label>
					<input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
					<div className="hint">At least 10 characters. A few random words works well.</div>
					<button className="primary wide" disabled={busy}>{busy ? 'Creating your account…' : 'Create account'}</button>
					<p className="hint">Members under 18 can look around and read, but can’t edit.</p>
				</Form>
				<p className="muted swap">
					Already a member? <Link to="/login">Sign in</Link>
				</p>
			</AuthShell>
		</>
	);
}
