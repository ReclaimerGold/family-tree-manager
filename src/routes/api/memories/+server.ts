import { json } from '@sveltejs/kit';
import { requireReader } from '#lib/server/guards.ts';
import { listMemories } from '#lib/server/memories.ts';
import type { RequestHandler } from './$types';

/** Latest memories, optionally only those about one person (used by the map's info card). */
export const GET: RequestHandler = ({ url, locals }) => {
	const user = requireReader(locals.user);
	const person = Number(url.searchParams.get('person')) || undefined;
	const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 3));
	return json(listMemories(user, { personId: person, limit }).map(({ doc: _doc, ...m }) => m));
};
