import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link, useFetcher } from 'react-router';
import { scoped } from './css.ts';
import MemoryComposer, { isPet, type Subject } from './MemoryComposer.tsx';
import { whenText, type WhenMode } from './memory-when.ts';
import { fullName, initials, type PersonSummary } from './people-format.ts';
import { petLabel, type PetSummary } from './pets.ts';
import { PinIcon } from './PlaceField.tsx';
import { addressLine, placeKey, type Place } from './places.ts';
import type { RichNode } from './richtext.ts';
import styles from './MemoryCard.module.css';

const c = scoped(styles);

export interface MemoryCardData {
	id: number;
	kind: 'story' | 'photo' | 'video';
	title: string;
	doc: RichNode | null;
	html: string;
	caption: string;
	happened: string;
	happenedMode?: WhenMode;
	happenedTime?: string;
	place?: Place;
	createdAt: string;
	updatedAt: string;
	media: { id: number; url: string; kind: 'image' | 'video'; width: number | null; height: number | null; caption: string }[];
	author: { id: number | null; name: string; personId: number | null; photo?: string | null };
	/** e.g. "Timothy’s son", worked out on the server. */
	authorRelation?: string;
	people: PersonSummary[];
	pets: PetSummary[];
	mine: boolean;
	canDelete: boolean;
}

const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
/** "3 days ago", "last month"… (database times are UTC). */
export function ago(sqlTime: string, now = Date.now()): string {
	const t = Date.parse(sqlTime.replace(' ', 'T') + 'Z');
	if (!Number.isFinite(t) || !rtf) return sqlTime;
	const s = Math.round((t - now) / 1000);
	const steps: [number, Intl.RelativeTimeFormatUnit][] = [
		[60, 'second'],
		[3600, 'minute'],
		[86400, 'hour'],
		[86400 * 7, 'day'],
		[86400 * 30, 'week'],
		[86400 * 365, 'month'],
		[Infinity, 'year']
	];
	const div: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 86400 * 7, month: 86400 * 30, year: 86400 * 365 };
	for (const [limit, unit] of steps) if (Math.abs(s) < limit) return Math.abs(s) < 45 && unit === 'second' ? 'just now' : rtf.format(Math.round(s / div[unit]), unit);
	return sqlTime;
}

const KIND = { story: 'Story', photo: 'Photo', video: 'Video' } as const;
/** The tiles a collage shows before "+N". */
const COLLAGE = 5;

type Photo = MemoryCardData['media'][number];

/** Several photos as a neat collage; a tap opens the viewer on that photo. */
function Collage({ photos, author, onopen }: { photos: Photo[]; author: string; onopen: (i: number) => void }) {
	const shown = photos.slice(0, COLLAGE);
	const extra = photos.length - shown.length;
	return (
		<div className={c('collage', `n${Math.min(photos.length, COLLAGE)}`)}>
			{shown.map((ph, i) => (
				<button
					key={ph.id}
					type="button"
					className={c('cell')}
					onClick={() => onopen(i)}
					aria-label={extra > 0 && i === shown.length - 1 ? `View all ${photos.length} photos` : `View photo ${i + 1} of ${photos.length}`}
				>
					<img src={ph.url} alt={ph.caption || `Photo ${i + 1} shared by ${author}`} loading="lazy" />
					{extra > 0 && i === shown.length - 1 && <span className={c('plus')}>{`+${extra}`}</span>}
				</button>
			))}
		</div>
	);
}

