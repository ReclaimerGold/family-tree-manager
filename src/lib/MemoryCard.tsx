import { Fragment, useRef, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { scoped } from './css.ts';
import MemoryComposer from './MemoryComposer.tsx';
import { whenText, type WhenMode } from './memory-when.ts';
import { fullName, initials, type PersonSummary } from './people-format.ts';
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
	createdAt: string;
	updatedAt: string;
	media: { url: string; kind: 'image' | 'video'; width: number | null; height: number | null } | null;
	author: { id: number | null; name: string; personId: number | null; photo?: string | null };
	/** e.g. "Timothy’s son", worked out on the server. */
	authorRelation?: string;
	people: PersonSummary[];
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

export default function MemoryCard({
	m,
	about,
	showAbout = false,
	me = null
}: {
	m: MemoryCardData;
	/** The person whose page this is (to leave them out of "also about"). */
	about?: PersonSummary | null;
	/** Show who the memory is about (on the family-wide feed). */
	showAbout?: boolean;
	me?: { given: string; surname: string; photo?: string | null } | null;
}) {
	const [editing, setEditing] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const [menu, setMenu] = useState(false);
	const lightbox = useRef<HTMLDialogElement>(null);
	const del = useFetcher();

	const long = m.kind === 'story' && m.html.length > 1400;
	const others = m.people.filter((p) => p.id !== about?.id);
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
								{`${KIND[m.kind]} · Shared `}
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
							{m.people.map((p, i) => (
								<Fragment key={p.id}>
									{i ? (i === m.people.length - 1 ? ' and ' : ', ') : ' '}
									<Link to={`/people/${p.id}`}>{fullName(p)}</Link>
								</Fragment>
							))}
						</div>
					)}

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
					) : m.media?.kind === 'image' ? (
						<>
							<button type="button" className={c('photo')} onClick={() => lightbox.current?.showModal()} aria-label="View photo full size">
								<img
									src={m.media.url}
									alt={m.caption || `Photo shared by ${m.author.name}`}
									loading="lazy"
									width={m.media.width ?? undefined}
									height={m.media.height ?? undefined}
								/>
							</button>
							<dialog ref={lightbox} className={c('lightbox')} onClick={(e) => e.target === lightbox.current && lightbox.current?.close()}>
								<img src={m.media.url} alt={m.caption || 'Photo'} />
								{m.caption && <p>{m.caption}</p>}
								<button type="button" className={c('close')} aria-label="Close" onClick={() => lightbox.current?.close()}>
									✕
								</button>
							</dialog>
						</>
					) : m.media?.kind === 'video' ? (
						<video className={c('video')} src={`${m.media.url}#t=0.1`} controls playsInline preload="metadata"></video>
					) : (
						<p className={c('muted')}>{`This ${m.kind} is no longer available.`}</p>
					)}

					{m.caption && m.kind !== 'story' && <p className={c('caption')}>{m.caption}</p>}

					{others.length > 0 && !showAbout && (
						<div className={c('also small')}>
							<span className={c('muted')}>Also about</span>
							{others.map((p) => (
								<Link key={p.id} className={c('tag')} to={`/people/${p.id}`}>
									{fullName(p)}
								</Link>
							))}
						</div>
					)}
				</>
			)}
		</article>
	);
}
