import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { purgeExpiredSessions, userFromSession } from '#lib/server/auth.ts';
import { getDb } from '#lib/server/db.ts';
import { isTreeEmpty, loadSample } from '#lib/server/sample.ts';
import { linkUnmatchedUsers } from '#lib/server/users.ts';
import { mergeDuplicateCouples } from '#lib/server/people.ts';
import { purgeOrphanMedia } from '#lib/server/media.ts';

getDb(); // open + migrate at startup so problems surface immediately
purgeExpiredSessions();
if (process.env.SEED_DEMO === 'true' && isTreeEmpty()) loadSample(null);
mergeDuplicateCouples();
linkUnmatchedUsers();
setInterval(() => {
	purgeExpiredSessions();
	purgeOrphanMedia();
}, 6 * 3600_000).unref();

// Uploads stream through /api/media with their own caps; everything else is small.
const BODY_LIMITS: [prefix: string, bytes: number][] = [
	['/api/media', 0], // checked while streaming
	['/import', 26 * 1024 * 1024]
];
const DEFAULT_BODY_LIMIT = 2 * 1024 * 1024;

export const handle: Handle = async ({ event, resolve }) => {
	const { request, url } = event;
	if (request.body) {
		const limit = BODY_LIMITS.find(([p]) => url.pathname.startsWith(p))?.[1] ?? DEFAULT_BODY_LIMIT;
		const len = Number(request.headers.get('content-length') ?? NaN);
		if (limit && !(len <= limit)) return new Response('Request too large', { status: 413 });
	}
	event.locals.user = userFromSession(event.cookies);

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	response.headers.set('Cache-Control', response.headers.get('Cache-Control') ?? 'private, no-store');
	return response;
};

/** Unexpected errors (500s): log them with a short reference the person can quote, and show them that reference. */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
	console.error(`[500 ${ref}] ${event.request.method} ${event.url.pathname}${event.url.search}`, error);
	return { message: `Something went wrong on our side. If it keeps happening, mention reference ${ref}.` };
};