/** Full-screen photos: arrows, arrow keys or a swipe move between them. */
function Viewer({ photos, start, caption, onclose }: { photos: Photo[]; start: number; caption: string; onclose: () => void }) {
	const dlg = useRef<HTMLDialogElement>(null);
	const [i, setI] = useState(start);
	const swipe = useRef<{ x: number; y: number } | null>(null);
	const n = photos.length;
	const go = (d: number) => setI((x) => (x + d + n) % n);
	useEffect(() => {
		dlg.current?.showModal();
	}, []);
	const ph = photos[i];
	function onkey(e: KeyboardEvent) {
		if (e.key === 'ArrowRight') go(1);
		else if (e.key === 'ArrowLeft') go(-1);
		else if (e.key === 'Home') setI(0);
		else if (e.key === 'End') setI(n - 1);
		else return;
		e.preventDefault();
	}
	function down(e: PointerEvent) {
		if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY };
	}
	function up(e: PointerEvent) {
		const s = swipe.current;
		swipe.current = null;
		if (!s) return;
		const dx = e.clientX - s.x;
		if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(dx < 0 ? 1 : -1);
	}
	const words = ph.caption || (n === 1 ? caption : '');
	return (
		<dialog
			ref={dlg}
			className={c('viewer')}
			onClose={onclose}
			onKeyDown={onkey}
			onClick={(e) => e.target === dlg.current && dlg.current?.close()}
			aria-label={n > 1 ? `Photo ${i + 1} of ${n}` : 'Photo'}
		>
			<div className={c('stage')} onPointerDown={down} onPointerUp={up} onPointerCancel={() => (swipe.current = null)}>
				<img key={ph.id} src={ph.url} alt={ph.caption || `Photo ${i + 1}`} draggable={false} />
				{n > 1 && (
					<>
						<button type="button" className={c('nav prev')} aria-label="Previous photo" onClick={() => go(-1)}>
							‹
						</button>
						<button type="button" className={c('nav next')} aria-label="Next photo" onClick={() => go(1)}>
							›
						</button>
					</>
				)}
			</div>
			{(words || n > 1) && (
				<div className={c('vbar')}>
					{n > 1 && <span className={c('count')} aria-live="polite">{`${i + 1} / ${n}`}</span>}
					{words && <p>{words}</p>}
				</div>
			)}
			{/* the next and previous photos, loaded ahead so moving between them is instant */}
			<div hidden>
				{n > 1 && [photos[(i + 1) % n], photos[(i - 1 + n) % n]].map((x) => <img key={x.id} src={x.url} alt="" />)}
			</div>
			<button type="button" className={c('close')} aria-label="Close" onClick={() => dlg.current?.close()}>
				✕
			</button>
		</dialog>
	);
}

