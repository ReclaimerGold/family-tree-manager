import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { json } from '#lib/server/http.ts';
import { listMemories } from '#lib/server/memories.ts';
import type { Route } from './+types/api.memories';

/** Latest memories, optionally only those about one person (used by the map's info card). */
export function loader({ request, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const url = new URL(request.url);
	const person = Number(url.searchParams.get('person')) || undefined;
	const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 3));
	return json(listMemories(user, { personId: person, limit }).map(({ doc: _doc, ...m }) => m));
}
