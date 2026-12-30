import { buildKin, phrase, relate } from '#lib/kinship.ts';
import { tidyGiven, type PersonSummary } from '#lib/people-format.ts';
import { cleanDoc, renderDoc, type RichNode } from '#lib/richtext.ts';
import { asWhenMode, cleanWhen, type When, type WhenMode } from '#lib/memory-when.ts';
import { MAX_PHOTOS, type PetSummary } from '#lib/pets.ts';
import { cleanPlace, type Place } from '#lib/places.ts';
import type { SessionUser } from './auth';
import { getDb } from './db';
import { deleteMediaFile, getMedia, mediaUrl } from './media';
import { UserError, familyLinks, getSummaries } from './people';
import { getPetSummaries } from './pets';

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
	/** Where it happened (empty name when nobody said). */
	place: Place;
	createdAt: string;
	updatedAt: string;
	/** The photos (up to 20, in order, the first is the cover) or the one video. Empty for a story. */
	media: MemoryMedia[];
	author: { id: number | null; name: string; personId: number | null; photo: string | null };
	people: PersonSummary[];
	pets: PetSummary[];
	/** The viewer may edit or delete this memory. */
	mine: boolean;
	canDelete: boolean;
}

export interface MemoryMedia {
	id: number;
	url: string;
	kind: 'image' | 'video';
	width: number | null;
	height: number | null;
	/** This photo's own caption (the memory's caption is about all of them). */
	caption: string;
}

export interface MemoryInput {
	kind: MemoryKind;
	title: string;
	doc: RichNode | null;
	caption: string;
	happened: string;
	happenedMode: WhenMode;
	happenedTime: string;
	place: Place;
	/** Uploads in order, each with its own caption. On an edit only the captions are used. */
	media: { id: number; caption: string }[];
	people: number[];
	pets: number[];
}

