// Global styles first, so every component's own styles come after them and win ties (as Svelte's did).
import './app.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
	Form,
	isRouteErrorResponse,
	Link,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLocation,
	useMatches,
	useRouteError,
	useRouteLoaderData
} from 'react-router';
import type { Route } from './+types/root';
import Credit from './lib/Credit.tsx';
import HowItWorks from './lib/HowItWorks.tsx';
import { useClientHeight } from './lib/hooks.ts';
import { initials } from './lib/people-format.ts';
import { useUser } from './lib/user.ts';
import { userFromSession } from './lib/server/auth.ts';
import { clientAddressContext, Cookies, cookiesContext, getUser, userContext } from './lib/server/context.ts';

export const links: Route.LinksFunction = () => [
	{ rel: 'icon', href: '/icon.svg' }
];

// ---------- every request: limits, cross-site check, who's signed in, security headers ----------

// Uploads stream through /api/media with their own caps; everything else is small.
const BODY_LIMITS: [prefix: string, bytes: number][] = [
	['/api/media', 0], // checked while streaming
	['/import', 26 * 1024 * 1024]
];
const DEFAULT_BODY_LIMIT = 2 * 1024 * 1024;
// Form posts from the plain-http local addresses are fine too (the app may think it's on https behind a tunnel).
const TRUSTED_ORIGINS = new Set(
	['http://localhost:3100', 'http://localhost:3300', 'http://localhost:3000', 'http://localhost:5173', process.env.ORIGIN].filter(Boolean) as string[]
);

/** Requests that change things must come from a page on this site (what SvelteKit's CSRF check did). */
function sameSite(request: Request, url: URL) {
	const origin = request.headers.get('origin');
	if (!origin) return request.headers.get('sec-fetch-site') === 'same-origin';
	if (TRUSTED_ORIGINS.has(origin)) return true;
	try {
		return new URL(origin).host === (request.headers.get('host') ?? url.host);
	} catch {
		return false;
	}
}

/** The visitor's address: from the proxy's header when one is configured (ADDRESS_HEADER / XFF_DEPTH), else the socket. */
function clientAddress(request: Request, fromSocket: string) {
	const header = process.env.ADDRESS_HEADER;
	if (!header) return fromSocket;
	const value = request.headers.get(header) ?? '';
	if (header.toLowerCase() !== 'x-forwarded-for') return value.trim() || fromSocket;
	const list = value.split(',').map((s) => s.trim()).filter(Boolean);
	const depth = Number(process.env.XFF_DEPTH ?? 1);
	return list[list.length - depth] ?? fromSocket;
}

const securityMiddleware: Route.MiddlewareFunction = async ({ request, context }, next) => {
	const url = new URL(request.url);
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		const limit = BODY_LIMITS.find(([p]) => url.pathname.startsWith(p))?.[1] ?? DEFAULT_BODY_LIMIT;
		const len = Number(request.headers.get('content-length') ?? NaN);
		// a body of unknown length (chunked) can't be checked up front, so it's refused unless streamed on purpose
		const hasBody = request.headers.has('content-length') ? len !== 0 : request.headers.has('transfer-encoding');
		if (hasBody && limit && !(len <= limit)) throw new Response('Request too large', { status: 413 });
		if (!sameSite(request, url)) throw new Response('Cross-site form submissions are forbidden', { status: 403 });
	}

	const proto = (process.env.PROTOCOL_HEADER && request.headers.get(process.env.PROTOCOL_HEADER)) || url.protocol.replace(':', '');
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	const cookies = new Cookies(request.headers.get('cookie'), proto === 'https' || !local);
	context.set(cookiesContext, cookies);
	context.set(clientAddressContext, clientAddress(request, context.get(clientAddressContext)));
	context.set(userContext, userFromSession(cookies));

	const response = await next();
	for (const c of cookies.outgoing) response.headers.append('Set-Cookie', c);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	// Google Maps checks a browser key against the site's address, so it needs the origin (never the path).
	response.headers.set('Referrer-Policy', MAPS_KEY ? 'strict-origin-when-cross-origin' : 'same-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'private, no-store');
	return response;
};

export const middleware: Route.MiddlewareFunction[] = [securityMiddleware];

/** A browser key for the Maps JavaScript API and Places API (New), limited to this site's address in Google Cloud. */
const MAPS_KEY = process.env.GOOGLE_MAPS_API_KEY?.trim() || '';

export function loader({ context }: Route.LoaderArgs) {
	const u = getUser(context);
	return {
		// only members see a map, so only they get the key
		mapsKey: u?.access.canRead ? MAPS_KEY : '',
		user: u
			? { given: u.given, surname: u.surname, status: u.status, personId: u.personId, photo: u.photo, ...u.access }
			: null
	};
}


// ---------- the page ----------

export function Layout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="robots" content="noindex, nofollow" />
				<Meta />
				<Links />
			</head>
			<body>
				{children}
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

