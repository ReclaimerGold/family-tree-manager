import { useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { scoped } from './css.ts';
import DateField from './DateField.tsx';
import PersonPicker from './PersonPicker.tsx';
import RichEditor from './RichEditor.tsx';
import { parseDate } from './dates.ts';
import { isoOf, whenText, type WhenMode } from './memory-when.ts';
import { fullName, initials, type PersonSummary } from './people-format.ts';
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
	media: { url: string; kind: 'image' | 'video' } | null;
	people: PersonSummary[];
}

const MAX = { photo: 30, video: 500 }; // MB, matches the server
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

type Media = { id: number | null; url: string; kind: 'image' | 'video' };

/** Everything the form holds, as it starts for this memory (or a new one). */
function startFrom(memory: EditableMemory | null, about: PersonSummary, startOpen: MemoryKind | null) {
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
		people: memory?.people.length ? [...memory.people] : [about],
		media: (memory?.media ? { id: null, ...memory.media } : null) as Media | null
	};
}

function Avatar({ p, cls }: { p: { given: string; surname: string; sex?: string; photo?: string | null }; cls: string }) {
	return (
		<span className={c('face', cls, `sex-${p.sex ?? 'U'}`)} aria-hidden="true">
			{p.photo ? <img src={p.photo} alt="" /> : initials(p)}
		</span>
	);
}