const text = (v: FormDataEntryValue | null, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

export function readMemoryInput(fd: FormData): MemoryInput {
	const kind = String(fd.get('kind')) as MemoryKind;
	const ids = (field: string, max: number) => [...new Set(fd.getAll(field).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
	// media_id and media_caption come in pairs, in the order the photos are shown
	const captions = fd.getAll('media_caption');
	const media: MemoryInput['media'] = [];
	fd.getAll('media_id').forEach((v, i) => {
		const id = Number(v);
		if (Number.isInteger(id) && id > 0 && !media.some((m) => m.id === id)) media.push({ id, caption: text(captions[i] ?? null, 1000) });
	});
	return {
		kind: MEMORY_KINDS.includes(kind) ? kind : 'story',
		title: text(fd.get('title'), 200),
		doc: cleanDoc(fd.get('body')),
		caption: text(fd.get('caption'), 5000),
		happened: text(fd.get('happened'), 100),
		happenedMode: asWhenMode(fd.get('happened_mode')),
		happenedTime: text(fd.get('happened_time'), 5),
		place: cleanPlace({
			name: fd.get('place_name'),
			address: fd.get('place_address'),
			placeId: fd.get('place_id'),
			lat: fd.get('place_lat'),
			lng: fd.get('place_lng')
		}),
		media: media.slice(0, MAX_PHOTOS + 1),
		people: ids('people', 30),
		pets: ids('pets', 30)
	};
}

function checkWhen(input: MemoryInput): When {
	const w = cleanWhen(input.happenedMode, input.happened, input.happenedTime);
	if (typeof w === 'string') throw new UserError(`When it happened: ${w[0].toLowerCase()}${w.slice(1)}.`);
	return w;
}

function checkTags(input: MemoryInput) {
	if (!input.people.length && !input.pets.length) throw new UserError('Choose who this memory is about.');
	if (getSummaries(input.people).size !== input.people.length) throw new UserError('Some of the people tagged are no longer in the tree.');
	if (getPetSummaries(input.pets).size !== input.pets.length) throw new UserError('Some of the pets tagged are no longer in the tree.');
}

function saveTags(id: number, input: MemoryInput) {
	const db = getDb();
	db.prepare('DELETE FROM memory_people WHERE memory_id = ?').run(id);
	db.prepare('DELETE FROM memory_pets WHERE memory_id = ?').run(id);
	const person = db.prepare('INSERT OR IGNORE INTO memory_people (memory_id, person_id) VALUES (?, ?)');
	for (const p of input.people) person.run(id, p);
	const pet = db.prepare('INSERT OR IGNORE INTO memory_pets (memory_id, pet_id) VALUES (?, ?)');
	for (const p of input.pets) pet.run(id, p);
}

/** Every upload must be this user's own, of the right kind, and not already in a memory. */
function checkMedia(input: MemoryInput, user: SessionUser): MemoryInput['media'] {
	const want = input.kind === 'photo' ? 'image' : 'video';
	if (!input.media.length) throw new UserError(`Add a ${input.kind} first.`);
	if (input.kind === 'video' && input.media.length > 1) throw new UserError('A memory can hold one video.');
	if (input.media.length > MAX_PHOTOS) throw new UserError(`A memory can hold up to ${MAX_PHOTOS} photos.`);
	const used = getDb().prepare('SELECT EXISTS (SELECT 1 FROM memory_media WHERE media_id = @id) OR EXISTS (SELECT 1 FROM memories WHERE media_id = @id)').pluck();
	for (const item of input.media) {
		const m = getMedia(item.id);
		if (!m || m.user_id !== user.id) throw new UserError(input.media.length > 1 ? 'One of the photos is missing. Please add it again.' : `Add a ${input.kind} first.`);
		if (m.kind !== want) throw new UserError(`That upload isn’t a ${input.kind}.`);
		if (used.get({ id: m.id })) throw new UserError('That upload is already shared.');
	}
	return input.media;
}

export function createMemory(input: MemoryInput, user: SessionUser): number {
	if (!user.access.canPost) throw new UserError('You can’t share memories with this account.');
	checkTags(input);
	const when = checkWhen(input);
	let media: MemoryInput['media'] = [];
	if (input.kind === 'story') {
		if (!input.doc) throw new UserError('Write something first.');
	} else media = checkMedia(input, user);
	const db = getDb();
	return db.transaction(() => {
		const r = db
			.prepare(
				`INSERT INTO memories (kind, title, body, caption, happened, happened_mode, happened_time,
				                       place_name, place_address, place_id, place_lat, place_lng, author_id, author_name)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				input.kind,
				input.title,
				input.kind === 'story' ? JSON.stringify(input.doc) : null,
				input.caption,
				when.happened,
				when.mode,
				when.time,
				input.place.name,
				input.place.address,
				input.place.placeId,
				input.place.lat,
				input.place.lng,
				user.id,
				`${user.given} ${user.surname}`.trim()
			);
		const id = Number(r.lastInsertRowid);
		saveTags(id, input);
		const add = db.prepare('INSERT INTO memory_media (memory_id, media_id, position, caption) VALUES (?, ?, ?, ?)');
		// one photo: its caption is the memory's caption
		media.forEach((m, i) => add.run(id, m.id, i, media.length > 1 ? m.caption : ''));
		return id;
	})();
}

function owned(id: number, user: SessionUser, forDelete: boolean) {
	const row = getDb().prepare('SELECT id, author_id, kind FROM memories WHERE id = ?').get(id) as
		| { id: number; author_id: number | null; kind: MemoryKind }
		| undefined;
	if (!row) throw new UserError('That memory no longer exists.');
	const mine = row.author_id === user.id && user.access.canPost;
	if (!mine && !(forDelete && user.access.canAdmin)) throw new UserError('Only the person who shared a memory can change it.');
	return row;
}

export function updateMemory(id: number, input: MemoryInput, user: SessionUser) {
	const row = owned(id, user, false);
	checkTags(input);
	const when = checkWhen(input);
	if (row.kind === 'story' && !input.doc) throw new UserError('A story can’t be empty.');
	const db = getDb();
	db.transaction(() => {
		db.prepare(
			`UPDATE memories SET title = ?, body = ?, caption = ?, happened = ?, happened_mode = ?, happened_time = ?,
			        place_name = ?, place_address = ?, place_id = ?, place_lat = ?, place_lng = ?, updated_at = datetime('now') WHERE id = ?`
		).run(
			input.title,
			row.kind === 'story' ? JSON.stringify(input.doc) : null,
			input.caption,
			when.happened,
			when.mode,
			when.time,
			input.place.name,
			input.place.address,
			input.place.placeId,
			input.place.lat,
			input.place.lng,
			id
		);
		saveTags(id, input);
		// the photos stay as they were shared; only their captions can change
		const caption = db.prepare('UPDATE memory_media SET caption = ? WHERE memory_id = ? AND media_id = ?');
		for (const m of input.media) caption.run(m.caption, id, m.id);
	})();
}

/** The uploads a memory holds (to delete their files along with it). */
function mediaIdsOf(id: number): number[] {
	return getDb()
		.prepare('SELECT media_id FROM memory_media WHERE memory_id = @id UNION SELECT media_id FROM memories WHERE id = @id AND media_id IS NOT NULL')
		.pluck()
		.all({ id }) as number[];
}

export function deleteMemory(id: number, user: SessionUser) {
	owned(id, user, true);
	const files = mediaIdsOf(id);
	getDb().prepare('DELETE FROM memories WHERE id = ?').run(id);
	for (const f of files) deleteMediaFile(f);
}

/** Memories left with nobody to be about (every person and pet tagged was deleted from the tree). */
export function purgeUntaggedMemories() {
	const db = getDb();
	const ids = db
		.prepare(
			`SELECT id FROM memories m WHERE NOT EXISTS (SELECT 1 FROM memory_people WHERE memory_id = m.id)
			   AND NOT EXISTS (SELECT 1 FROM memory_pets WHERE memory_id = m.id)`
		)
		.pluck()
		.all() as number[];
	for (const id of ids) {
		const files = mediaIdsOf(id);
		db.prepare('DELETE FROM memories WHERE id = ?').run(id);
		for (const f of files) deleteMediaFile(f);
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
	place_name: string;
	place_address: string;
	place_id: string;
	place_lat: number | null;
	place_lng: number | null;
	created_at: string;
	updated_at: string;
	author_id: number | null;
	author_name: string;
	author_given: string | null;
	author_surname: string | null;
	author_person: number | null;
	author_photo: string | null;
}

/**
 * Newest first. `personId` (or `petId`) limits to memories that person (or pet) is tagged in,
 * `placed` to memories that say where they happened (up to 1000 of those, for the places map).
 */
export function listMemories(
	viewer: SessionUser,
	opts: { personId?: number; petId?: number; limit?: number; before?: number; kind?: 'story' | 'photo' | 'video'; placed?: boolean } = {}
): MemoryView[] {
	const db = getDb();
	const where: string[] = [];
	const args: (number | string)[] = [];
	if (opts.personId) {
		where.push('m.id IN (SELECT memory_id FROM memory_people WHERE person_id = ?)');
		args.push(opts.personId);
	}
	if (opts.petId) {
		where.push('m.id IN (SELECT memory_id FROM memory_pets WHERE pet_id = ?)');
		args.push(opts.petId);
	}
	if (opts.before) {
		where.push('m.id < ?');
		args.push(opts.before);
	}
	if (opts.kind) {
		where.push('m.kind = ?');
		args.push(opts.kind);
	}
	if (opts.placed) where.push("m.place_name <> ''");
	const rows = db
		.prepare(
			`SELECT m.id, m.kind, m.title, m.body, m.caption, m.happened, m.happened_mode, m.happened_time, m.created_at, m.updated_at,
			        m.place_name, m.place_address, m.place_id, m.place_lat, m.place_lng,
			        m.author_id, m.author_name, u.given AS author_given, u.surname AS author_surname, u.person_id AS author_person,
			        (SELECT '/media/' || pm.file FROM persons pp JOIN media pm ON pm.id = pp.photo_id WHERE pp.id = u.person_id) AS author_photo
			   FROM memories m
			   LEFT JOIN users u ON u.id = m.author_id
			  ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
			  ORDER BY m.id DESC LIMIT ?`
		)
		.all(...args, Math.min(opts.limit ?? 50, opts.placed ? 1000 : 200)) as Row[];
	if (!rows.length) return [];

	const marks = rows.map(() => '?').join(',');
	const rowIds = rows.map((r) => r.id);
	const tags = db.prepare(`SELECT memory_id AS m, person_id AS p FROM memory_people WHERE memory_id IN (${marks})`).all(...rowIds) as { m: number; p: number }[];
	const people = getSummaries([...new Set(tags.map((t) => t.p))]);
	const petTags = db.prepare(`SELECT memory_id AS m, pet_id AS p FROM memory_pets WHERE memory_id IN (${marks})`).all(...rowIds) as { m: number; p: number }[];
	const pets = getPetSummaries([...new Set(petTags.map((t) => t.p))]);
	const files = db
		.prepare(
			`SELECT mm.memory_id AS m, md.id, md.file, md.kind, md.width, md.height, mm.caption
			   FROM memory_media mm JOIN media md ON md.id = mm.media_id
			  WHERE mm.memory_id IN (${marks}) ORDER BY mm.memory_id, mm.position`
		)
		.all(...rowIds) as { m: number; id: number; file: string; kind: 'image' | 'video'; width: number | null; height: number | null; caption: string }[];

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
			place: { name: r.place_name, address: r.place_address, placeId: r.place_id, lat: r.place_lat, lng: r.place_lng },
			createdAt: r.created_at,
			updatedAt: r.updated_at,
			media: files
				.filter((f) => f.m === r.id)
				.map((f) => ({ id: f.id, url: mediaUrl(f.file), kind: f.kind, width: f.width, height: f.height, caption: f.caption })),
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
			pets: petTags
				.filter((t) => t.m === r.id)
				.map((t) => pets.get(t.p))
				.filter((p): p is PetSummary => !!p),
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