export default function MemoryCard({
	m,
	about,
	showAbout = false,
	me = null
}: {
	m: MemoryCardData;
	/** The person (or pet) whose page this is (to leave them out of "also about"). */
	about?: Subject | null;
	/** Show who the memory is about (on the family-wide feed). */
	showAbout?: boolean;
	me?: { given: string; surname: string; photo?: string | null } | null;
}) {
	const [editing, setEditing] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const [menu, setMenu] = useState(false);
	const [viewing, setViewing] = useState<number | null>(null);
	const del = useFetcher();

	const long = m.kind === 'story' && m.html.length > 1400;
	const aboutPet = !!about && isPet(about);
	const others = m.people.filter((p) => aboutPet || p.id !== about?.id);
	const otherPets = m.pets.filter((p) => !aboutPet || p.id !== about?.id);
	const photos = m.media.filter((x) => x.kind === 'image');
	const video = m.media.find((x) => x.kind === 'video');
	const aboutAll: { key: string; to: string; label: string }[] = [
		...m.people.map((p) => ({ key: `p${p.id}`, to: `/people/${p.id}`, label: fullName(p) })),
		...m.pets.map((p) => ({ key: `pet${p.id}`, to: `/pets/${p.id}`, label: `${petLabel(p)} 🐾` }))
	];
	const authorParts = m.author.name.split(' ');
	// when it happened, as the sharer gave it (the time it was posted is shown separately as "Shared …")
	const when = whenText({ mode: m.happenedMode ?? 'text', happened: m.happened, time: m.happenedTime ?? '' });

	return (
		<article className={c('memory')} id={`memory-${m.id}`}>
			{editing && about ? (
				<MemoryComposer about={about} me={me} memory={m} oncancel={() => setEditing(false)} ondone={() => setEditing(false)} />
			) : (
				<>
					<header>
						<div className={c('av')} aria-hidden="true">
							{m.author.photo ? <img src={m.author.photo} alt="" /> : initials({ given: authorParts[0] ?? '', surname: authorParts.at(-1) ?? '' })}
						</div>
						<div className={c('by')}>
							<div>
								{m.author.personId ? (
									<Link className={c('name')} to={`/people/${m.author.personId}`}>
										{m.author.name}
									</Link>
								) : (
									<strong>{m.author.name}</strong>
								)}
								{m.authorRelation && <span className={c('muted')}> · {m.authorRelation}</span>}
							</div>
							<div className={c('muted small')}>
								{`${m.kind === 'photo' && photos.length > 1 ? `${photos.length} photos` : KIND[m.kind]} · Shared `}
								{/* relative to "now", which differs a little between the server and the browser */}
								<time dateTime={m.createdAt.replace(' ', 'T') + 'Z'} title={m.createdAt + ' UTC'} suppressHydrationWarning>
									{ago(m.createdAt)}
								</time>
								{m.updatedAt !== m.createdAt && (
									<>
										{' '}
										<span title={`Edited ${ago(m.updatedAt)}`} suppressHydrationWarning>
											{' · edited'}
										</span>
									</>
								)}
							</div>
						</div>
						{(m.mine || m.canDelete) && (
							<div className={c('more')}>
								<button type="button" className={c('link')} aria-label="Options" aria-expanded={menu} onClick={() => setMenu((o) => !o)}>
									•••
								</button>
								{menu && (
									<div className={c('menu')}>
										{m.mine && about && (
											<button
												type="button"
												onClick={() => {
													setEditing(true);
													setMenu(false);
												}}
											>
												Edit
											</button>
										)}
										<del.Form
											method="post"
											action="/memories"
											onSubmit={(e) => {
												if (!confirm(m.mine ? 'Delete this memory? This can’t be undone.' : `Remove this memory shared by ${m.author.name}?`)) e.preventDefault();
												setMenu(false);
											}}
										>
											<input type="hidden" name="intent" value="delete" />
											<input type="hidden" name="id" value={m.id} />
											<button className={c('dangerlink')}>Delete</button>
										</del.Form>
									</div>
								)}
							</div>
						)}
					</header>

					{showAbout && (
						<div className={c('about small')}>
							About
							{aboutAll.map((x, i) => (
								<Fragment key={x.key}>
									{i ? (i === aboutAll.length - 1 ? ' and ' : ', ') : ' '}
									<Link to={x.to}>{x.label}</Link>
								</Fragment>
							))}
						</div>
					)}

					{(when || m.place?.name) && (
						<div className={c('facts')}>
							{when && (
								<div className={c('happened')} title="When this happened">
									<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
										<rect x="2.5" y="3.5" width="11" height="10" rx="2" />
										<path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
									</svg>
									<span className={c('sr')}>Happened: </span>
									{when}
								</div>
							)}
							{m.place?.name && (
								<Link
									className={c('happened where')}
									to={`/places?p=${encodeURIComponent(placeKey(m.place))}`}
									title={[addressLine(m.place), 'Every memory from here, on the map'].filter(Boolean).join(' · ')}
								>
									<PinIcon size={14} />
									<span className={c('sr')}>Where: </span>
									<span className={c('wname')}>{m.place.name}</span>
								</Link>
							)}
						</div>
					)}

					{m.title && <h3>{m.title}</h3>}

					{m.kind === 'story' ? (
						<>
							<div className={c('story prose', { clamped: long && !expanded })} dangerouslySetInnerHTML={{ __html: m.html }} />
							{long && (
								<button type="button" className={c('link')} onClick={() => setExpanded((x) => !x)}>
									{expanded ? 'Show less' : 'Read more'}
								</button>
							)}
						</>
					) : photos.length === 1 ? (
						<button type="button" className={c('photo')} onClick={() => setViewing(0)} aria-label="View photo full size">
							<img
								src={photos[0].url}
								alt={m.caption || `Photo shared by ${m.author.name}`}
								loading="lazy"
								width={photos[0].width ?? undefined}
								height={photos[0].height ?? undefined}
							/>
						</button>
					) : photos.length > 1 ? (
						<Collage photos={photos} author={m.author.name} onopen={setViewing} />
					) : video ? (
						<video className={c('video')} src={`${video.url}#t=0.1`} controls playsInline preload="metadata"></video>
					) : (
						<p className={c('muted')}>{`This ${m.kind} is no longer available.`}</p>
					)}
					{viewing != null && photos.length > 0 && <Viewer photos={photos} start={viewing} caption={m.caption} onclose={() => setViewing(null)} />}

					{m.caption && m.kind !== 'story' && <p className={c('caption')}>{m.caption}</p>}

					{others.length + otherPets.length > 0 && !showAbout && (
						<div className={c('also small')}>
							<span className={c('muted')}>Also about</span>
							{others.map((p) => (
								<Link key={p.id} className={c('tag')} to={`/people/${p.id}`}>
									{fullName(p)}
								</Link>
							))}
							{otherPets.map((p) => (
								<Link key={`pet-${p.id}`} className={c('tag')} to={`/pets/${p.id}`}>
									{`🐾 ${petLabel(p)}`}
								</Link>
							))}
						</div>
					)}
				</>
			)}
		</article>
	);
}
