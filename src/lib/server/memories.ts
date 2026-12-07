import { buildKin, phrase, relate } from '#lib/kinship.ts';
import { tidyGiven, type PersonSummary } from '#lib/people-format.ts';
import { cleanDoc, renderDoc, type RichNode } from '#lib/richtext.ts';
import { asWhenMode, cleanWhen, type When, type WhenMode } from '#lib/memory-when.ts';
import type { SessionUser } from './auth';
import { getDb } from './db';
import { deleteMediaFile, getMedia, mediaUrl } from './media';
import { UserError, familyLinks, getSummaries } from './people';

export type MemoryKind = 'story' | 'photo' | 'video';
export const MEMORY_KINDS: MemoryKind[] = ['story', 'photo', 'video'];

export interface MemoryView {
	id: number;
	kind: MemoryKind;
	title: string;
	/** Story body as JSON (for editing) and as safe HTML (for reading). */
	doc: RichNode | null;
	html: string;
	caption: string;
	/** When it happened, as given (see memory-when.ts); never the time it was shared. */
	happened: string;
	happenedMode: WhenMode;
	happenedTime: string;
	createdAt: string;
	updatedAt: string;
	media: { url: string; kind: 'image' | 'video'; width: number | null; height: number | null } | null;
	author: { id: number | null; name: string; personId: number | null; photo: string | null };
	people: PersonSummary[];
	/** The viewer may edit or delete this memory. */
	mine: boolean;
	canDelete: boolean;
}

export interface MemoryInput {
	kind: MemoryKind;
	title: string;
	doc: RichNode | null;
	caption: string;
	happened: string;
	happenedMode: WhenMode;
	happenedTime: string;
	mediaId: number | null;
	people: number[];
}

