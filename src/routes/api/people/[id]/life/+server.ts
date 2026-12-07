import { error, json } from '@sveltejs/kit';
import { requireReader } from '#lib/server/guards.ts';
import { lifeOf } from '#lib/server/timeline.ts';
import type { RequestHandler } from './$types';

/** A person's life events, for the map's info card. */
export const GET: RequestHandler = ({ params, locals }) => {
	requireReader(locals.user);
	const id = Number(params.id);
	if (!Number.isInteger(id) || id < 1) error(404, 'Not found');
	const { moments, photos } = lifeOf(id);
	return json({ moments, photos: photos.length });
};
