/**
 * The few response helpers the server code uses, named and shaped like SvelteKit's so loaders and actions read the
 * same way they always did:
 *   error(404, 'Not found')        – stop and show the error page (throws)
 *   redirect(303, '/login')        – stop and go elsewhere (throws)
 *   return fail(400, { error })    – an action's "that didn't work" answer, read with useActionData / fetcher.data
 */
import { data, redirect as rrRedirect } from 'react-router';

export interface ErrorBody {
	message: string;
}

export function error(status: number, message: string): never {
	throw data({ message } satisfies ErrorBody, { status });
}

export function redirect(status: 301 | 302 | 303 | 307 | 308, location: string): never {
	throw rrRedirect(location, { status });
}

export function fail<T>(status: number, body: T) {
	return data(body, { status });
}

export function json(body: unknown, init?: ResponseInit) {
	return Response.json(body, init);
}

/** A thrown error(…) or route error → the message to show. */
export function errorMessage(e: unknown): string {
	if (e && typeof e === 'object') {
		const d = (e as { data?: unknown }).data;
		if (d && typeof d === 'object' && 'message' in d) return String((d as ErrorBody).message);
		if (typeof d === 'string' && d) return d;
		if ('statusText' in e && (e as { statusText?: string }).statusText) return String((e as { statusText: string }).statusText);
	}
	return 'Something went wrong.';
}