const text = (v: FormDataEntryValue | null, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

export function readMemoryInput(fd: FormData): MemoryInput {
	const kind = String(fd.get('kind')) as MemoryKind;
	const people = [...new Set(fd.getAll('people').map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 30);
	const mediaId = Number(fd.get('media_id'));
	return {
		kind: MEMORY_KINDS.includes(kind) ? kind : 'story',
		title: text(fd.get('title'), 200),
		doc: cleanDoc(fd.get('body')),
		caption: text(fd.get('caption'), 5000),
		happened: text(fd.get('happened'), 100),
		happenedMode: asWhenMode(fd.get('happened_mode')),
		happenedTime: text(fd.get('happened_time'), 5),
		mediaId: Number.isInteger(mediaId) && mediaId > 0 ? mediaId : null,
		people
	};
}

function checkWhen(input: MemoryInput): When {
	const w = cleanWhen(input.happenedMode, input.happened, input.happenedTime);
	if (typeof w === 'string') throw new UserError(`When it happened: ${w[0].toLowerCase()}${w.slice(1)}.`);
	return w;
}

function checkPeople(ids: number[]) {
	if (!ids.length) throw new UserError('Choose who this memory is about.');
	const found = getSummaries(ids);
	if (found.size !== ids.length) throw new UserError('Some of the people tagged are no longer in the tree.');
}

export function createMemory(input: MemoryInput, user: SessionUser): number {
	if (!user.access.canPost) throw new UserError('You can’t share memories with this account.');
	checkPeople(input.people);
	const when = checkWhen(input);
	let mediaId: number | null = null;
	if (input.kind === 'story') {
		if (!input.doc) throw new UserError('Write something first.');
	} else {
		const m = input.mediaId ? getMedia(input.mediaId) : undefined;
		const want = input.kind === 'photo' ? 'image' : 'video';
		if (!m || m.user_id !== user.id) throw new UserError(`Add a ${input.kind} first.`);
		if (m.kind !== want) throw new UserError(`That upload isn’t a ${input.kind}.`);
		if (getDb().prepare('SELECT 1 FROM memories WHERE media_id = ?').get(m.id)) throw new UserError('That upload is already shared.');
		mediaId = m.id;
	}
	const db = getDb();
	return db.transaction(() => {
		const r = db
			.prepare(
				`INSERT INTO memories (kind, title, body, caption, happened, happened_mode, happened_time, media_id, author_id, author_name)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				input.kind,
				input.title,
				input.kind === 'story' ? JSON.stringify(input.doc) : null,
				input.caption,
				when.happened,
				when.mode,
				when.time,
				mediaId,
				user.id,
				`${user.given} ${user.surname}`.trim()
			);
		const id = Number(r.lastInsertRowid);
		const tag = db.prepare('INSERT OR IGNORE INTO memory_people (memory_id, person_id) VALUES (?, ?)');
		for (const p of input.people) tag.run(id, p);
		return id;
	})();
}

function owned(id: number, user: SessionUser, forDelete: boolean) {
	const row = getDb().prepare('SELECT id, author_id, media_id, kind FROM memories WHERE id = ?').get(id) as
		| { id: number; author_id: number | null; media_id: number | null; kind: MemoryKind }
		| undefined;
	if (!row) throw new UserError('That memory no longer exists.');
	const mine = row.author_id === user.id && user.access.canPost;
	if (!mine && !(forDelete && user.access.canAdmin)) throw new UserError('Only the person who shared a memory can change it.');
	return row;
}

export function updateMemory(id: number, input: MemoryInput, user: SessionUser) {
	const row = owned(id, user, false);
	checkPeople(input.people);
	const when = checkWhen(input);
	if (row.kind === 'story' && !input.doc) throw new UserError('A story can’t be empty.');
	const db = getDb();
	db.transaction(() => {
		db.prepare(
			`UPDATE memories SET title = ?, body = ?, caption = ?, happened = ?, happened_mode = ?, happened_time = ?, updated_at = datetime('now') WHERE id = ?`
		).run(
			input.title,
			row.kind === 'story' ? JSON.stringify(input.doc) : null,
			input.caption,
			when.happened,
			when.mode,
			when.time,
			id
		);
		db.prepare('DELETE FROM memory_people WHERE memory_id = ?').run(id);
		const tag = db.prepare('INSERT OR IGNORE INTO memory_people (memory_id, person_id) VALUES (?, ?)');
		for (const p of input.people) tag.run(id, p);
	})();
}

export function deleteMemory(id: number, user: SessionUser) {
	const row = owned(id, user, true);
	getDb().prepare('DELETE FROM memories WHERE id = ?').run(id);
	if (row.media_id) deleteMediaFile(row.media_id);
}

/** Memories left with nobody to be about (everyone tagged was deleted from the tree). */
export function purgeUntaggedMemories() {
	const db = getDb();
	const rows = db.prepare('SELECT id, media_id FROM memories m WHERE NOT EXISTS (SELECT 1 FROM memory_people WHERE memory_id = m.id)').all() as {
		id: number;
		media_id: number | null;
	}[];
	for (const r of rows) {
		db.prepare('DELETE FROM memories WHERE id = ?').run(r.id);
		if (r.media_id) deleteMediaFile(r.media_id);
	}
}

interface Row {
	id: number;
	kind: MemoryKind;
	title: string;
	body: string | null;
	caption: string;
	happened: string;
	happened_mode: WhenMode;
	happened_time: string;
	created_at: string;
	updated_at: string;
	author_id: number | null;
	author_name: string;
	author_given: string | null;
	author_surname: string | null;
	author_person: number | null;
	author_photo: string | null;
	file: string | null;
	media_kind: 'image' | 'video' | null;
	width: number | null;
	height: number | null;
}

/** Newest first. `personId` limits to memories that person is tagged in. */
export function listMemories(viewer: SessionUser, opts: { personId?: number; limit?: number; before?: number; kind?: 'story' | 'photo' | 'video' } = {}): MemoryView[] {
	const db = getDb();
	const where: string[] = [];
	const args: (number | string)[] = [];
	if (opts.personId) {
		where.push('m.id IN (SELECT memory_id FROM memory_people WHERE person_id = ?)');
		args.push(opts.personId);
	}
	if (opts.before) {
		where.push('m.id < ?');
		args.push(opts.before);
	}
	if (opts.kind) {
		where.push('m.kind = ?');
		args.push(opts.kind);
	}
	const rows = db
		.prepare(
			`SELECT m.id, m.kind, m.title, m.body, m.caption, m.happened, m.happened_mode, m.happened_time, m.created_at, m.updated_at,
			        m.author_id, m.author_name, u.given AS author_given, u.surname AS author_surname, u.person_id AS author_person,
			        (SELECT '/media/' || pm.file FROM persons pp JOIN media pm ON pm.id = pp.photo_id WHERE pp.id = u.person_id) AS author_photo,
			        md.file, md.kind AS media_kind, md.width, md.height
			   FROM memories m
			   LEFT JOIN users u ON u.id = m.author_id
			   LEFT JOIN media md ON md.id = m.media_id
			  ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
			  ORDER BY m.id DESC LIMIT ?`
		)
		.all(...args, Math.min(opts.limit ?? 50, 200)) as Row[];
	if (!rows.length) return [];

	const tags = db
		.prepare(`SELECT memory_id AS m, person_id AS p FROM memory_people WHERE memory_id IN (${rows.map(() => '?').join(',')})`)
		.all(...rows.map((r) => r.id)) as { m: number; p: number }[];
	const people = getSummaries([...new Set(tags.map((t) => t.p))]);

	return rows.map((r) => {
		const doc = r.body ? cleanDoc(r.body) : null;
		const mine = r.author_id === viewer.id && viewer.access.canPost;
		return {
			id: r.id,
			kind: r.kind,
			title: r.title,
			doc,
			html: renderDoc(doc),
			caption: r.caption,
			happened: r.happened,
			happenedMode: r.happened_mode,
			happenedTime: r.happened_time,
			createdAt: r.created_at,
			updatedAt: r.updated_at,
			media: r.file && r.media_kind ? { url: mediaUrl(r.file), kind: r.media_kind, width: r.width, height: r.height } : null,
			author: {
				id: r.author_id,
				name: r.author_given != null ? `${r.author_given} ${r.author_surname ?? ''}`.trim() : r.author_name || 'A former member',
				personId: r.author_person,
				photo: r.author_photo
			},
			people: tags
				.filter((t) => t.m === r.id)
				.map((t) => people.get(t.p))
				.filter((p): p is PersonSummary => !!p),
			mine,
			canDelete: mine || viewer.access.canAdmin
		};
	});
}

/** How many memories each person is tagged in (for the badges on the map). */
export function memoryCounts(): Record<number, number> {
	const rows = getDb().prepare('SELECT person_id AS p, COUNT(*) AS n FROM memory_people GROUP BY person_id').all() as { p: number; n: number }[];
	return Object.fromEntries(rows.map((r) => [r.p, r.n]));
}

/**
 * Adds "Timothy’s son" to each memory: how its author is related to the person it is about
 * (the page's person, or the first person tagged).
 */
export function withAuthorRelations<T extends MemoryView>(list: T[], subject?: PersonSummary): (T & { authorRelation: string })[] {
	const authors = list.some((m) => m.author.personId != null);
	if (!authors) return list.map((m) => ({ ...m, authorRelation: '' }));
	const kin = buildKin(familyLinks());
	const ids = new Set<number>();
	for (const m of list) for (const p of m.people) ids.add(p.id);
	for (const m of list) if (m.author.personId) ids.add(m.author.personId);
	const sexes = getSummaries([...ids]);
	const sexOf = (id: number) => sexes.get(id)?.sex ?? 'U';
	return list.map((m) => {
		const about = subject ?? m.people[0];
		const author = m.author.personId;
		if (!about || author == null) return { ...m, authorRelation: '' };
		if (author === about.id) return { ...m, authorRelation: 'about themselves' };
		const r = relate(kin, about.id, author, sexOf);
		const first = tidyGiven(about.given).split(' ')[0] || 'their';
		return { ...m, authorRelation: r && r.kind !== 'distant' && r.kind !== 'self' ? phrase(r, `${first}’s`, false) : '' };
	});
}
