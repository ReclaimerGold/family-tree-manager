import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { scoped } from '#lib/css.ts';
import { dateProblem } from '#lib/dates.ts';
import { EDITOR_SHOWS, SHOWS, SORTS, ageText, fullName, initials, lifespan, nameParts, type ShowKey, type SortKey } from '#lib/people-format.ts';
import { getUser } from '#lib/server/context.ts';
import { getDb } from '#lib/server/db.ts';
import { searchPersons } from '#lib/server/people.ts';
import { relationsTo } from '#lib/server/relations.ts';
import { useUser } from '#lib/user.ts';
import styles from './people.module.css';
import type { Route } from './+types/people';

const c = scoped(styles);
const PAGE = 48;

export function loader({ request, context }: Route.LoaderArgs) {
	const url = new URL(request.url);
	const q = (url.searchParams.get('q') ?? '').slice(0, 100);
	const sortParam = url.searchParams.get('sort') ?? '';
	const showParam = url.searchParams.get('show') ?? '';
	const sort: SortKey = sortParam in SORTS ? (sortParam as SortKey) : 'name';
	const show: ShowKey = showParam in SHOWS ? (showParam as ShowKey) : 'all';
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	const { rows, total } = searchPersons(q, PAGE, (page - 1) * PAGE, { sort, show });
	const relations = relationsTo(getUser(context)?.personId, rows.map((r) => r.id));
	// "Dates to check": say what's wrong with each one
	const dateIssues: Record<number, string[]> = {};
	if (show === 'dates' && rows.length) {
		const never = new Date(8.64e15);
		const evq = getDb().prepare(`SELECT label, date FROM events WHERE person_id = ? AND date <> '' AND type NOT IN ('BIRT', 'DEAT')`);
		for (const r of rows) {
			const out: string[] = [];
			const b = dateProblem(r.birth_date, never);
			const d = dateProblem(r.death_date, never);
			if (b) out.push(`Born: ${b}`);
			if (d) out.push(`Died: ${d}`);
			for (const e of evq.all(r.id) as { label: string; date: string }[]) {
				const p = dateProblem(e.date, never);
				if (p) out.push(`${e.label}: ${p}`);
			}
			dateIssues[r.id] = out;
		}
	}
	return { q, sort, show, page, pages: Math.max(1, Math.ceil(total / PAGE)), total, rows, relations, dateIssues };
}

