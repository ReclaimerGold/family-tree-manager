import { rateLimited } from '#lib/server/auth.ts';
import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { error, json } from '#lib/server/http.ts';
import { saveUpload } from '#lib/server/media.ts';
import { UserError } from '#lib/server/people.ts';
import type { Route } from './+types/api.media';

/**
 * Upload a photo or video for a memory. The file is the raw request body (streamed to disk, never held in memory):
 *   POST /api/media?kind=image|video
 * (The root middleware has already refused cross-site requests.)
 */
export async function action({ request, context }: Route.ActionArgs) {
	const user = requireReader(getUser(context));
	if (!user.access.canPost) error(403, 'You can’t share memories with this account.');
	if (rateLimited(`upload:${user.id}`, 120, 60 * 60_000)) error(429, 'Too many uploads. Please wait a while.');
	const kind = new URL(request.url).searchParams.get('kind') === 'video' ? 'video' : 'image';
	if (!request.body) error(400, 'No file was sent.');
	try {
		const m = await saveUpload(request.body, kind, user.id);
		return json({ id: m.id, url: `/media/${m.file}`, kind: m.kind, width: m.width, height: m.height });
	} catch (e) {
		if (e instanceof UserError) return json({ error: e.message }, { status: 400 });
		throw e;
	}
}
