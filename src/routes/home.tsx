import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Form, Link, useLocation, useNavigate, useNavigationType, type ShouldRevalidateFunctionArgs } from 'react-router';
import { scoped } from '#lib/css.ts';
import FamilyMap, { type Emphasis, type FamilyMapHandle, type NavDir } from '#lib/FamilyMap.tsx';
import MapSearch from '#lib/MapSearch.tsx';
import { buildKin, coupleStatus, immediateFamily, linkOf, pathEdges, phrase, relate, type Edge, type Relation } from '#lib/kinship.ts';
import { CHILD_TAG, PARENT_TAG } from '#lib/links.ts';
import { STATUS_TAG } from '#lib/couples.ts';
import { formatDate } from '#lib/dates.ts';
import { fullName, initials, lifespan, nameParts, type PersonSummary } from '#lib/people-format.ts';
import { kindText, petLabel, speciesIcon } from '#lib/pets.ts';
import { BOX_W, layoutForest, layoutTree, type AncestorNode, type DescendantNode, type Layout } from '#lib/tree-layout.ts';
import { useUser } from '#lib/user.ts';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { error, redirect } from '#lib/server/http.ts';
import { memoryCounts } from '#lib/server/memories.ts';
import { allSummaries, familyLinks, getPerson, loadMap, stats, wholeForest } from '#lib/server/people.ts';
import { petsByOwner } from '#lib/server/pets.ts';
import { SAMPLE_LOGINS, hasSample, loadSample, removeSample } from '#lib/server/sample.ts';
import styles from './home.module.css';
import type { Route } from './+types/home';

const c = scoped(styles);

const depth = (v: string | null, fallback: number) =>
	Math.min(6, Math.max(0, v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v)) : fallback));
const personId = (v: string | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 && getPerson(n) ? n : null;
};

/**
 *   /             every family, zoomed out
 *   /?family=ID   the same map, zoomed to one family branch (ID = the branch's head)
 *   /?at=ID       the same map, jumped to that person
 *   /?focus=ID    only that person's ancestors and descendants
 */
export function loader({ request, context }: Route.LoaderArgs) {
	const url = new URL(request.url);
	const base = {
		stats: stats(),
		hasSample: hasSample(),
		sampleLogins: SAMPLE_LOGINS,
		me: getUser(context)?.personId ?? null,
		families: familyLinks(),
		counts: memoryCounts(),
		pets: petsByOwner()
	};
	const focusId = personId(url.searchParams.get('focus'));
	const up = depth(url.searchParams.get('up'), 3);
	const down = depth(url.searchParams.get('down'), 4);
	const none = { forest: null, everyone: null, map: null, focus: null, at: null, family: null, up, down };

	if (focusId) {
		const f = getPerson(focusId)!;
		return {
			...base,
			...none,
			mode: 'focus' as const,
			everyone: allSummaries(),
			map: loadMap(focusId, up, down)!,
			focus: { id: f.id, given: f.given, surname: f.surname, suffix: f.suffix }
		};
	}
	if (base.stats.people === 0) return { ...base, ...none, mode: 'empty' as const };
	return {
		...base,
		...none,
		mode: 'whole' as const,
		forest: wholeForest(),
		at: personId(url.searchParams.get('at')),
		family: personId(url.searchParams.get('family'))
	};
}

/**
 * Going to the address the page was loaded with (double-clicking the centre person, Back between two identical
 * entries) keeps the data, as SvelteKit did; otherwise the map would re-frame itself. Like SvelteKit's page.url, the
 * router's current address ignores the changes made by replaceUrl.
 */
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
	if (!formMethod && nextUrl.href === currentUrl.href) return false;
	return defaultShouldRevalidate;
}

