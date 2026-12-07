import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { error, json } from '#lib/server/http.ts';
import { lifeOf } from '#lib/server/timeline.ts';
import type { Route } from './+types/api.people.$id.life';

/** A person's life events, for the map's info card. */
export function loader({ params, context }: Route.LoaderArgs) {
	requireReader(getUser(context));
	const id = Number(params.id);
	if (!Number.isInteger(id) || id < 1) error(404, 'Not found');
	const { moments, photos } = lifeOf(id);
	return json({ moments, photos: photos.length });
}