export default function People({ loaderData: data }: Route.ComponentProps) {
	const canEdit = useUser()?.canEdit;
	const navigate = useNavigate();

	const [q, setQ] = useState(data.q);
	useEffect(() => setQ(data.q), [data.q]);

	/** Build a /people URL, changing some parameters and resetting the page. */
	function url(changes: { q?: string; sort?: SortKey; show?: ShowKey; page?: number }) {
		const next = { q: data.q, sort: data.sort, show: data.show, page: 1, ...changes };
		const sp = new URLSearchParams();
		if (next.q) sp.set('q', next.q);
		if (next.sort !== 'name') sp.set('sort', next.sort);
		if (next.show !== 'all') sp.set('show', next.show);
		if (next.page > 1) sp.set('page', String(next.page));
		const s = sp.toString();
		return `/people${s ? `?${s}` : ''}`;
	}
	const go = (changes: Parameters<typeof url>[0]) => navigate(url(changes));

	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	function onsearch(value: string) {
		setQ(value);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => go({ q: value.trim() }), 250);
	}

	return (
		<>
			<title>People · Family Tree Manager</title>

			<div className="row spread" style={{ marginBottom: '.75rem' }}>
				<h1 style={{ margin: 0 }}>People</h1>
				{canEdit && (
					<Link className="btn primary addperson" to="/people/new">
						+ Add person
					</Link>
				)}
			</div>

			<form
				className="toolbar"
				method="GET"
				onSubmit={(e) => {
					e.preventDefault();
					clearTimeout(timer.current);
					go({ q: q.trim() });
				}}
			>
				<input type="search" name="q" value={q} onChange={(e) => onsearch(e.target.value)} placeholder="Search by name…" aria-label="Search people" />
				<label className="sortpick">
					<span className="muted">Sort</span>{' '}
					<select aria-label="Sort by" value={data.sort} onChange={(e) => go({ sort: e.currentTarget.value as SortKey })}>
						{Object.entries(SORTS).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</select>
				</label>
			</form>

			<div className="chips" role="group" aria-label="Show">
				{Object.entries(SHOWS)
					.filter(([key]) => canEdit || !EDITOR_SHOWS.has(key))
					.map(([key, label]) => (
						<Link
							key={key}
							className={c('chipbtn', { on: data.show === key })}
							aria-current={data.show === key ? 'true' : undefined}
							to={url({ show: key as ShowKey })}
						>
							{label}
						</Link>
					))}
				<span className="muted" style={{ marginLeft: 'auto' }}>
					{data.total.toLocaleString()} {data.total === 1 ? 'person' : 'people'}
					{data.q ? ` matching “${data.q}”` : ''}
				</span>
			</div>

			{data.rows.length ? (
				<div className="tiles">
					{data.rows.map((p) => {
						const age = ageText(p);
						const life = lifespan(p);
						const n = nameParts(p);
						const issues = data.dateIssues[p.id];
						const rel = data.relations[p.id];
						return (
							<div key={p.id} className={c('tile', { dead: !!p.deceased || p.death_year != null })}>
								<div className={`avatar sex-${p.sex}`} aria-hidden="true">
									{p.photo ? <img src={p.photo} alt="" /> : initials(p)}
								</div>
								<div className="tilebody">
									<Link className="name" to={`/people/${p.id}`} title={fullName(p)}>
										{n.given}
										{n.given && n.surname ? ' ' : ''}
										<span className="sn">{[n.surname, n.suffix].filter(Boolean).join(' ')}</span>
									</Link>
									<div className="meta">{[life, age].filter(Boolean).join(' · ') || 'Dates unknown'}</div>
									{issues?.length ? (
										<>
											{issues.map((issue) => (
												<div key={issue} className={c('issue')}>
													{issue}
												</div>
											))}
											<Link className={c('fixlink')} to={`/people/${p.id}/edit`}>
												Fix dates →
											</Link>
										</>
									) : (
										p.birth_place && <div className="meta">Born in {p.birth_place}</div>
									)}
									{p.occupation && <div className="meta">{p.occupation}</div>}
									{(rel || !!p.memories) && (
										<div className="badges">
											{rel && <span className={c('badge rel', { self: rel === 'You' })}>{rel}</span>}
											{!!p.memories && (
												<span className="badge">
													{p.memories} {p.memories === 1 ? 'memory' : 'memories'}
												</span>
											)}
										</div>
									)}
								</div>
								<Link className="treelink" to={`/?at=${p.id}`} title="Show in the family tree" aria-label={`Show ${fullName(p)} in the family tree`}>
									<svg viewBox="0 0 16 16" width="16" height="16">
										<path d="M8 2v4M3 14v-4h10v4M8 6v4" />
										<circle cx="8" cy="2.5" r="1.5" />
										<circle cx="3" cy="13" r="1.5" />
										<circle cx="13" cy="13" r="1.5" />
									</svg>
								</Link>
							</div>
						);
					})}
				</div>
			) : (
				<div className="card" style={{ textAlign: 'center', padding: '2rem' }}>
					<p style={{ marginTop: 0 }}>
						<strong>No one found.</strong>
					</p>
					<p className="muted">{data.q || data.show !== 'all' ? 'Try a different search or filter.' : 'The tree is empty so far.'}</p>
					{(data.q || data.show !== 'all') && (
						<Link className="btn" to="/people">
							Clear search and filters
						</Link>
					)}
				</div>
			)}

			{data.pages > 1 && (
				<nav className="row spread" style={{ marginTop: '1rem' }} aria-label="Pages">
					{data.page > 1 ? (
						<Link className="btn small" to={url({ page: data.page - 1 })}>
							← Previous
						</Link>
					) : (
						<span></span>
					)}
					<span className="muted">
						Page {data.page} of {data.pages}
					</span>
					{data.page < data.pages ? (
						<Link className="btn small" to={url({ page: data.page + 1 })}>
							Next →
						</Link>
					) : (
						<span></span>
					)}
				</nav>
			)}
		</>
	);
}
