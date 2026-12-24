import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useNavigation } from 'react-router';
import PersonPicker from '#lib/PersonPicker.tsx';
import PrintChart from '#lib/PrintChart.tsx';
import PrintProfile from '#lib/PrintProfile.tsx';
import { scoped } from '#lib/css.ts';
import { formatDate } from '#lib/dates.ts';
import { useClientHeight, useClientWidth } from '#lib/hooks.ts';
import { fullName, initials, lifespan, nameParts, type PersonSummary } from '#lib/people-format.ts';
import {
	CHART_PAD,
	bySurname,
	MANY_PROFILES,
	MARGIN,
	MAX_DEPTH,
	MAX_SCALE,
	MIN_READABLE,
	PAPERS,
	PARTS,
	SCOPES,
	estimatePages,
	fitScale,
	optionsQuery,
	pageBox,
	readOptions,
	tileChart,
	type Part,
	type PrintOptions
} from '#lib/print.ts';
import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { defaultFocus, getPerson } from '#lib/server/people.ts';
import { buildDocument } from '#lib/server/print.ts';
import { BOX_H, BOX_W } from '#lib/tree-layout.ts';
import { useUser } from '#lib/user.ts';
import type { Route } from './+types/print';
import styles from './print.module.css';

const c = scoped(styles);

