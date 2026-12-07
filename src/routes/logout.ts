import { destroySession } from '#lib/server/auth.ts';
import { getCookies } from '#lib/server/context.ts';
import { redirect } from '#lib/server/http.ts';
import type { Route } from './+types/logout';

export function action({ context }: Route.ActionArgs) {
	destroySession(getCookies(context));
	redirect(303, '/login');
}
