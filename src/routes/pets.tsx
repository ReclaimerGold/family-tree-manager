import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { scoped } from '#lib/css.ts';
import { SPECIES, asSpecies, isGone, kindText, petLabel, petYears, speciesIcon, type Species } from '#lib/pets.ts';
import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { listPets, petCount, type PetShow } from '#lib/server/pets.ts';
import { useUser } from '#lib/user.ts';
import styles from './pets.module.css';
import type { Route } from './+types/pets';

const c = scoped(styles);
const SHOWS: Record<PetShow, string> = { all: 'All', living: 'Still with us', gone: 'Over the Rainbow Bridge 🌈' };

export function loader({ request, context }: Route.LoaderArgs) {
	requireReader(getUser(context));
	const url = new URL(request.url);
	const q = (url.searchParams.get('q') ?? '').slice(0, 100);
	const s = url.searchParams.get('show');
	const show: PetShow = s === 'living' || s === 'gone' ? s : 'all';
	const k = url.searchParams.get('kind');
	const kind: Species | null = k ? asSpecies(k) : null;
	const pets = listPets({ q, show, species: kind });
	return { q, show, kind, pets, total: petCount() };
}

export default function Pets({ loaderData: data }: Route.ComponentProps) {
	const canEdit = useUser()?.canEdit;
	const navigate = useNavigate();
	const [q, setQ] = useState(data.q);
	useEffect(() => setQ(data.q), [data.q]);

	function url(changes: { q?: string; show?: PetShow; kind?: Species | null }) {
		const next = { q: data.q, show: data.show, kind: data.kind, ...changes };
		const sp = new URLSearchParams();
		if (next.q) sp.set('q', next.q);
		if (next.show !== 'all') sp.set('show', next.show);
		if (next.kind) sp.set('kind', next.kind);
		const s = sp.toString();
		return `/pets${s ? `?${s}` : ''}`;
	}
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	function onsearch(value: string) {
		setQ(value);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => navigate(url({ q: value.trim() })), 250);
	}
	const filtered = !!(data.q || data.show !== 'all' || data.kind);

	return (
		<>
			<title>Pets · Family Tree Manager</title>

			<div className="row spread" style={{ marginBottom: '.75rem' }}>
				<h1 style={{ margin: 0 }}>Pets</h1>
				{canEdit && (
					<Link className="btn primary" to="/pets/new">
						+ Add a pet
					</Link>
				)}
			</div>

			{data.total > 0 && (
				<>
					<form
						className="toolbar"
						method="GET"
						onSubmit={(e) => {
							e.preventDefault();
							clearTimeout(timer.current);
							navigate(url({ q: q.trim() }));
						}}
					>
						<input type="search" name="q" value={q} onChange={(e) => onsearch(e.target.value)} placeholder="Search by name, breed or owner…" aria-label="Search pets" />
						<label className="sortpick">
							<span className="muted">Kind</span>{' '}
							<select aria-label="Kind of animal" value={data.kind ?? ''} onChange={(e) => navigate(url({ kind: (e.currentTarget.value || null) as Species | null }))}>
								<option value="">Every kind</option>
								{SPECIES.map((s) => (
									<option key={s.value} value={s.value}>
										{`${s.icon} ${s.value === 'small' ? 'Small pets' : s.label}`}
									</option>
								))}
							</select>
						</label>
					</form>

					<div className="chips" role="group" aria-label="Show">
						{(Object.entries(SHOWS) as [PetShow, string][]).map(([key, label]) => (
							<Link key={key} className={c('chipbtn', { on: data.show === key })} aria-current={data.show === key ? 'true' : undefined} to={url({ show: key })}>
								{label}
							</Link>
						))}
						<span className="muted" style={{ marginLeft: 'auto' }}>
							{`${data.pets.length} ${data.pets.length === 1 ? 'pet' : 'pets'}`}
							{data.q ? ` matching “${data.q}”` : ''}
						</span>
					</div>
				</>
			)}

			{data.pets.length ? (
				<div className="tiles">
					{data.pets.map((p) => (
						<div key={p.id} className={c('tile', { dead: isGone(p) })}>
							<div className={c('avatar pet')} aria-hidden="true">
								{p.photo ? <img src={p.photo} alt="" /> : speciesIcon(p.species)}
							</div>
							<div className="tilebody">
								<Link className="name" to={`/pets/${p.id}`} title={p.name}>
									<span className="sn">{petLabel(p)}</span>
								</Link>
								<div className="meta">{[kindText(p), petYears(p)].filter(Boolean).join(' · ')}</div>
								{p.owners.length > 0 && (
									<div className="meta">
										{p.owners.map((o, i) => (
											<span key={o.id}>
												{i ? (i === p.owners.length - 1 ? ' and ' : ', ') : `${isGone(p) ? 'Belonged to' : 'Belongs to'} `}
												<Link className={c('owner')} to={`/people/${o.id}`}>
													{o.name}
												</Link>
											</span>
										))}
									</div>
								)}
								{p.memories > 0 && (
									<div className="badges">
										<span className="badge">
											{p.memories} {p.memories === 1 ? 'memory' : 'memories'}
										</span>
									</div>
								)}
							</div>
						</div>
					))}
				</div>
			) : (
				<div className={c('card empty')}>
					{filtered ? (
						<>
							<p>
								<strong>No pets found.</strong>
							</p>
							<p className="muted">Try a different search or filter.</p>
							<Link className="btn" to="/pets">
								Show every pet
							</Link>
						</>
					) : (
						<>
							<p className={c('big')} aria-hidden="true">
								🐕 🐈 🐎
							</p>
							<p>
								<strong>No pets yet.</strong>
							</p>
							<p className="muted">The dogs, cats, horses and every other animal that was part of the family belong here too.</p>
							{canEdit && (
								<Link className="btn primary" to="/pets/new">
									+ Add the first one
								</Link>
							)}
						</>
					)}
				</div>
			)}
		</>
	);
}