type IconName = 'tree' | 'people' | 'pets' | 'memories' | 'me' | 'plus';
function Icon({ name }: { name: IconName }) {
	return (
		<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
			{name === 'tree' ? (
				<>
					<rect x="8.5" y="3" width="7" height="5" rx="1.5" />
					<rect x="2.5" y="16" width="7" height="5" rx="1.5" />
					<rect x="14.5" y="16" width="7" height="5" rx="1.5" />
					<path d="M12 8v4M6 16v-4h12v4" />
				</>
			) : name === 'people' ? (
				<>
					<circle cx="9" cy="8" r="3.2" />
					<path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" />
					<circle cx="17" cy="9" r="2.6" />
					<path d="M16.5 14.6c2.3.2 4 1.9 4.5 4.6" />
				</>
			) : name === 'pets' ? (
				<>
					<ellipse cx="5.5" cy="10" rx="1.9" ry="2.4" />
					<ellipse cx="9.4" cy="5.6" rx="1.9" ry="2.5" />
					<ellipse cx="14.6" cy="5.6" rx="1.9" ry="2.5" />
					<ellipse cx="18.5" cy="10" rx="1.9" ry="2.4" />
					<path d="M12 11.5c-2.6 0-5.5 3.6-5.5 6.2 0 1.6 1.2 2.5 2.7 2.5 1.2 0 1.8-.6 2.8-.6s1.6.6 2.8.6c1.5 0 2.7-.9 2.7-2.5 0-2.6-2.9-6.2-5.5-6.2z" />
				</>
			) : name === 'memories' ? (
				<>
					<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
					<path d="M8 9h8M8 12h5" />
				</>
			) : name === 'me' ? (
				<>
					<circle cx="12" cy="8" r="3.6" />
					<path d="M4.5 20.5c.9-4 3.8-6.3 7.5-6.3s6.6 2.3 7.5 6.3" />
				</>
			) : (
				<>
					<circle cx="12" cy="12" r="9" />
					<path d="M12 8v8M8 12h8" />
				</>
			)}
		</svg>
	);
}

