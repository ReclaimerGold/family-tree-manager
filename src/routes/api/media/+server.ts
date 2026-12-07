import { error, json } from '@sveltejs/kit';
import { rateLimited } from '#lib/server/auth.ts';
import { requireReader } from '#lib/server/guards.ts';
import { saveUpload } from '#lib/server/media.ts';
import { UserError } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

/**
 * The page must come from this site. Only the host is compared: behind a tunnel or proxy the app may think it is
 * served over https while a local visitor uses http://localhost.
 */
function sameSite(origin: string | null, url: URL) {
	if (!origin) return false;
	try {
		return new URL(origin).host === url.host;
	} catch {
		return false;
	}
}

/**
 * Upload a photo or video for a memory. The file is the raw request body (streamed to disk, never held in memory):
 *   POST /api/media?kind=image|video
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = requireReader(locals.user);
	if (!user.access.canPost) error(403, 'You can’t share memories with this account.');
	if (!sameSite(request.headers.get('origin'), url)) error(403, 'Cross-site upload refused.');
	if (rateLimited(`upload:${user.id}`, 120, 60 * 60_000)) error(429, 'Too many uploads. Please wait a while.');
	const kind = url.searchParams.get('kind') === 'video' ? 'video' : 'image';
	if (!request.body) error(400, 'No file was sent.');
	try {
		const m = await saveUpload(request.body, kind, user.id);
		return json({ id: m.id, url: `/media/${m.file}`, kind: m.kind, width: m.width, height: m.height });
	} catch (e) {
		if (e instanceof UserError) return json({ error: e.message }, { status: 400 });
		throw e;
	}
};