/** Share a memory of someone (or edit one): a story, a photo or a video. Posts to the /memories action. */
export default function MemoryComposer({
	about,
	me = null,
	memory = null,
	startOpen = null,
	oncancel,
	ondone
}: {
	/** The person the memory is (first) about. */
	about: PersonSummary;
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
	const { kind, title, doc, caption, whenMode, whenDate, whenWords, whenIso, whenTime, people, media } = f;
	const [dateKey, setDateKey] = useState(0);
	const [editorKey, setEditorKey] = useState(0);
	const [progress, setProgress] = useState<number | null>(null);
	const [error, setError] = useState('');
	const [dragging, setDragging] = useState(false);
	const xhr = useRef<XMLHttpRequest | null>(null);
	const fetcher = useFetcher<{ memoryError?: string; memorySaved?: boolean }>();
	const busy = fetcher.state !== 'idle';
	const editing = !!memory;

	function reset(next: Partial<typeof f> = {}) {
		xhr.current?.abort();
		setF({ ...startFrom(memory, about, startOpen), ...next });
		setDateKey((k) => k + 1);
		setEditorKey((k) => k + 1);
		setProgress(null);
		setError('');
	}
	// start over whenever the memory or person changes
	const ids = `${memory?.id ?? ''}:${about.id}`;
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

	const first = about.given.replace(/,/g, ' ').trim().split(/\s+/)[0] || fullName(about);
	const ready = !busy && progress == null && people.length > 0 && (kind === 'story' ? !!doc : kind === 'photo' || kind === 'video' ? !!media : false);
	const pad = (n: number) => String(n).padStart(2, '0');
	const now = new Date();
	const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	const exactText = whenIso ? parseDate(whenIso).text : '';
	const exactPreview = exactText ? whenText({ mode: 'exact', happened: exactText, time: whenTime }) : '';

	function pickFile(file: File | undefined) {
		if (!file || !kind || kind === 'story') return;
		setError('');
		const want = kind === 'photo' ? 'image/' : 'video/';
		if (file.type && !file.type.startsWith(want) && !/\.(heic|heif|mov|mp4|m4v|webm)$/i.test(file.name)) {
			setError(kind === 'photo' ? 'Please choose a photo.' : 'Please choose a video.');
			return;
		}
		if (file.size > MAX[kind] * 1024 * 1024) {
			setError(`That file is too large (the limit is ${MAX[kind]} MB).`);
			return;
		}
		const local = URL.createObjectURL(file);
		const mediaKind = kind === 'photo' ? 'image' : 'video';
		set({ media: { id: null, url: local, kind: mediaKind } });
		setProgress(0);
		const req = new XMLHttpRequest();
		xhr.current = req;
		req.open('POST', `/api/media?kind=${mediaKind}`);
		req.upload.onprogress = (e) => e.lengthComputable && setProgress(e.loaded / e.total);
		req.onload = () => {
			let res: { id?: number; url?: string; error?: string; message?: string } = {};
			try {
				res = JSON.parse(req.responseText);
			} catch {
				/* not JSON */
			}
			setProgress(null);
			if (req.status === 200 && res.id) set({ media: { id: res.id, url: local, kind: mediaKind } });
			else {
				set({ media: null });
				setError(res.error ?? res.message ?? (req.status === 413 ? 'That file is too large.' : 'The upload failed. Please try again.'));
			}
		};
		req.onerror = () => {
			setProgress(null);
			set({ media: null });
			setError('The upload failed. Check your connection and try again.');
		};
		req.send(file);
	}

	function onDrop(e: React.DragEvent) {
		e.preventDefault();
		setDragging(false);
		pickFile(e.dataTransfer?.files[0]);
	}

	function addPerson(p: PersonSummary) {
		setF((s) => (s.people.some((x) => x.id === p.id) ? s : { ...s, people: [...s.people, p] }));
	}
	const removePerson = (id: number) => setF((s) => ({ ...s, people: s.people.filter((p) => p.id !== id) }));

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
					{editing ? <input type="hidden" name="id" value={memory!.id} /> : <input type="hidden" name="about" value={about.id} />}
					<input type="hidden" name="kind" value={kind} />
					<input type="hidden" name="body" value={doc ? JSON.stringify(doc) : ''} />
					<input type="hidden" name="media_id" value={media?.id ?? ''} />
					<input type="hidden" name="happened_mode" value={whenMode} />
					{people.map((p) => (
						<input key={p.id} type="hidden" name="people" value={p.id} />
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
									onClick={() => set(kind !== t.k ? { kind: t.k, media: null } : { kind: t.k })}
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
							{media ? (
								<div className={c('preview')}>
									{media.kind === 'image' ? <img src={media.url} alt="Preview" /> : <video src={media.url} controls playsInline preload="metadata"></video>}
									{progress != null && (
										<div className={c('progress')} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
											<span style={{ width: `${progress * 100}%` }}></span>
											<em>{`Uploading… ${Math.round(progress * 100)}%`}</em>
										</div>
									)}
									{!editing && (
										<button
											type="button"
											className={c('replace')}
											onClick={() => {
												xhr.current?.abort();
												setProgress(null);
												set({ media: null });
											}}
										>
											Remove
										</button>
									)}
								</div>
							) : (
								<label
									className={c('drop', { dragging })}
									onDragOver={(e) => {
										e.preventDefault();
										setDragging(true);
									}}
									onDragLeave={() => setDragging(false)}
									onDrop={onDrop}
								>
									<input type="file" accept={kind === 'photo' ? 'image/*' : 'video/*'} onChange={(e) => pickFile(e.currentTarget.files?.[0])} />
									<span className={c('dropicon')} aria-hidden="true">
										<svg viewBox="0 0 24 24" width="26" height="26">
											<path d="M12 16V4M7 9l5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
										</svg>
									</span>
									<strong>{`Choose a ${kind}`}</strong>
									<span className={c('sub')}>{`or drag it here · up to ${MAX[kind]} MB`}</span>
								</label>
							)}
							<textarea
								className={c('caption')}
								name="caption"
								value={caption}
								onChange={(e) => set({ caption: e.target.value })}
								rows={2}
								maxLength={5000}
								placeholder="Add a caption: who, where, what was happening?"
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
										{people.length > 1 && (
											<button type="button" className={c('unx')} aria-label={`Remove ${fullName(p)}`} onClick={() => removePerson(p.id)}>
												<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
													<path d="M3 3l6 6M9 3l-6 6" />
												</svg>
											</button>
										)}
									</span>
								))}
								<div className={c('addtag')}>
									<PersonPicker name="_tag" label="" placeholder="+ Tag someone" onpick={addPerson} />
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
								{busy ? 'Saving…' : editing ? 'Save changes' : 'Share'}
							</button>
						</span>
					</div>
				</fetcher.Form>
			)}
		</div>
	);
}
