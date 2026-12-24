import AuthShell from '#lib/AuthShell.tsx';
import { getUser } from '#lib/server/context.ts';
import { redirect } from '#lib/server/http.ts';
import type { Route } from './+types/pending';

export function loader({ context }: Route.LoaderArgs) {
	const user = getUser(context);
	if (!user) redirect(303, '/login');
	if (user.status === 'active') redirect(303, '/');
	return { disabled: user.status === 'disabled' };
}

export default function Pending({ loaderData: data }: Route.ComponentProps) {
	return (
		<>
			<title>{`${data.disabled ? 'Account blocked' : 'Almost there'} · Family Tree Manager`}</title>
			{data.disabled ? (
				<AuthShell title="Your account is blocked">
					<p>An administrator has turned off this account. If you think that’s a mistake, get in touch with them.</p>
				</AuthShell>
			) : (
				<AuthShell title="Almost there">
					<p>
						We couldn’t find your name and date of birth in the tree, so an administrator needs to let you in. You’ll have access as soon as they
						do. Just come back and sign in.
					</p>
					<p className="muted">Tip: let them know which person in the tree you are, so they can link your account to yourself.</p>
				</AuthShell>
			)}
		</>
	);
}