export async function action({ request, context }: Route.ActionArgs) {
	const fd = await request.formData();
	switch (fd.get('intent')) {
		case 'loadSample': {
			const user = requireAdmin(getUser(context));
			loadSample(user.id);
			audit(user.id, 'load-sample');
			redirect(303, '/');
		}
		case 'removeSample': {
			const user = requireAdmin(getUser(context));
			removeSample();
			audit(user.id, 'remove-sample');
			redirect(303, '/');
		}
	}
	error(400, 'Unknown action');
}

// ----- memories and life events on the info card -----
interface MemoryPreview {
	id: number;
	kind: 'story' | 'photo' | 'video';
	title: string;
	caption: string;
	html: string;
	media: { url: string; kind: 'image' | 'video' }[];
	author: { name: string };
}
type Moment = { label: string; date: string; place: string; detail: string; kind: string; other?: { id: number; name: string } };
const previewText = (m: MemoryPreview) => m.title || m.caption || m.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const emptyLayout: Layout = { boxes: [], lines: [], groups: [], minX: 0, minY: 0, width: 1, height: 1 };

// A faded stand-in tree for an empty database, so the page still shows what it is for.
const ph = (id: number, given: string, sex: 'M' | 'F'): PersonSummary => ({ id, given, surname: '', suffix: '', sex, birth_date: null, birth_year: null, death_date: null, death_year: null, deceased: 0 });
const phUp: AncestorNode = {
	person: ph(0, 'You', 'M'),
	parents: [
		{ person: ph(-1, 'Father', 'M'), parents: [{ person: ph(-3, 'Grandfather', 'M'), parents: [] }, { person: ph(-4, 'Grandmother', 'F'), parents: [] }] },
		{ person: ph(-2, 'Mother', 'F'), parents: [{ person: ph(-5, 'Grandfather', 'M'), parents: [] }, { person: ph(-6, 'Grandmother', 'F'), parents: [] }] }
	]
};
const phDown: DescendantNode = {
	person: ph(0, 'You', 'M'),
	spouses: [ph(-7, 'Partner', 'F')],
	children: [{ person: ph(-8, 'Child', 'F'), spouses: [], children: [] }, { person: ph(-9, 'Child', 'M'), spouses: [], children: [] }]
};
const phLayout = layoutTree(phUp, phDown);

const noSubscribe = () => () => {};
const get = (m: Map<number, number[]>, id: number) => m.get(id) ?? [];

