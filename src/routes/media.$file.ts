import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { error } from '#lib/server/http.ts';
import { getMediaByFile, serveMedia } from '#lib/server/media.ts';
import type { Route } from './+types/media.$file';

/** Photos and videos are private family data: only signed-in, approved members can load them. */
export function loader({ params, request, context }: Route.LoaderArgs) {
	requireReader(getUser(context));
	const m = getMediaByFile(params.file);
	if (!m) error(404, 'Not found');
	return serveMedia(m, request.headers.get('range'));
}
