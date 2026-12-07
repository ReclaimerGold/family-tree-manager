import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { json } from '#lib/server/http.ts';
import { searchPersons } from '#lib/server/people.ts';
import type { Route } from './+types/api.people';

export function loader({ request, context }: Route.LoaderArgs) {
	requireReader(getUser(context));
	const q = (new URL(request.url).searchParams.get('q') ?? '').slice(0, 100);
	if (q.trim().length < 2) return json([]);
	return json(searchPersons(q, 10).rows);
}
