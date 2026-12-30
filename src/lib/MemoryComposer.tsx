import { Fragment, useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { scoped } from './css.ts';
import DateField from './DateField.tsx';
import PersonPicker from './PersonPicker.tsx';
import PlaceField, { PinIcon } from './PlaceField.tsx';
import RichEditor from './RichEditor.tsx';
import { parseDate } from './dates.ts';
import { isoOf, whenText, type WhenMode } from './memory-when.ts';
import { fullName, initials, type PersonSummary } from './people-format.ts';
import { MAX_PHOTOS, petLabel, speciesIcon, type PetSummary } from './pets.ts';
import { NO_PLACE, type Place } from './places.ts';
import type { RichNode } from './richtext.ts';
import styles from './MemoryComposer.module.css';

const c = scoped(styles);

export type MemoryKind = 'story' | 'photo' | 'video';
export interface EditableMemory {
	id: number;
	kind: MemoryKind;
	title: string;
	doc: RichNode | null;
	caption: string;
	happened: string;
	happenedMode?: WhenMode;
	happenedTime?: string;
	place?: Place;
	media: { id: number; url: string; kind: 'image' | 'video'; caption?: string }[];
	people: PersonSummary[];
	pets?: PetSummary[];
}

/** Who (or which pet) a memory is shared from. */
export type Subject = PersonSummary | PetSummary;
export const isPet = (s: Subject): s is PetSummary => 'species' in s;

const MAX = { photo: 30, video: 500 }; // MB, matches the server
const PARALLEL = 3; // uploads at a time
const KINDS: { k: MemoryKind; icon: string; label: string }[] = [
	{ k: 'story', icon: '✍️', label: 'Story' },
	{ k: 'photo', icon: '🖼️', label: 'Photo' },
	{ k: 'video', icon: '🎬', label: 'Video' }
];
const WHEN_TABS: { m: WhenMode; label: string; hint: string }[] = [
	{ m: 'date', label: 'Approximate', hint: 'A year, a month, “about”, “between”…' },
	{ m: 'exact', label: 'Exact', hint: 'The day, and the time if you know it' },
	{ m: 'text', label: 'In words', hint: 'Describe it your own way' }
];

/** A photo or video in the form: uploading (no id yet) or uploaded. */
type Item = { key: string; id: number | null; url: string; kind: 'image' | 'video'; caption: string; progress: number | null };
let keySeq = 0;
const newKey = () => `m${++keySeq}`;

/** Everything the form holds, as it starts for this memory (or a new one). */
function startFrom(memory: EditableMemory | null, about: Subject, startOpen: MemoryKind | null) {
	const h = memory?.happened ?? '';
	const whenMode: WhenMode = h ? (memory?.happenedMode ?? 'text') : 'date';
	return {
		kind: (memory?.kind ?? startOpen ?? null) as MemoryKind | null,
		title: memory?.title ?? '',
		doc: memory?.doc ?? null,
		caption: memory?.caption ?? '',
		// when it happened (never the time it's shared)
		whenMode,
		whenDate: whenMode === 'date' ? h : '', // standard text for the date picker
		whenWords: whenMode === 'text' ? h : '',
		whenIso: whenMode === 'exact' ? isoOf(h) : '', // exact: yyyy-mm-dd
		whenTime: whenMode === 'exact' ? (memory?.happenedTime ?? '') : '', // exact: hh:mm
		place: memory?.place ?? NO_PLACE,
		people: memory ? [...memory.people] : isPet(about) ? [] : [about],
		pets: memory ? [...(memory.pets ?? [])] : isPet(about) ? [about] : [],
		media: (memory?.media ?? []).map((m): Item => ({ key: newKey(), id: m.id, url: m.url, kind: m.kind, caption: m.caption ?? '', progress: null }))
	};
}

function Avatar({ p, cls }: { p: { given: string; surname: string; sex?: string; photo?: string | null }; cls: string }) {
	return (
		<span className={c('face', cls, `sex-${p.sex ?? 'U'}`)} aria-hidden="true">
			{p.photo ? <img src={p.photo} alt="" /> : initials(p)}
		</span>
	);
}

function PetAvatar({ p }: { p: PetSummary }) {
	return (
		<span className={c('face sm petface')} aria-hidden="true">
			{p.photo ? <img src={p.photo} alt="" /> : speciesIcon(p.species)}
		</span>
	);
}

/** Share a memory of someone or a pet (or edit one): a story, photos or a video. Posts to the /memories action. */
export default function MemoryComposer({
	about,
	me = null,
	memory = null,
	startOpen = null,
	oncancel,
	ondone
}: {
	/** The person (or pet) the memory is (first) about. */
	about: Subject;
	/** Author initials (and picture) for the avatar. */
	me?: { given: string; surname: string; photo?: string | null } | null;
	/** Editing an existing memory instead of sharing a new one. */
	memory?: EditableMemory | null;
	/** Open straight away on this type. */
	startOpen?: MemoryKind | null;
	oncancel?: () => void;
	ondone?: () => void;
}) {
	const [f, setF] = useState(() => startFrom(memory, about, startOpen));
	const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
	const { kind, title, doc, caption, whenMode, whenDate, whenWords, whenIso, whenTime, place, people, pets, media } = f;
	const [dateKey, setDateKey] = useState(0);
	const [editorKey, setEditorKey] = useState(0);
	const [error, setError] = useState('');
	const [dragging, setDragging] = useState(false);
	// uploads: the ones running, and the ones waiting their turn
	const running = useRef(new Map<string, XMLHttpRequest>());
	const queue = useRef<{ key: string; file: File; kind: 'image' | 'video' }[]>([]);
	const fetcher = useFetcher<{ memoryError?: string; memorySaved?: boolean }>();
	const busy = fetcher.state !== 'idle';
	const editing = !!memory;

	function stopUploads() {
		queue.current = [];
		for (const req of running.current.values()) req.abort();
		running.current.clear();
	}
	useEffect(() => stopUploads, []);
	function reset(next: Partial<typeof f> = {}) {
		stopUploads();
		setF({ ...startFrom(memory, about, startOpen), ...next });
		setDateKey((k) => k + 1);
		setEditorKey((k) => k + 1);
		setError('');
	}
	// start over whenever the memory or person changes
	const ids = `${memory?.id ?? ''}:${isPet(about) ? 'pet' : 'person'}${about.id}`;
	const lastIds = useRef(ids);
	useEffect(() => {
		if (lastIds.current === ids) return;
		lastIds.current = ids;
		reset();
	}, [ids]);

	// the answer from the server: a message to show, or done (a new memory clears the form)
	const handled = useRef<unknown>(null);
	useEffect(() => {
		const res = fetcher.data;
		if (fetcher.state !== 'idle' || !res || res === handled.current) return;
		handled.current = res;
		if (res.memoryError || !res.memorySaved) {
			setError(String(res.memoryError ?? 'Something went wrong.'));
			return;
		}
		if (!editing) reset({ kind: null });
		ondone?.();
	}, [fetcher.state, fetcher.data]);

	const first = isPet(about) ? about.name : about.given.replace(/,/g, ' ').trim().split(/\s+/)[0] || fullName(about);
	const uploading = media.filter((m) => m.id == null).length;
	const tagCount = people.length + pets.length;
	const ready = !busy && !uploading && tagCount > 0 && (kind === 'story' ? !!doc : kind === 'photo' || kind === 'video' ? media.length > 0 : false);
	const pad = (n: number) => String(n).padStart(2, '0');
	const now = new Date();
	const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	const exactText = whenIso ? parseDate(whenIso).text : '';
	const exactPreview = exactText ? whenText({ mode: 'exact', happened: exactText, time: whenTime }) : '';

	const patch = (key: string, p: Partial<Item>) => setF((s) => ({ ...s, media: s.media.map((m) => (m.key === key ? { ...m, ...p } : m)) }));
	const drop = (key: string) =>
		setF((s) => {
			const gone = s.media.find((m) => m.key === key);
			if (gone?.url.startsWith('blob:')) URL.revokeObjectURL(gone.url);
			return { ...s, media: s.media.filter((m) => m.key !== key) };
		});

	/** Start waiting uploads, a few at a time. */
	function pump() {
		while (running.current.size < PARALLEL && queue.current.length) {
			const { key, file, kind: mediaKind } = queue.current.shift()!;
			const req = new XMLHttpRequest();
			running.current.set(key, req);
			const done = () => {
				running.current.delete(key);
				pump();
			};
			req.open('POST', `/api/media?kind=${mediaKind}`);
			req.upload.onprogress = (e) => e.lengthComputable && patch(key, { progress: e.loaded / e.total });
			req.onload = () => {
				let res: { id?: number; url?: string; error?: string; message?: string } = {};
				try {
					res = JSON.parse(req.responseText);
				} catch {
					/* not JSON */
				}
				if (req.status === 200 && res.id) patch(key, { id: res.id, progress: null });
				else {
					drop(key);
					setError(res.error ?? res.message ?? (req.status === 413 ? 'That file is too large.' : 'An upload failed. Please try again.'));
				}
				done();
			};
			req.onerror = () => {
				drop(key);
				setError('An upload failed. Check your connection and try again.');
				done();
			};
			req.send(file);
		}
	}

	function pickFiles(list: FileList | File[] | null | undefined) {
		const files = [...(list ?? [])];
		if (!files.length || !kind || kind === 'story') return;
		setError('');
		const mediaKind = kind === 'photo' ? 'image' : 'video';
		const fits = (file: File) =>
			!file.type || file.type.startsWith(`${mediaKind}/`) || (kind === 'photo' ? /\.(heic|heif)$/i : /\.(mov|mp4|m4v|webm)$/i).test(file.name);
		const ok = files.filter(fits);
		if (!ok.length) {
			setError(kind === 'photo' ? 'Please choose photos.' : 'Please choose a video.');
			return;
		}
		const small = ok.filter((file) => file.size <= MAX[kind] * 1024 * 1024);
		const problems: string[] = [];
		if (ok.length < files.length) problems.push(kind === 'photo' ? 'Only photos can be added here.' : 'Only a video can be added here.');
		if (small.length < ok.length) problems.push(`${ok.length - small.length === 1 ? 'One file is' : `${ok.length - small.length} files are`} too large (the limit is ${MAX[kind]} MB each).`);
		let take = small;
		if (kind === 'video') {
			// one video per memory: a new one replaces the old
			take = small.slice(0, 1);
			stopUploads();
			for (const m of media) if (m.url.startsWith('blob:')) URL.revokeObjectURL(m.url);
			setF((s) => ({ ...s, media: [] }));
		} else {
			const room = MAX_PHOTOS - media.length;
			if (small.length > room) problems.push(room > 0 ? `Only ${room} more ${room === 1 ? 'photo fits' : 'photos fit'}: a memory holds up to ${MAX_PHOTOS}.` : `A memory holds up to ${MAX_PHOTOS} photos.`);
			take = small.slice(0, Math.max(0, room));
		}
		if (problems.length) setError(problems.join(' '));
		const items = take.map((file): Item => ({ key: newKey(), id: null, url: URL.createObjectURL(file), kind: mediaKind, caption: '', progress: 0 }));
		setF((s) => ({ ...s, media: kind === 'video' ? items : [...s.media, ...items] }));
		take.forEach((file, i) => queue.current.push({ key: items[i].key, file, kind: mediaKind }));
		pump();
	}

	function removeItem(key: string) {
		running.current.get(key)?.abort();
		running.current.delete(key);
		queue.current = queue.current.filter((q) => q.key !== key);
		drop(key);
		pump();
	}

	function onDrop(e: React.DragEvent) {
		e.preventDefault();
		setDragging(false);
		pickFiles(e.dataTransfer?.files);
	}
	const dragProps = {
		onDragOver: (e: React.DragEvent) => {
			e.preventDefault();
			setDragging(true);
		},
		onDragLeave: () => setDragging(false),
		onDrop
	};

	function addPerson(p: PersonSummary) {
		setF((s) => (s.people.some((x) => x.id === p.id) ? s : { ...s, people: [...s.people, p] }));
	}
	const removePerson = (id: number) => setF((s) => ({ ...s, people: s.people.filter((p) => p.id !== id) }));
	function addPet(p: PetSummary) {
		setF((s) => (s.pets.some((x) => x.id === p.id) ? s : { ...s, pets: [...s.pets, p] }));
	}
	const removePet = (id: number) => setF((s) => ({ ...s, pets: s.pets.filter((p) => p.id !== id) }));

	function cancel() {
		reset({ kind: null });
		oncancel?.();
	}

	return (
		<div className={c('composer', { open: !!kind })}>
			{!kind ? (
				<>
					<div className={c('prompt')}>
						<Avatar p={me ?? { given: '?', surname: '' }} cls="me" />
						<button type="button" className={c('ask')} onClick={() => set({ kind: 'story' })}>
							{`Share a memory of ${first}…`}
						</button>
					</div>
					<div className={c('types')}>
						{KINDS.map((t) => (
							<button key={t.k} type="button" onClick={() => set({ kind: t.k })}>
								<span aria-hidden="true">{t.icon}</span>{` ${t.label}`}
							</button>
						))}
					</div>
				</>
			) : (
				<fetcher.Form
					method="post"
					action="/memories"
					onSubmit={() => {
						setError('');
					}}
				>
					<input type="hidden" name="intent" value={editing ? 'edit' : 'share'} />
					{editing ? (
						<input type="hidden" name="id" value={memory!.id} />
					) : (
						<input type="hidden" name={isPet(about) ? 'about_pet' : 'about'} value={about.id} />
					)}
					<input type="hidden" name="kind" value={kind} />
					<input type="hidden" name="body" value={doc ? JSON.stringify(doc) : ''} />
					{media.map((m) => (
						<Fragment key={m.key}>
							<input type="hidden" name="media_id" value={m.id ?? ''} />
							<input type="hidden" name="media_caption" value={media.length > 1 ? m.caption : ''} />
						</Fragment>
					))}
					<input type="hidden" name="happened_mode" value={whenMode} />
					{people.map((p) => (
						<input key={p.id} type="hidden" name="people" value={p.id} />
					))}
					{pets.map((p) => (
						<input key={`pet-${p.id}`} type="hidden" name="pets" value={p.id} />
					))}

					{!editing && (
						<div className={c('seg kinds')} role="tablist" aria-label="Kind of memory">
							{KINDS.map((t) => (
								<button
									key={t.k}
									type="button"
									role="tab"
									aria-selected={kind === t.k}
									className={c({ on: kind === t.k })}
									onClick={() => {
										if (kind === t.k) return;
										stopUploads();
										set({ kind: t.k, media: [] });
									}}
								>
									<span aria-hidden="true">{t.icon}</span>{` ${t.label}`}
								</button>
							))}
						</div>
					)}

					{kind === 'story' ? (
						<>
							<input
								className={c('title')}
								type="text"
								name="title"
								value={title}
								onChange={(e) => set({ title: e.target.value })}
								maxLength={200}
								placeholder="Add a title (optional)"
								aria-label="Title"
							/>
							<RichEditor
								key={editorKey}
								value={doc}
								onchange={(d) => set({ doc: d })}
								placeholder={`What do you remember about ${first}? Write as much or as little as you like.`}
							/>
						</>
					) : (
						<>
							{kind === 'video' && media[0] ? (
								<div className={c('preview')}>
									<video src={media[0].url} controls playsInline preload="metadata"></video>
									<Progress p={media[0].progress} />
									{!editing && (
										<button type="button" className={c('replace')} onClick={() => removeItem(media[0].key)}>
											Remove
										</button>
									)}
								</div>
							) : kind === 'photo' && media.length === 1 ? (
								<div className={c('preview')}>
									<img src={media[0].url} alt="Preview" />
									<Progress p={media[0].progress} />
									{!editing && (
										<button type="button" className={c('replace')} onClick={() => removeItem(media[0].key)}>
											Remove
										</button>
									)}
								</div>
							) : kind === 'photo' && media.length > 1 ? (
								<>
									<div className={c('gridhead')}>
										<strong>{`${media.length} photos`}</strong>
										<span className={c('muted small')}>
											{uploading ? `Uploading ${uploading} of ${media.length}…` : editing ? 'Give each one a caption if you like.' : `The first one is the cover · up to ${MAX_PHOTOS}`}
										</span>
									</div>
									<ol className={c('grid')}>
										{media.map((m, i) => (
											<li key={m.key} className={c('ptile')}>
												<div className={c('thumb')}>
													<img src={m.url} alt={`Photo ${i + 1}`} />
													<Progress p={m.progress} small />
													{!editing && (
														<button type="button" className={c('tilex')} aria-label={`Remove photo ${i + 1}`} onClick={() => removeItem(m.key)}>
															<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
																<path d="M3 3l6 6M9 3l-6 6" />
															</svg>
														</button>
													)}
												</div>
												<input
													className={c('tilecap')}
													type="text"
													value={m.caption}
													onChange={(e) => patch(m.key, { caption: e.target.value })}
													maxLength={1000}
													placeholder="Caption (optional)"
													aria-label={`Caption for photo ${i + 1}`}
												/>
											</li>
										))}
										{!editing && media.length < MAX_PHOTOS && (
											<li className={c('ptile')}>
												<label className={c('addtile', { dragging })} {...dragProps}>
													<input type="file" accept="image/*" multiple onChange={(e) => (pickFiles(e.currentTarget.files), (e.currentTarget.value = ''))} />
													<span aria-hidden="true">+</span>
													Add more
												</label>
											</li>
										)}
									</ol>
								</>
							) : (
								<label className={c('drop', { dragging })} {...dragProps}>
									<input
										type="file"
										accept={kind === 'photo' ? 'image/*' : 'video/*'}
										multiple={kind === 'photo'}
										onChange={(e) => (pickFiles(e.currentTarget.files), (e.currentTarget.value = ''))}
									/>
									<span className={c('dropicon')} aria-hidden="true">
										<svg viewBox="0 0 24 24" width="26" height="26">
											<path d="M12 16V4M7 9l5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
										</svg>
									</span>
									<strong>{kind === 'photo' ? 'Choose photos' : 'Choose a video'}</strong>
									<span className={c('sub')}>
										{kind === 'photo' ? `or drag them here · up to ${MAX_PHOTOS} photos, ${MAX.photo} MB each` : `or drag it here · up to ${MAX.video} MB`}
									</span>
								</label>
							)}
							{kind === 'photo' && media.length === 1 && !editing && (
								<label className={c('more', { dragging })} {...dragProps}>
									<input type="file" accept="image/*" multiple onChange={(e) => (pickFiles(e.currentTarget.files), (e.currentTarget.value = ''))} />
									+ Add more photos <span className={c('muted')}>{`(up to ${MAX_PHOTOS})`}</span>
								</label>
							)}
							<textarea
								className={c('caption')}
								name="caption"
								value={caption}
								onChange={(e) => set({ caption: e.target.value })}
								rows={2}
								maxLength={5000}
								placeholder={media.length > 1 ? 'Say something about these photos: who was there, what was happening?' : 'Add a caption: who was there, what was happening?'}
								aria-label="Caption"
							></textarea>
						</>
					)}

					<div className={c('details')}>
						<div className={c('drow')}>
							<span className={c('dlab')} id={`when-l-${about.id}`}>
								<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
									<rect x="2.5" y="3.5" width="11" height="10" rx="2" />
									<path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
								</svg>
								When did this happen? <span className={c('opt')}>optional</span>
							</span>
							<div className={c('seg small')} role="radiogroup" aria-labelledby={`when-l-${about.id}`}>
								{WHEN_TABS.map((w) => (
									<button
										key={w.m}
										type="button"
										role="radio"
										aria-checked={whenMode === w.m}
										className={c({ on: whenMode === w.m })}
										title={w.hint}
										onClick={() => {
											set({ whenMode: w.m });
											setDateKey((k) => k + 1);
										}}
									>
										{w.label}
									</button>
								))}
							</div>
							<div className={c('whenfields')}>
								{whenMode === 'date' ? (
									<DateField key={dateKey} name="happened" value={whenDate} hint="Fill in as much as you know, even just a year." />
								) : whenMode === 'exact' ? (
									<>
										<div className={c('exact')}>
											{/* "today" can differ between the server and the browser around midnight */}
											<input type="date" value={whenIso} onChange={(e) => set({ whenIso: e.target.value })} max={todayIso} aria-label="Date" suppressHydrationWarning />
											<input type="time" value={whenTime} onChange={(e) => set({ whenTime: e.target.value })} aria-label="Time (optional)" />
											{whenTime && (
												<button type="button" className={c('ghost tiny')} onClick={() => set({ whenTime: '' })}>
													No time
												</button>
											)}
										</div>
										<input type="hidden" name="happened" value={exactText} />
										<input type="hidden" name="happened_time" value={exactText ? whenTime : ''} />
										<div className={c('note')}>{exactPreview || 'Pick the day; the time is optional.'}</div>
									</>
								) : (
									<input
										className={c('words')}
										type="text"
										name="happened"
										value={whenWords}
										onChange={(e) => set({ whenWords: e.target.value })}
										maxLength={100}
										placeholder="e.g. Summer at the lake, early 80s"
										aria-label="When, in your words"
									/>
								)}
							</div>
						</div>

						<div className={c('drow')}>
							<span className={c('dlab')}>
								<PinIcon />
								Where was it? <span className={c('opt')}>optional</span>
							</span>
							<PlaceField value={place} onchange={(p) => set({ place: p })} />
						</div>

						<div className={c('drow')}>
							<span className={c('dlab')}>
								<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
									<circle cx="6" cy="5.5" r="2.5" />
									<path d="M1.5 13.5c.4-2.4 2.2-4 4.5-4s4.1 1.6 4.5 4M10.5 3.2a2.5 2.5 0 0 1 0 4.6M12 9.8c1.3.5 2.2 1.8 2.5 3.7" />
								</svg>
								Who is it about?
							</span>
							<div className={c('people')}>
								{people.map((p) => (
									<span key={p.id} className={c('person')}>
										<Avatar p={p} cls="sm" />
										<span className={c('pname')}>{fullName(p)}</span>
										{tagCount > 1 && (
											<button type="button" className={c('unx')} aria-label={`Remove ${fullName(p)}`} onClick={() => removePerson(p.id)}>
												<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
													<path d="M3 3l6 6M9 3l-6 6" />
												</svg>
											</button>
										)}
									</span>
								))}
								{pets.map((p) => (
									<span key={`pet-${p.id}`} className={c('person')}>
										<PetAvatar p={p} />
										<span className={c('pname')}>{petLabel(p)}</span>
										<span className={c('paw')} title="Pet" aria-label="(pet)">
											🐾
										</span>
										{tagCount > 1 && (
											<button type="button" className={c('unx')} aria-label={`Remove ${p.name}`} onClick={() => removePet(p.id)}>
												<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
													<path d="M3 3l6 6M9 3l-6 6" />
												</svg>
											</button>
										)}
									</span>
								))}
								<div className={c('addtag')}>
									<PersonPicker name="_tag" label="" placeholder="+ Tag someone or a pet" onpick={addPerson} onpickPet={addPet} />
								</div>
							</div>
						</div>
					</div>

					{error && (
						<div className={c('error')} role="alert">
							{error}
						</div>
					)}
					<div className={c('foot')}>
						<span className={c('who')}>
							<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
								<rect x="3" y="7" width="10" height="7" rx="1.5" />
								<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
							</svg>
							Shared with everyone in the family, with your name on it.
						</span>
						<span className={c('btns')}>
							<button type="button" className={c('ghost')} onClick={cancel}>
								Cancel
							</button>
							<button className={c('primary go')} disabled={!ready}>
								{busy ? 'Saving…' : uploading ? 'Uploading…' : editing ? 'Save changes' : 'Share'}
							</button>
						</span>
					</div>
				</fetcher.Form>
			)}
		</div>
	);
}

function Progress({ p, small = false }: { p: number | null; small?: boolean }) {
	if (p == null) return null;
	const pct = Math.round(p * 100);
	return (
		<div className={c('progress', { small })} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading">
			<span style={{ width: `${pct}%` }}></span>
			<em>{small ? `${pct}%` : `Uploading… ${pct}%`}</em>
		</div>
	);
}