export default function Home({ loaderData: data }: Route.ComponentProps) {
	const user = useUser();
	const goto = useNavigate();
	const location = useLocation();
	const navType = useNavigationType();

	// ----- what the map draws -----
	const layout = useMemo<Layout>(() => {
		if (data.mode === 'whole' && data.forest) return layoutForest(data.forest.roots);
		if (data.mode === 'focus' && data.map) return layoutTree(data.map.ancestors, data.map.descendants);
		return emptyLayout;
	}, [data.mode, data.forest, data.map]);

	// ----- everyone we know about, and how they're related -----
	const people = useMemo(() => {
		const m = new Map<number, PersonSummary>();
		for (const p of data.everyone ?? []) m.set(p.id, p);
		for (const b of layout.boxes) m.set(b.person.id, b.person);
		return m;
	}, [data.everyone, layout]);
	const peopleList = useMemo(() => [...people.values()], [people]);

	// ----- the address -----
	/**
	 * Change the address without loading the page again (SvelteKit's replaceState). Like SvelteKit, the entry keeps
	 * the address the page was really loaded with, and Back / Forward onto it start from that one (below).
	 */
	function replaceUrl(url: string) {
		const st = window.history.state ?? {};
		const usr = st.usr ?? {};
		window.history.replaceState({ ...st, usr: { ...usr, pageUrl: usr.pageUrl ?? location.pathname + location.search } }, '', url);
	}
	// The server render and hydration show the document's own address; only later Back / Forward visits look at pageUrl.
	const hydrating = !useSyncExternalStore(noSubscribe, () => true, () => false);
	const [arrival] = useState(() => (hydrating ? location : null));
	const pageUrl = navType === 'POP' && location !== arrival ? (location.state as { pageUrl?: string } | null)?.pageUrl : undefined;
	const shown = useMemo(() => {
		if (!pageUrl || data.mode !== 'whole') return { at: data.at, family: data.family };
		const q = new URL(pageUrl, 'http://x').searchParams;
		const id = (v: string | null) => {
			const n = Number(v);
			return Number.isInteger(n) && n > 0 && people.has(n) ? n : null;
		};
		return { at: id(q.get('at')), family: id(q.get('family')) };
	}, [pageUrl, data, people]);

	const [selected, setSelected] = useState<number | null>(null);
	const [hovered, setHovered] = useState<number | null>(null);
	const [family, setFamily] = useState<number | null>(shown.family);
	const [showPath, setShowPath] = useState(false);
	const [familiesOpen, setFamiliesOpen] = useState(false);
	const map = useRef<FamilyMapHandle>(null);

	// New data (after any navigation): back to the family in the address. This runs after the map's own effects,
	// exactly as before, so on arrival it can undo the branch the map picked for ?at= (see FamilyMap's re-frame).
	useEffect(() => setFamily(shown.family), [shown]);
	const kin = useMemo(() => buildKin(data.families), [data.families]);

	// Who "you" are: the account's own person, or someone picked on this device.
	const [localMe, setLocalMe] = useState<number | null>(null);
	useEffect(() => {
		const v = Number(localStorage.getItem('ft-me'));
		setLocalMe(Number.isInteger(v) && v > 0 ? v : null);
	}, []);
	const me = data.me ?? (localMe != null && people.has(localMe) ? localMe : null);
	function setMe(id: number | null) {
		setLocalMe(id);
		if (id == null) localStorage.removeItem('ft-me');
		else localStorage.setItem('ft-me', String(id));
	}

	const relCache = useRef(new Map<string, Relation | null>()).current;
	const familiesCount = data.families.length;
	const relationTo = useCallback(
		(id: number): Relation | null => {
			if (me == null) return null;
			const key = `${me}:${id}:${familiesCount}`;
			if (!relCache.has(key)) relCache.set(key, relate(kin, me, id, (id) => people.get(id)?.sex ?? 'U'));
			return relCache.get(key)!;
		},
		[me, kin, people, familiesCount, relCache]
	);
	const relText = useCallback(
		(id: number) => {
			const r = relationTo(id);
			return r && r.kind !== 'distant' ? phrase(r, 'your', false) : '';
		},
		[relationTo]
	);
	const describe = useCallback(
		(id: number) => {
			const t = relText(id);
			return t ? `, ${t}` : '';
		},
		[relText]
	);

	const sel = selected != null ? (people.get(selected) ?? null) : null;
	const selRel = sel ? relationTo(sel.id) : null;
	const selFam = useMemo(() => (sel ? immediateFamily(kin, sel.id) : null), [sel, kin]);
	// a new person on the card starts without the path shown
	const [pathFor, setPathFor] = useState(selected);
	if (pathFor !== selected) {
		setPathFor(selected);
		setShowPath(false);
	}

	// Light up the selected (or hovered) person's closest family, or the whole path between you and them.
	const emphasis = useMemo<Emphasis | null>(() => {
		if (showPath && selRel && selRel.path.length > 1) return { people: new Set(selRel.path), edges: pathEdges(kin, selRel.path), dim: true };
		const id = hovered ?? selected;
		if (id == null) return null;
		const f = immediateFamily(kin, id);
		const edges: Edge[] = [
			...f.parents.map((p): Edge => [p, id, 'child']),
			...f.children.map((c): Edge => [id, c, 'child']),
			...f.partners.map((s): Edge => [id, s, 'partner'])
		];
		return { people: new Set([id, ...f.parents, ...f.children, ...f.partners]), edges };
	}, [showPath, selRel, hovered, selected, kin]);

	/** Arrow keys on a person: up to a parent, down to a child, sideways to the nearest person in the row. */
	function navigate(id: number, dir: NavDir): number | null {
		const here = layout.boxes.find((b) => b.person.id === id && b.role !== 'ghost') ?? layout.boxes.find((b) => b.person.id === id);
		if (!here) return null;
		const onMap = (ids: number[]) => layout.boxes.filter((b) => ids.includes(b.person.id) && b.role !== 'ghost');
		const nearest = (bs: typeof layout.boxes) => bs.sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x))[0]?.person.id ?? null;
		if (dir === 'up') return nearest(onMap(get(kin.parents, id)));
		if (dir === 'down') return nearest(onMap(get(kin.children, id)));
		const row = layout.boxes.filter((b) => Math.abs(b.y - here.y) < 2 && b !== here && (dir === 'left' ? b.x < here.x : b.x > here.x));
		row.sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x));
		return row[0] && Math.abs(row[0].x - here.x) < BOX_W * 6 ? row[0].person.id : null;
	}

	// ----- navigation -----
	const focusUrl = (id: number) => `/?focus=${id}`;
	const depthUrl = (id: number, up: number, down: number) => `/?${new URLSearchParams({ focus: String(id), up: String(up), down: String(down) })}`;
	const centreFocus = (id: number) => {
		setSelected(null);
		return goto(depthUrl(id, data.up, data.down));
	};
	const setDepth = (up: number, down: number) =>
		data.focus && goto(depthUrl(data.focus.id, Math.min(6, Math.max(0, up)), Math.min(6, Math.max(0, down))));

	function jumpTo(p: { id: number }) {
		if (data.mode === 'focus' && !layout.boxes.some((b) => b.person.id === p.id)) return void goto(`/?at=${p.id}`);
		if (map.current?.reveal(p.id) && data.mode === 'whole') replaceUrl(`/?at=${p.id}`);
	}
	function onmapcenter(id: number) {
		if (data.mode === 'focus') centreFocus(id);
		else jumpTo({ id });
	}

	// Keep the address bar in step with the chosen family, so it can be bookmarked or shared.
	const lastFamily = useRef<number | null>(shown.family);
	useEffect(() => {
		const f = family;
		if (data.mode !== 'whole') {
			lastFamily.current = f;
			return;
		}
		if (f !== lastFamily.current) {
			lastFamily.current = f;
			replaceUrl(f != null ? `/?family=${f}` : '/');
		}
	}, [family, data]); // eslint-disable-line react-hooks/exhaustive-deps

	const groups = useMemo(() => [...layout.groups].filter((g) => g.count >= 2).sort((a, b) => b.count - a.count), [layout]);
	const currentGroup = family != null ? layout.groups.find((g) => g.id === family) : undefined;
	function chooseFamily(id: number | null) {
		setFamiliesOpen(false);
		if (id == null) map.current?.showAll();
		else map.current?.showFamily(id);
	}

	const [memories, setMemories] = useState<{ id: number; items: MemoryPreview[] } | null>(null);
	useEffect(() => {
		const id = selected;
		const n = id != null ? (data.counts[id] ?? 0) : 0;
		if (id == null || !n) {
			setMemories(null);
			return;
		}
		const ctl = new AbortController();
		fetch(`/api/memories?person=${id}&limit=3`, { signal: ctl.signal })
			.then((r) => (r.ok ? r.json() : []))
			.then((items: MemoryPreview[]) => setMemories({ id, items }))
			.catch(() => {});
		return () => ctl.abort();
	}, [selected, data.counts]);
	// Life events for the info card (birth and death are already in its header).
	const [life, setLife] = useState<{ id: number; moments: Moment[]; photos: number } | null>(null);
	useEffect(() => {
		const id = selected;
		if (id == null) return;
		const ctl = new AbortController();
		fetch(`/api/people/${id}/life`, { signal: ctl.signal })
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => d && setLife({ id, moments: d.moments.filter((m: Moment) => m.kind !== 'birth' && m.kind !== 'death'), photos: d.photos }))
			.catch(() => {});
		return () => ctl.abort();
	}, [selected]);

	const title = `${data.focus ? `${fullName(data.focus)} · ` : currentGroup ? `${currentGroup.label} · ` : ''}Family Tree Manager`;

	const chips = (label: string, ids: number[], tagOf: (id: number) => string = () => ''): ReactNode =>
		ids.length > 0 && (
			<div className={c('famrow')}>
				<span className={c('famlabel')}>{label}</span>{' '}
				<span className={c('famchips')}>
					{ids.slice(0, 8).map((id) => {
						const p = people.get(id);
						if (!p) return null;
						const tag = tagOf(id);
						return (
							<button key={id} type="button" className={c('pchip', `sex-${p.sex}`)} onClick={() => jumpTo({ id })} title={lifespan(p)}>
								{nameParts(p).given.split(' ')[0] || fullName(p)}
								{tag && <small className={c('ctag')}>{tag}</small>}
							</button>
						);
					})}
					{ids.length > 8 && <span className={c('muted')}>{`+${ids.length - 8}`}</span>}
				</span>
			</div>
		);

	return (
		<>
			<title>{title}</title>
			<div className={c('stage', { 'has-panel': !!sel })}>
				{/* keyed: the real map and the faded stand-in are two separate maps, each with its own view */}
				{data.mode !== 'empty' ? (
					<Fragment key="map">
						<FamilyMap
							ref={map}
							layout={layout}
							view={data.mode === 'whole' ? 'whole' : 'focus'}
							startAt={shown.at}
							selected={selected}
							onselect={setSelected}
							hovered={hovered}
							onhover={setHovered}
							family={family}
							onfamily={setFamily}
							emphasis={emphasis}
							me={me}
							counts={data.counts}
							pets={data.pets}
							describe={describe}
							navigate={navigate}
							oncenter={onmapcenter}
						/>

						<div className={c('float tl')}>
							<div className={c('maptitle')}>
								{data.mode === 'whole' ? (
									<>
										<div className={c('crumbs')}>
											{currentGroup && (
												<>
													<button type="button" className={c('link')} onClick={() => chooseFamily(null)}>
														All families
													</button>{' '}
													<span className={c('muted')}>›</span>{' '}
												</>
											)}
											<button type="button" className={c('famsel')} aria-expanded={familiesOpen} onClick={() => setFamiliesOpen(!familiesOpen)}>
												{currentGroup ? currentGroup.label : 'All families'}{' '}
												<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
													<path d="m4 6 4 4 4-4" />
												</svg>
											</button>
										</div>{' '}
										<span className={c('muted small')}>
											{currentGroup
												? `${currentGroup.count} people`
												: `${data.stats.people.toLocaleString()} people · ${groups.length} family branches`}
										</span>
									</>
								) : data.focus ? (
									<>
										<div className={c('crumbs')}>
											<Link className={c('link')} to={`/?at=${data.focus.id}`}>
												All families
											</Link>{' '}
											<span className={c('muted')}>›</span> <strong>{fullName(data.focus)}</strong>
										</div>{' '}
										<span className={c('muted small')}>ancestors &amp; descendants</span>
									</>
								) : null}
							</div>
							{familiesOpen && (
								<ul className={c('famlist')} role="list">
									<li>
										<button type="button" className={c({ on: family == null }) || undefined} onClick={() => chooseFamily(null)}>
											<span>All families</span>
											<small>{data.stats.people}</small>
										</button>
									</li>
									{groups.map((g) => (
										<li key={g.id}>
											<button type="button" className={c({ on: family === g.id }) || undefined} onClick={() => chooseFamily(g.id)}>
												<span>{g.label}</span>
												<small>{g.count}</small>
											</button>
										</li>
									))}
								</ul>
							)}
							<MapSearch people={peopleList} hint={relText} placeholder="Search for anyone…" onpick={jumpTo} />
							{me == null && user?.canRead && (
								<p className={c('mehint muted small')}>
									Tip: click yourself on the map and choose <em>“This is me”</em> to see how everyone is related to you.
								</p>
							)}
						</div>

						{data.mode === 'focus' && data.focus ? (
							<div className={c('float bl')}>
								<span className={c('stepper')} title="Generations above the centre person">
									<span className={c('muted')}>Ancestors</span>
									<button type="button" aria-label="Fewer ancestor generations" disabled={data.up <= 0} onClick={() => setDepth(data.up - 1, data.down)}>
										−
									</button>
									<output>{data.up}</output>
									<button type="button" aria-label="More ancestor generations" disabled={data.up >= 6} onClick={() => setDepth(data.up + 1, data.down)}>
										+
									</button>
								</span>
								<span className={c('stepper')} title="Generations below the centre person">
									<span className={c('muted')}>Descendants</span>
									<button type="button" aria-label="Fewer descendant generations" disabled={data.down <= 0} onClick={() => setDepth(data.up, data.down - 1)}>
										−
									</button>
									<output>{data.down}</output>
									<button type="button" aria-label="More descendant generations" disabled={data.down >= 6} onClick={() => setDepth(data.up, data.down + 1)}>
										+
									</button>
								</span>
							</div>
						) : data.hasSample && user?.canAdmin ? (
							<div className={c('float bl')}>
								<details className={c('sampleinfo')}>
									<summary className={c('muted')} style={{ cursor: 'pointer' }}>
										Sample data
									</summary>
									<div style={{ paddingTop: '.4rem', maxWidth: 330 }}>
										Test access levels by registering in a private window:
										<ul style={{ margin: '.3rem 0', paddingLeft: '1.1rem' }}>
											{data.sampleLogins.map((l) => (
												<li key={l.who}>{`${l.who}, ${l.dob}: ${l.note}`}</li>
											))}
										</ul>
										<Form
											method="post"
											onSubmit={(e) => {
												if (!confirm('Remove the sample family? Your own data is not affected.')) e.preventDefault();
											}}
										>
											<button className={c('secondary small')} name="intent" value="removeSample">
												Remove sample family
											</button>
										</Form>
									</div>
								</details>
							</div>
						) : null}

						{sel && selFam && infoCard()}
					</Fragment>
				) : (
					<Fragment key="empty">
						<FamilyMap layout={phLayout} placeholder />
						<div className={c('float cta')}>
							<h1>Your family tree starts here</h1>
							<p className={c('muted')} style={{ marginTop: 0 }}>
								There's nobody in the tree yet.
							</p>
							{user?.canAdmin ? (
								<>
									<div className={c('row')}>
										<Link className={c('btn primary')} to="/import">
											Import a GEDCOM file
										</Link>{' '}
										<Form method="post">
											<button name="intent" value="loadSample">
												Try the sample family
											</button>
										</Form>
									</div>
									{user?.canEdit && (
										<p className={c('hint')}>
											<Link to="/people/new">…or add people one at a time</Link>
										</p>
									)}
								</>
							) : user?.canEdit ? (
								<>
									<div className={c('row')}>
										<Link className={c('btn primary')} to="/people/new">
											Add the first person
										</Link>
									</div>
									<p className={c('hint')}>An administrator can also import a GEDCOM file.</p>
								</>
							) : (
								<p className={c('hint')}>An administrator needs to import a GEDCOM file or add people.</p>
							)}
						</div>
					</Fragment>
				)}
			</div>
		</>
	);

	// The info card for the selected person (called as a function, not mounted as a component, so it never remounts).
	function infoCard() {
		if (!sel || !selFam) return null;
		const n = nameParts(sel);
		const count = data.counts[sel.id] ?? 0;
		const first = n.given.split(' ')[0];
		return (
			<aside className={c('float panel')} aria-label={`About ${fullName(sel)}`}>
				<button className={c('link close')} type="button" aria-label="Close" onClick={() => setSelected(null)}>
					✕
				</button>{' '}
				<div className={c('phead')}>
					<div className={c('pav', `sex-${sel.sex}`)} aria-hidden="true">
						{sel.photo ? <img src={sel.photo} alt="" /> : initials(sel)}
					</div>{' '}
					<div>
						<h2>
							{n.given} <span className={c('sn')}>{[n.surname, n.suffix].filter(Boolean).join(' ')}</span>
						</h2>{' '}
						<div className={c('muted')}>
							{sel.birth_date || sel.death_date
								? `${sel.birth_date ? `Born ${formatDate(sel.birth_date)}` : ''}${sel.birth_date && sel.death_date ? ' · ' : ''}${sel.death_date ? `Died ${formatDate(sel.death_date)}` : ''}`
								: lifespan(sel) || 'Dates unknown'}
						</div>
					</div>
				</div>{' '}
				{me != null && sel.id === me ? (
					<div className={c('relbox you')}>
						This is you
						{data.me == null && (
							<>
								{' '}
								<button type="button" className={c('link small')} onClick={() => setMe(null)}>
									(not me)
								</button>
							</>
						)}
					</div>
				) : selRel ? (
					<>
						<div className={c('relbox')}>
							<span>{phrase(selRel)}</span>{' '}
							{selRel.path.length > 2 && (
								<button type="button" className={c('link small')} aria-pressed={showPath} onClick={() => setShowPath(!showPath)}>
									{showPath ? 'Hide' : 'Show how'}
								</button>
							)}
						</div>{' '}
						{showPath && (
							<ol className={c('pathlist')}>
								{selRel.path.map((id, i) => {
									const p = people.get(id);
									if (!p) return null;
									return (
										<li key={id}>
											<button type="button" className={c('link')} onClick={() => map.current?.reveal(id, false)}>
												{i === 0 ? 'You' : fullName(p)}
											</button>{' '}
											{i > 0 && i < selRel.path.length - 1 && <span className={c('muted')}>{`· ${relText(id)}`}</span>}
										</li>
									);
								})}
							</ol>
						)}
					</>
				) : me != null ? (
					<div className={c('relbox none')}>No known connection to you yet</div>
				) : null}{' '}
				<div className={c('fam')}>
					{chips('Parents', selFam.parents, (id) => PARENT_TAG[linkOf(kin, id, sel.id)])}
					{chips(selFam.partners.length > 1 ? 'Partners' : 'Partner', selFam.partners, (id) => STATUS_TAG[coupleStatus(kin, sel.id, id)])}
					{chips('Children', selFam.children, (id) => CHILD_TAG[linkOf(kin, sel.id, id)])}
					{chips('Siblings', selFam.siblings)}
					{(data.pets[sel.id]?.length ?? 0) > 0 && (
						<div className={c('famrow')}>
							<span className={c('famlabel')}>Pets</span>{' '}
							<span className={c('famchips')}>
								{data.pets[sel.id].slice(0, 8).map((pet) => (
									<Link key={pet.id} className={c('pchip petchip')} to={`/pets/${pet.id}`} title={kindText(pet)}>
										<span aria-hidden="true">{speciesIcon(pet.species)}</span> {petLabel(pet)}
									</Link>
								))}
								{data.pets[sel.id].length > 8 && <span className={c('muted')}>{`+${data.pets[sel.id].length - 8}`}</span>}
							</span>
						</div>
					)}
					{!selFam.parents.length && !selFam.partners.length && !selFam.children.length && (
						<p className={c('muted small')} style={{ margin: 0 }}>
							No family recorded yet.
						</p>
					)}
				</div>{' '}
				{life && life.id === sel.id && life.moments.length > 0 && (
					<div className={c('plife')}>
						<div className={c('row spread')}>
							<strong>Life</strong>{' '}
							{life.moments.length > 4 && (
								<Link className={c('small')} to={`/people/${sel.id}#life-h`}>
									{`All ${life.moments.length} events`}
								</Link>
							)}
						</div>{' '}
						<ul>
							{life.moments.slice(0, 4).map((m, i) => (
								<li key={i}>
									<span className={c('muted')}>{formatDate(m.date) || '—'}</span>{' '}
									<span>
										{m.label}
										{m.other && (
											<Fragment>
												{' '}
												<button type="button" className={c('link')} onClick={() => map.current?.reveal(m.other!.id)}>
													{m.other.name}
												</button>
											</Fragment>
										)}
										{m.place && (
<span className={c('muted')}>{` · ${m.place}`}</span>
										)}
									</span>
								</li>
							))}
						</ul>
					</div>
				)}{' '}
				<div className={c('pmem')}>
					<div className={c('row spread')}>
						<strong>Memories</strong>{' '}
						{count > 0 && (
							<Link className={c('small')} to={`/people/${sel.id}#memories`}>
								{`See all ${count}`}
							</Link>
						)}
					</div>{' '}
					{memories && memories.id === sel.id ? (
						<ul className={c('memprev')}>
							{memories.items.map((m) => (
								<li key={m.id}>
									<Link to={`/people/${sel.id}#memory-${m.id}`}>
										{m.media[0]?.kind === 'image' ? (
											<img src={m.media[0].url} alt="" loading="lazy" />
										) : m.media[0]?.kind === 'video' ? (
											<span className={c('vthumb')} aria-hidden="true">
												▶
											</span>
										) : (
											<span className={c('sthumb')} aria-hidden="true">
												❝
											</span>
										)}{' '}
										<span className={c('mtext')}>
											{previewText(m) || (m.kind === 'photo' ? (m.media.length > 1 ? `${m.media.length} photos` : 'Photo') : 'Video')}
											<small className={c('muted')}>{m.author.name}</small>
										</span>
									</Link>
								</li>
							))}
						</ul>
					) : !count ? (
						<p className={c('muted small')} style={{ margin: '.2rem 0 0' }}>
							{`No memories of ${first || 'them'} yet.`}
						</p>
					) : null}{' '}
					{user?.canPost && (
						<Link className={c('btn small share')} to={`/people/${sel.id}?share=1#memories`}>
							+ Share a memory
						</Link>
					)}
				</div>{' '}
				<div className={c('actions')}>
					<Link className={c('btn primary')} to={`/people/${sel.id}`}>
						Open profile
					</Link>{' '}
					{data.mode === 'whole' ? (
						<Link className={c('btn')} to={focusUrl(sel.id)}>
							{`Only ${first || 'their'}’s ancestors & descendants`}
						</Link>
					) : !data.focus || sel.id !== data.focus.id ? (
						<button type="button" onClick={() => centreFocus(sel.id)}>
							{`Centre the tree on ${first || 'them'}`}
						</button>
					) : null}{' '}
					<div className={c('row')} style={{ gap: '.4rem' }}>
						{user?.canEdit && (
							<Link className={c('btn secondary small')} to={`/people/${sel.id}/edit`}>
								Edit details
							</Link>
						)}{' '}
						<Link className={c('btn secondary small')} to={`/print?person=${sel.id}&scope=tree`}>
							Print this branch
						</Link>{' '}
						{data.me == null && me !== sel.id && (
							<button type="button" className={c('secondary small')} onClick={() => setMe(sel.id)} title="Only on this device. Ask an administrator to link your account permanently.">
								This is me
							</button>
						)}
					</div>
				</div>
			</aside>
		);
	}
}
