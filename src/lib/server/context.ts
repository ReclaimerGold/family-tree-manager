/**
 * Per-request state, set up by the root middleware (src/root.tsx) before any loader or action runs:
 *   getUser(context)     – who is signed in (SvelteKit's locals.user)
 *   getCookies(context)  – read cookies and queue Set-Cookie headers (SvelteKit's cookies)
 *   getClientAddress(context)
 */
import { createContext, type RouterContextProvider } from 'react-router';
import type { SessionUser } from './auth.ts';

export interface CookieOptions {
	path?: string;
	httpOnly?: boolean;
	sameSite?: 'lax' | 'strict' | 'none';
	secure?: boolean;
	expires?: Date;
	maxAge?: number;
}

/** Same shape as SvelteKit's `cookies`: reads come from the request, writes go out on the response. */
export class Cookies {
	readonly outgoing: string[] = [];
	private readonly jar: Map<string, string>;
	constructor(
		header: string | null,
		private readonly secureByDefault: boolean
	) {
		this.jar = new Map();
		for (const part of (header ?? '').split(';')) {
			const i = part.indexOf('=');
			if (i < 0) continue;
			const k = part.slice(0, i).trim();
			if (!k || this.jar.has(k)) continue;
			try {
				this.jar.set(k, decodeURIComponent(part.slice(i + 1).trim()));
			} catch {
				/* malformed cookie: ignore it */
			}
		}
	}
	get(name: string): string | undefined {
		return this.jar.get(name);
	}
	set(name: string, value: string, opts: CookieOptions = {}) {
		const o = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: this.secureByDefault, ...opts };
		let c = `${name}=${encodeURIComponent(value)}; Path=${o.path}; SameSite=${o.sameSite[0].toUpperCase()}${o.sameSite.slice(1)}`;
		if (o.httpOnly) c += '; HttpOnly';
		if (o.secure) c += '; Secure';
		if (o.expires) c += `; Expires=${o.expires.toUTCString()}`;
		if (o.maxAge != null) c += `; Max-Age=${o.maxAge}`;
		this.jar.set(name, value);
		this.outgoing.push(c);
	}
	delete(name: string, opts: CookieOptions = {}) {
		this.set(name, '', { ...opts, expires: new Date(0), maxAge: 0 });
		this.jar.delete(name);
	}
}

export const userContext = createContext<SessionUser | null>(null);
export const cookiesContext = createContext<Cookies>();
export const clientAddressContext = createContext<string>('unknown');

type Ctx = Readonly<RouterContextProvider>;
export const getUser = (context: Ctx) => context.get(userContext);
export const getCookies = (context: Ctx) => context.get(cookiesContext);
export const getClientAddress = (context: Ctx) => context.get(clientAddressContext);
