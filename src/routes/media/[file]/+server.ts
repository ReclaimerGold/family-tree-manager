import { error } from '@sveltejs/kit';
import { requireReader } from '#lib/server/guards.ts';
import { getMediaByFile, serveMedia } from '#lib/server/media.ts';
import type { RequestHandler } from './$types';

/** Photos and videos are private family data: only signed-in, approved members can load them. */
export const GET: RequestHandler = ({ params, request, locals }) => {
	requireReader(locals.user);
	const m = getMediaByFile(params.file);
	if (!m) error(404, 'Not found');
	return serveMedia(m, request.headers.get('range'));
};
