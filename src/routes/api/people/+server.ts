import { json } from '@sveltejs/kit';
import { requireReader } from '#lib/server/guards.ts';
import { searchPersons } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url, locals }) => {
	requireReader(locals.user);
	const q = (url.searchParams.get('q') ?? '').slice(0, 100);
	if (q.trim().length < 2) return json([]);
	return json(searchPersons(q, 10).rows);
};