function Shell({ children }: { children: ReactNode }) {
	const user = useUser();
	const location = useLocation();
	const matches = useMatches();
	const headerRef = useRef<HTMLElement>(null);
	const headerHeight = useClientHeight(headerRef, 49);
	// The home page is a full-screen map, so it gets the whole viewport under the header.
	const full = matches.some((m) => m.id === 'routes/home' || m.id === 'routes/places');
	const reader = !!user?.canRead;
	const mine = user?.personId ? `/people/${user.personId}` : null;

	const here = (href: string) => {
		const path = location.pathname;
		let on: boolean;
		if (href === '/') on = path === '/';
		else if (mine && href === mine) on = path === mine || path.startsWith(mine + '/');
		else if (href === '/memories') on = path.startsWith('/memories') || path.startsWith('/places');
		else if (href === '/people') on = path.startsWith('/people') && path !== '/people/new' && !(mine && path.startsWith(mine));
		else on = path.startsWith(href);
		return on ? ('page' as const) : undefined;
	};

	const [menuOpen, setMenuOpen] = useState(false);
	const menuEl = useRef<HTMLDivElement>(null);
	useEffect(() => setMenuOpen(false), [location.key]);
	// After going to another page, focus starts again from the top of the page (as SvelteKit did), instead of
	// staying on the link that was clicked. Changes within a page (search box, print options) keep their focus.
	const lastPath = useRef(location.pathname);
	useEffect(() => {
		if (lastPath.current === location.pathname) return;
		lastPath.current = location.pathname;
		const active = document.activeElement;
		if (active instanceof HTMLElement && active !== document.body && !active.hasAttribute('autofocus')) active.blur();
	}, [location.pathname]);
	useEffect(() => {
		if (!menuOpen) return;
		const onClick = (e: MouseEvent) => {
			if (menuEl.current && !menuEl.current.contains(e.target as Node)) setMenuOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setMenuOpen(false);
				menuEl.current?.querySelector('button')?.focus();
			}
		};
		window.addEventListener('click', onClick);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('click', onClick);
			window.removeEventListener('keydown', onKey);
		};
	}, [menuOpen]);

	return (
		<>
			<header className="top" ref={headerRef}>
				<div className="inner">
					<Link className="brand" to="/">
						<img src="/icon.svg" alt="" /> <span className="name">
							Family Tree Manager <small>by Ferrix Systems</small>
						</span>
					</Link>
					{reader ? (
						<nav className="mainnav" aria-label="Main">
							<Link to="/" aria-current={here('/')}>Tree</Link>
							<Link to="/people" aria-current={here('/people')}>People</Link>
							<Link to="/pets" aria-current={here('/pets')}>Pets</Link>
							<Link to="/memories" aria-current={here('/memories')}>Memories</Link>
						</nav>
					) : (
						<span className="spacer"></span>
					)}
					<HowItWorks />
					{user ? (
						<>
							{user.canEdit && (
								<Link className="btn small primary addbtn" to="/people/new">
									+ Add person
								</Link>
							)}
							<div className="account" ref={menuEl}>
								<button className="acctbtn" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)} aria-label="Account menu">
									<span className="avatar sm" aria-hidden="true">
										{user.photo ? <img src={user.photo} alt="" /> : initials(user)}
									</span>
									<span className="who">{user.given.split(/[\s,]+/)[0]}</span>
									<svg className="caret" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
										<path d="M2.5 4.5 6 8l3.5-3.5" />
									</svg>
								</button>
								{menuOpen && (
									<div className="menu" role="menu">
										<div className="menuhead">
											<strong>
												{user.given.replace(/,/g, '')} {user.surname}
											</strong>
											<span className="muted">
												{user.canAdmin ? 'Administrator' : user.canEdit ? 'Editor' : user.canRead ? 'Read-only member' : 'Waiting for approval'}
											</span>
										</div>
										{mine && <Link role="menuitem" to={mine}>My profile</Link>}
										{mine && <Link role="menuitem" to={`/?at=${user.personId}`}>Me on the tree</Link>}
										{user.canRead && <Link role="menuitem" to="/print">Print or save as PDF</Link>}
										{user.canEdit && <Link role="menuitem" to="/people/new">Add a person</Link>}
										{user.canEdit && <Link role="menuitem" to="/pets/new">Add a pet</Link>}
										{user.canAdmin && (
											<>
												<div className="menusep" role="separator"></div>
												<span className="menulabel">Administration</span>
												<Link role="menuitem" to="/admin/users">Members</Link>
												<Link role="menuitem" to="/admin/activity">Activity log</Link>
												<Link role="menuitem" to="/import">Import a GEDCOM file</Link>
												<a role="menuitem" href="/export.ged" download>Download a backup</a>
											</>
										)}
										<div className="menusep" role="separator"></div>
										<Form method="post" action="/logout" reloadDocument>
											<button role="menuitem" className="menuitem">Sign out</button>
										</Form>
										<div className="menusep" role="separator"></div>
										<p className="menucredit">
											<Credit />
										</p>
									</div>
								)}
							</div>
						</>
					) : (
						<>
							<Link to="/login" aria-current={here('/login')}>Sign in</Link>
							<Link className="btn small primary" to="/register">Join</Link>
						</>
					)}
				</div>
			</header>

			<main className={[full && 'full', reader && 'tabbed'].filter(Boolean).join(' ') || undefined} style={{ '--header-h': `${headerHeight}px` } as React.CSSProperties}>
				{children}
			</main>

			{reader && (
				// phones: app-style tabs at the bottom, so nothing has to scroll sideways
				<nav className="tabbar" aria-label="Main">
					<Link to="/" aria-current={here('/')}><Icon name="tree" /><span>Tree</span></Link>
					<Link to="/people" aria-current={here('/people')}><Icon name="people" /><span>People</span></Link>
					<Link to="/pets" aria-current={here('/pets')}><Icon name="pets" /><span>Pets</span></Link>
					<Link to="/memories" aria-current={here('/memories')}><Icon name="memories" /><span>Memories</span></Link>
					{mine ? (
						<Link to={mine} aria-current={here(mine)}><Icon name="me" /><span>Me</span></Link>
					) : user?.canEdit ? (
						<Link to="/people/new" aria-current={here('/people/new')}><Icon name="plus" /><span>Add</span></Link>
					) : null}
				</nav>
			)}
		</>
	);
}

export default function App() {
	return (
		<Shell>
			<Outlet />
		</Shell>
	);
}

/** Errors (404, 403, 500…): the page chrome stays, with a plain message. */
export function ErrorBoundary() {
	const error = useRouteError();
	let status = 500;
	let message = 'Something went wrong on our side. Please try again in a moment.';
	if (isRouteErrorResponse(error)) {
		status = error.status;
		const d = error.data as unknown;
		message =
			d && typeof d === 'object' && 'message' in d
				? String((d as { message: unknown }).message)
				: typeof d === 'string' && d
					? d
					: status === 404
						? 'There’s nothing at this address.'
						: error.statusText || message;
	} else if (import.meta.env.DEV && error instanceof Error) {
		message = error.message;
	}
	const body = (
		<div className="narrow errorpage">
			<title>{`${status === 404 ? 'Not found' : 'Error'} · Family Tree Manager`}</title>
			<h1>{status === 404 ? 'Not found' : status === 403 ? 'Not allowed' : 'Something went wrong'}</h1>
			<p>{message}</p>
			<p>
				<Link to="/">Back to the family tree</Link>
			</p>
		</div>
	);
	// the loader may be what failed; without it there's no member to build the header from
	return useRouteLoaderData('root') ? <Shell>{body}</Shell> : body;
}
