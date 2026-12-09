import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { json } from '#lib/server/http.ts';
import { searchPets } from '#lib/server/pets.ts';
import type { Route } from './+types/api.pets';

/** Pets matching a name, for the memory tag picker: GET /api/pets?q=max */
export function loader({ request, context }: Route.LoaderArgs) {
	requireReader(getUser(context));
	const q = (new URL(request.url).searchParams.get('q') ?? '').slice(0, 100);
	if (q.trim().length < 2) return json([]);
	return json(searchPets(q, 6));
}