/** The print builder. Everything it shows is decided by the address (see #lib/print.ts). */
export function loader({ request, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const asked = readOptions(new URL(request.url).searchParams);
	// the person defaults to the viewer, then to the head of the oldest family
	const person = [asked.person, user.personId, defaultFocus()].find((id) => id != null && getPerson(id)) ?? null;
	const doc = buildDocument(user, { ...asked, person });
	const options: PrintOptions = { ...asked, person, include: doc.include };
	return {
		options,
		doc,
		preparedBy: `${user.given.replace(/,/g, '')} ${user.surname}`.trim(),
		generated: new Date().toISOString()
	};
}

// ----- charts: fitted to the page, or cut into pieces when too small to read -----
const HEAD = 34; // running header
const CHART_TOP = 46; // title and note
const LEGEND = 26;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** Printed size of a chart's names, in points. */
const pt = (scale: number) => Math.round(13 * scale * 0.75 * 10) / 10;

function RunHead({ title, made }: { title: string; made: string }) {
	return (
		<header className={c('runhead')}>
			<span>Family Tree · {title}</span>
			<span>{made}</span>
		</header>
	);
}

function Stepper({ label, value, which, onchange }: { label: string; value: number; which: 'up' | 'down'; onchange: (v: number) => void }) {
	return (
		<div className={c('gens')}>
			<span>{label}</span>
			<span className={c('stepper')}>
				<button type="button" aria-label={`Fewer generations ${which}`} disabled={value <= 1} onClick={() => onchange(value - 1)}>
					−
				</button>
				<output>{value}</output>
				<button type="button" aria-label={`More generations ${which}`} disabled={value >= MAX_DEPTH} onClick={() => onchange(value + 1)}>
					+
				</button>
			</span>
		</div>
	);
}

type Data = Route.ComponentProps['loaderData'];
type Chart = ReturnType<typeof fitCharts>[number];

/** Charts fitted to the page, or cut into pieces when too small to read. */
function fitCharts(data: Data) {
	const o = data.options;
	const pb = pageBox(o.paper, o.orient);
	const area = { w: pb.contentWidth, h: pb.contentHeight - HEAD - CHART_TOP - LEGEND - 6 };
	return data.doc.charts.map((ch) => {
		const L = ch.layout;
		const bounds = { x: L.minX - CHART_PAD, y: L.minY - CHART_PAD, width: L.width + 2 * CHART_PAD, height: L.height + 2 * CHART_PAD };
		const scale = fitScale(bounds.width, bounds.height, area.w, area.h, MAX_SCALE);
		const boxes = L.boxes.map((b) => ({ x: b.x, y: b.y, width: BOX_W, height: BOX_H }));
		const tiling = scale < MIN_READABLE ? tileChart(bounds, area.w, area.h, { boxes }) : null;
		const pages =
			o.split && tiling
				? tiling.tiles.map((t, i) => ({ view: t, w: area.w, h: area.h, part: `Part ${i + 1} of ${tiling.tiles.length} · row ${t.row + 1}, column ${t.col + 1}` }))
				: [{ view: bounds, w: bounds.width * scale, h: bounds.height * scale, part: '' }];
		return { ...ch, scale, tiling, pages, people: L.boxes.filter((b) => b.role !== 'ghost').length };
	});
}

/**
 * The printed pages. Kept apart (and memoised) so that what only changes the builder around them (the "Updating…"
 * state, the page count, the preview's zoom) doesn't redraw hundreds of pages.
 */
const Sheets = memo(function Sheets({ data, charts, me, made }: { data: Data; charts: Chart[]; me: number | null; made: string }) {
	const o = data.options;
	const doc = data.doc;
	const has = (p: Part) => o.include.includes(p);
	const focus = doc.focus;
	const chartPages = charts.reduce((n, ch) => n + ch.pages.length, 0);
	// the directory, A to Z
	const directory = [...doc.people].sort(bySurname);
	const rowsById = new Map(doc.people.map((p) => [p.id, p]));
	return (
		<>
			{has('cover') && doc.people.length > 0 && (
				<section className={c('sheet fixed cover')}>
					<RunHead title={doc.title} made={made} />
					<div className={c('coverbody')}>
						<p className={c('eyebrow')}>Family Tree</p>
						<h1>{doc.title}</h1>
						<p className={c('sub')}>{doc.subtitle}</p>
						{focus && o.scope !== 'everyone' && (
							<div className={c('bigav', `sex-${focus.sex}`)} aria-hidden="true">
								{focus.photo ? <img src={focus.photo} alt="" /> : initials(nameParts(focus))}
							</div>
						)}
						<div className={c('contents')}>
							<h2>In this document</h2>
							<ol>
								{chartPages > 0 && (
									<li>
										<span>Tree chart{charts.length > 1 ? 's' : ''}</span>
										<span>{plural(chartPages, 'page')}</span>
									</li>
								)}
								{has('directory') && (
									<li>
										<span>Directory of everyone included</span>
										<span>{plural(doc.people.length, 'person', 'people')}</span>
									</li>
								)}
								{has('profiles') && (
									<li>
										<span>A page for each person{has('memories') ? ', with their memories' : ''}</span>
										<span>{plural(doc.profiles.length, 'profile')}</span>
									</li>
								)}
							</ol>
						</div>
						<p className={c('prepared')}>
							Prepared by {data.preparedBy} on {made}
							<br />
							Made with Family Tree Manager by Ferrix Systems
						</p>
					</div>
				</section>
			)}

			{charts.map((ch, ci) =>
				ch.pages.map((pg, pi) => (
					<section key={`${ci}-${pi}`} className={c('sheet fixed chartsheet')}>
						<RunHead title={doc.title} made={made} />
						<div className={c('charthead')}>
							<h2>{ch.title}</h2>
							<p>{[ch.note, pg.part].filter(Boolean).join(' · ')}</p>
						</div>
						<div className={c('chartarea')}>
							<PrintChart layout={ch.layout} view={pg.view} width={pg.w} height={pg.h} focusId={o.scope === 'everyone' ? null : o.person} meId={me} />
						</div>
						<div className={c('key')}>
							<span>
								<svg width="26" height="8" aria-hidden="true">
									<path d="M1 4h24" stroke="#6f5e56" strokeWidth="2" />
								</svg>{' '}
								By birth
							</span>
							<span>
								<svg width="26" height="8" aria-hidden="true">
									<path d="M1 4h24" stroke="#6f5e56" strokeWidth="2" strokeDasharray="6 4" />
								</svg>{' '}
								Adopted
							</span>
							<span>
								<svg width="26" height="8" aria-hidden="true">
									<path d="M2 4h23" stroke="#6f5e56" strokeWidth="2" strokeDasharray="1.5 4" strokeLinecap="round" />
								</svg>{' '}
								Step, foster or guardian
							</span>
							<span>
								<i className={c('sw m')}></i> Male <i className={c('sw f')}></i> Female
							</span>
							{ch.people !== ch.layout.boxes.length && (
								<span>
									<i className={c('sw g')}></i> Shown again beside a partner
								</span>
							)}
						</div>
					</section>
				))
			)}

			{has('directory') && doc.people.length > 0 && (
				<section className={c('sheet directory')}>
					<RunHead title={doc.title} made={made} />
					<div className={c('dirhead')}>
						<h2>Directory</h2>
						<p>{plural(directory.length, 'person', 'people')}, by last name</p>
					</div>
					<table>
						<thead>
							<tr>
								<th>Name</th>
								<th>Born</th>
								<th>Died</th>
								<th>Relationship</th>
							</tr>
						</thead>
						<tbody>
							{directory.map((p) => {
								const n = nameParts(p);
								const dead = !!p.deceased || p.death_year != null;
								return (
									<tr key={p.id}>
										<td className={c('nm')}>
											<span className={c('nmrow')}>
												<i className={c('sw', p.sex === 'M' ? 'm' : p.sex === 'F' ? 'f' : 'u')}></i>
												<span>
													<strong>{n.surname || '—'}</strong>
													{n.given || n.suffix ? `, ${[n.given, n.suffix].filter(Boolean).join(' ')}` : ''}
													{p.nickname && <span className={c('m')}> “{p.nickname}”</span>}
												</span>
											</span>
										</td>
										<td>
											{formatDate(p.birth_date) || (p.birth_year ?? '')}
											{p.birth_place && <span className={c('m pl')}>{p.birth_place}</span>}
										</td>
										<td>
											{dead && (formatDate(p.death_date) || p.death_year || 'Deceased')}
											{p.death_place && <span className={c('m pl')}>{p.death_place}</span>}
										</td>
										<td className={c('m')}>{p.relation}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</section>
			)}

			{has('profiles') &&
				doc.profiles.map((pr) => {
					const row = rowsById.get(pr.id);
					return row ? (
						<section key={pr.id} className={c('sheet profile')}>
							<RunHead title={doc.title} made={made} />
							<PrintProfile row={row} profile={pr} memories={has('memories')} />
						</section>
					) : null;
				})}
		</>
	);
});

export default function Print({ loaderData: data }: Route.ComponentProps) {
	const o = data.options;
	const doc = data.doc;
	const pb = pageBox(o.paper, o.orient);
	const me = useUser()?.personId ?? null;
	const has = (p: Part) => o.include.includes(p);
	const navigate = useNavigate();

	// ----- changing the options (everything lives in the address) -----
	function update(patch: Partial<PrintOptions>, opts: { resetParts?: boolean } = {}) {
		const next = { ...o, ...patch };
		const q = new URLSearchParams(optionsQuery(next));
		// a new scope gets the contents that suit it (a profile per person is fine for 5 people, not for 375)
		if (opts.resetParts) q.delete('include');
		navigate(`?${q}`, { replace: true, preventScrollReset: true });
	}
	function toggle(part: Part, on: boolean) {
		let include = on ? [...o.include, part] : o.include.filter((p) => p !== part);
		if (part === 'memories' && on && !include.includes('profiles')) include = [...include, 'profiles'];
		if (part === 'profiles' && !on) include = include.filter((p) => p !== 'memories');
		update({ include });
	}
	const pick = (p: PersonSummary) => update({ person: p.id, ...(o.scope === 'everyone' ? { scope: 'tree' as const } : {}) }, { resetParts: o.scope === 'everyone' });
	const busy = useNavigation().state !== 'idle';

	// ----- charts: fitted to the page, or cut into pieces when too small to read -----
	const charts = useMemo(() => fitCharts(data), [data]);
	const tooSmall = charts.filter((ch) => ch.tiling && !o.split);
	const splitPages = tooSmall.reduce((n, ch) => n + (ch.tiling?.tiles.length ?? 1), 0);

	// ----- size of the document -----
	const chartPages = charts.reduce((n, ch) => n + ch.pages.length, 0);
	const estimate = estimatePages({ include: o.include, people: doc.people.length, chartPages, contentHeight: pb.contentHeight, memories: doc.memoryCount });
	// once drawn, count the pages each sheet really needs
	const sheetsEl = useRef<HTMLDivElement>(null);
	// a count belongs to the pages it was measured on: new pages show "About…" until they've been measured too
	const [counted, setCounted] = useState<{ of: Data; n: number } | null>(null);
	const measured = counted?.of === data ? counted.n : null;
	useEffect(() => {
		const el = sheetsEl.current;
		if (!el) return;
		const box = pageBox(data.options.paper, data.options.orient);
		// The room the browser really lays a page out in: the area inside the margins, rounded up to a whole pixel
		// (Letter landscape: 710.4px of paper, 711px of room), plus the 1/64px it allows before breaking.
		const room = Math.ceil(box.contentHeight - 0.001) + 1 / 64;
		/**
		 * Pages a long table takes, broken the way the browser does: whole rows, with the header repeated on each page.
		 * Rows are measured unrounded: they're fractions of a pixel tall (36.45px), and offsetHeight's whole pixels add
		 * up to several pixels on a page, enough to miss the last row spilling onto a page of its own.
		 */
		function tablePages(sheet: HTMLElement): number {
			const table = sheet.querySelector('table');
			if (!table) return 1;
			// the preview is zoomed with a transform; the sheet is exactly one page wide, which gives the zoom
			const zoomed = sheet.getBoundingClientRect();
			const k = zoomed.width / box.width || 1;
			const tall = (e: Element) => e.getBoundingClientRect().height / k;
			const head = table.tHead ? tall(table.tHead) : 0;
			let pages = 1;
			let used = (table.getBoundingClientRect().top - zoomed.top) / k - box.top + head;
			for (const tr of table.tBodies[0]?.rows ?? []) {
				const h = tall(tr);
				if (used + h > room) {
					pages++;
					used = head;
				}
				used += h;
			}
			return pages;
		}
		const id = requestAnimationFrame(() => {
			let n = 0;
			for (const s of el.querySelectorAll<HTMLElement>('.sheet')) {
				if (s.classList.contains('fixed')) n += 1;
				else if (s.classList.contains('directory')) n += tablePages(s);
				// layout sizes (offset*), which the preview's zoom doesn't change; a pixel over is a page over
				// (a rough count: profiles keep some blocks whole, so the page's paper size is the safer measure here)
				else n += Math.max(1, Math.ceil((s.scrollHeight - box.top - box.bottom - 0.5) / box.contentHeight));
			}
			setCounted({ of: data, n });
		});
		return () => cancelAnimationFrame(id);
	}, [data]);
	const pages = measured ?? estimate.total;

	// ----- fitting the preview on screen -----
	const previewEl = useRef<HTMLDivElement>(null);
	const previewW = useClientWidth(previewEl);
	const innerH = useClientHeight(sheetsEl);
	const zoom = previewW ? Math.min(1, (previewW - 2) / pb.width) : 1;

	// ----- words -----
	const generated = new Date(data.generated);
	const made = `${generated.getUTCDate()} ${MONTHS[generated.getUTCMonth()]} ${generated.getUTCFullYear()}`;
	const focus = doc.focus;
	const scopeHasUp = o.scope === 'ancestors' || o.scope === 'tree';
	const scopeHasDown = o.scope === 'descendants' || o.scope === 'tree';
	const pageCss =
		`@page { size: ${pb.css}; margin: ${MARGIN.top}in ${MARGIN.side}in ${MARGIN.bottom}in; ` +
		`@bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, Helvetica, sans-serif; color: #8a7d74; } }`;

	const sheetVars = {
		transform: zoom < 1 ? `scale(${zoom})` : undefined,
		'--pw': `${pb.width}px`,
		'--ph': `${pb.height}px`,
		'--pt': `${pb.top}px`,
		'--ps': `${pb.side}px`,
		'--pb': `${pb.bottom}px`,
		'--ch': `${pb.contentHeight}px`
	} as CSSProperties;

	return (
		<>
			<title>{`${doc.title || 'Print'} · Family Tree Manager`}</title>
			<style>{pageCss}</style>

			<div className={c('printpage')}>
				<div className={c('pagehead noprint')}>
					<div>
						<h1>Print or save as PDF</h1>
						<p className={c('muted lead')}>Choose who and what to include. The preview shows the pages as they’ll print.</p>
					</div>
					<div className={c('go')}>
						<button type="button" className={c('primary printbtn')} onClick={() => window.print()} disabled={!doc.people.length}>
							<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
								<path d="M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17" />
								<path d="M7 14h10v6.5H7z" />
							</svg>
							Print / Save as PDF
						</button>
						<p className={c('hint')}>
							In the print window, choose <strong>Save as PDF</strong> as the destination to get a file.
						</p>
					</div>
				</div>

				<div className={c('builder')}>
					<aside className={c('controls noprint')} aria-label="What to print">
						<section className={c('ctl')}>
							<h2>Who</h2>
							{focus && o.scope !== 'everyone' && (
								<div className={c('who')}>
									<span className={c('avatar', `sex-${focus.sex}`)} aria-hidden="true">
										{focus.photo ? <img src={focus.photo} alt="" /> : initials(nameParts(focus))}
									</span>
									<span className={c('whobody')}>
										<strong>{fullName(focus)}</strong>
										<span className={c('muted')}>
											{lifespan(focus) || 'Dates unknown'}
											{focus.id === me && ' · you'}
										</span>
									</span>
								</div>
							)}
							<PersonPicker label={o.scope === 'everyone' ? 'Start from someone' : 'Choose someone else'} placeholder="Type a name…" onpick={pick} />

							<fieldset className={c('scopes')}>
								<legend>Include</legend>
								{SCOPES.map((s) => (
									<label key={s.value} className={c('opt', { on: o.scope === s.value })}>
										<input type="radio" name="scope" value={s.value} checked={o.scope === s.value} onChange={() => update({ scope: s.value }, { resetParts: true })} />
										<span>
											<span className={c('ol')}>{s.label}</span>
											<span className={c('oh')}>{s.hint}</span>
										</span>
									</label>
								))}
							</fieldset>
							{(scopeHasUp || scopeHasDown) && (
								<div className={c('gensrow')}>
									{scopeHasUp && <Stepper label="Generations up" value={o.up} which="up" onchange={(up) => update({ up })} />}
									{scopeHasDown && <Stepper label="Generations down" value={o.down} which="down" onchange={(down) => update({ down })} />}
								</div>
							)}
						</section>

						<section className={c('ctl')}>
							<h2>What</h2>
							{PARTS.map((part) => (
								<label key={part.value} className={c('opt', { on: has(part.value), indent: part.value === 'memories' })}>
									<input type="checkbox" checked={has(part.value)} onChange={(e) => toggle(part.value, e.currentTarget.checked)} />
									<span>
										<span className={c('ol')}>{part.label}</span>
										<span className={c('oh')}>{part.hint}</span>
									</span>
								</label>
							))}
						</section>

						<section className={c('ctl')}>
							<h2>Paper</h2>
							<div className={c('seg')} role="group" aria-label="Paper size">
								{PAPERS.map((p) => (
									<button key={p.value} type="button" className={c({ on: o.paper === p.value })} aria-pressed={o.paper === p.value} onClick={() => update({ paper: p.value })}>
										{p.label}
									</button>
								))}
							</div>
							<div className={c('seg')} role="group" aria-label="Orientation">
								<button type="button" className={c({ on: o.orient === 'portrait' })} aria-pressed={o.orient === 'portrait'} onClick={() => update({ orient: 'portrait' })}>
									<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
										<rect x="3.5" y="1.5" width="9" height="13" rx="1" />
									</svg>{' '}
									Portrait
								</button>
								<button type="button" className={c({ on: o.orient === 'landscape' })} aria-pressed={o.orient === 'landscape'} onClick={() => update({ orient: 'landscape' })}>
									<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
										<rect x="1.5" y="3.5" width="13" height="9" rx="1" />
									</svg>{' '}
									Landscape
								</button>
							</div>
						</section>
					</aside>

					<div className={c('previewcol')}>
						<div className={c('summary noprint')} aria-live="polite">
							<div className={c('counts')}>
								<strong>{busy ? 'Updating…' : `${measured == null ? 'About ' : ''}${plural(pages, 'page')}`}</strong>
								<span className={c('muted')}>
									{plural(doc.people.length, 'person', 'people')}
									{doc.memoryCount > 0 && has('memories') && ` · ${plural(doc.memoryCount, 'memory', 'memories')}`}
								</span>
							</div>

							{!doc.people.length ? (
								<p className={c('warn')}>There’s nobody to print yet.</p>
							) : !o.include.length ? (
								<p className={c('warn')}>Tick at least one thing to include.</p>
							) : null}
							{has('profiles') && doc.people.length > MANY_PROFILES && (
								<div className={c('warn')}>
									<p>
										That’s a profile page for each of {doc.people.length} people
										{doc.profiles.length < doc.people.length && ` (only the first ${doc.profiles.length} are included)`}. The directory lists everyone on a few pages.
									</p>
									<button
										type="button"
										className={c('small')}
										onClick={() => update({ include: [...o.include.filter((p) => p !== 'profiles' && p !== 'memories'), ...(has('directory') ? [] : ['directory' as const])] })}
									>
										Print the directory instead
									</button>
								</div>
							)}
							{tooSmall.length > 0 && (
								<div className={c('warn')}>
									<p>
										{`${tooSmall.length === 1 ? 'The tree chart' : `${tooSmall.length} charts`} would print too small to read (names about ${pt(Math.min(...tooSmall.map((ch) => ch.scale)))}pt). `}
										{(scopeHasUp || scopeHasDown) && 'Fewer generations would help.'}
									</p>
									<div className={c('row')}>
										<button type="button" className={c('small')} onClick={() => update({ split: true })}>
											{`Spread over ${plural(splitPages, 'page')}`}
										</button>
										{o.orient === 'portrait' && (
											<button type="button" className={c('small secondary')} onClick={() => update({ orient: 'landscape' })}>
												Turn the page sideways
											</button>
										)}
									</div>
								</div>
							)}
							{o.split && charts.some((ch) => ch.tiling) && (
								<div className={c('info')}>
									<p>Big charts are spread over several pages: trim the edges and tape them together. Each page says where it goes.</p>
									<button type="button" className={c('small secondary')} onClick={() => update({ split: false })}>
										Fit each chart on one page
									</button>
								</div>
							)}
							{has('chart') && o.scope === 'everyone' && charts.length > 0 ? (
								<p className={c('info')}>
									The whole tree is charted one family branch per page ({plural(charts.length, 'branch', 'branches')}).
									{doc.skippedBranches > 0 &&
										` ${plural(doc.skippedBranches, 'smaller branch', 'smaller branches')} with only one or two people ${doc.skippedBranches === 1 ? 'is' : 'are'} left to the directory.`}
								</p>
							) : has('chart') && !charts.length && doc.people.length > 0 ? (
								<p className={c('info')}>There’s no family to chart for {focus ? nameParts(focus).given.split(' ')[0] : 'them'} yet.</p>
							) : null}
							{pages > 120 && <p className={c('info')}>This is a long document. Your browser may take a minute to prepare it for printing.</p>}
						</div>

						<div ref={previewEl} className={c('preview', { fit: zoom < 1 })} style={{ height: zoom < 1 ? `${innerH * zoom}px` : undefined }}>
							<div ref={sheetsEl} className={c('sheets', { busy })} style={sheetVars}>
								<Sheets data={data} charts={charts} me={me} made={made} />
							</div>
						</div>
					</div>
				</div>
			</div>
		</>
	);
}
