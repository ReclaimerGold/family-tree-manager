import { parseDate } from '#lib/dates.ts';
import { fullName, type PersonSummary } from '#lib/people-format.ts';
import { MAX_OWNERS, asSpecies, readYear, type PetOwner, type PetSummary, type Species } from '#lib/pets.ts';
import { getDb } from './db';
import { deleteMediaFile, mediaInUse } from './media';
import { UserError, checkedDate, getSummaries } from './people';

export interface Pet extends PetSummary {
	color: string;
	bio: string;
	birth_date: string | null;
	birth_iso: string | null;
	home_date: string | null;
	home_iso: string | null;
	death_date: string | null;
	death_iso: string | null;
	photo_id: number | null;
	created_at: string;
	updated_at: string;
}

/** An owner as the pages show them: the person, and the years they had the pet. */
export interface OwnerView extends PetOwner {
	person: PersonSummary;
}

/** A pet in a list: the summary, who it belonged to, and how many memories mention it. */
export interface PetTile extends PetSummary {
	owners: { id: number; name: string }[];
	memories: number;
}

const SUMMARY_COLS = `id, name, species, species_other, breed, sex, birth_year, home_year, death_year, deceased,
	(SELECT '/media/' || file FROM media WHERE media.id = pets.photo_id) AS photo`;

export function getPet(id: number): Pet | undefined {
	return getDb()
		.prepare(`SELECT *, (SELECT '/media/' || file FROM media WHERE media.id = pets.photo_id) AS photo FROM pets WHERE id = ?`)
		.get(id) as Pet | undefined;
}

export function getPetSummaries(ids: number[]): Map<number, PetSummary> {
	const map = new Map<number, PetSummary>();
	if (!ids.length) return map;
	const rows = getDb()
		.prepare(`SELECT ${SUMMARY_COLS} FROM pets WHERE id IN (${ids.map(() => '?').join(',')})`)
		.all(...ids) as PetSummary[];
	for (const r of rows) map.set(r.id, r);
	return map;
}

/** A pet's people, in the order they were given (usually the order they had it). */
export function ownersOf(petId: number): OwnerView[] {
	const rows = getDb()
		.prepare('SELECT person_id, from_year, to_year FROM pet_owners WHERE pet_id = ? ORDER BY position, rowid')
		.all(petId) as { person_id: number; from_year: number | null; to_year: number | null }[];
	const people = getSummaries(rows.map((r) => r.person_id));
	return rows
		.filter((r) => people.has(r.person_id))
		.map((r) => ({ personId: r.person_id, from: r.from_year, to: r.to_year, person: people.get(r.person_id)! }));
}

/** The pets someone has had, with their years together, oldest first. */
export function petsOf(personId: number): (PetSummary & { from: number | null; to: number | null })[] {
	return getDb()
		.prepare(
			`SELECT ${SUMMARY_COLS}, o.from_year AS "from", o.to_year AS "to"
			   FROM pet_owners o JOIN pets ON pets.id = o.pet_id
			  WHERE o.person_id = ?
			  ORDER BY COALESCE(o.from_year, pets.home_year, pets.birth_year, 9999), pets.name COLLATE NOCASE`
		)
		.all(personId) as (PetSummary & { from: number | null; to: number | null })[];
}

/** For the map: each owner's pets (living pets first), so they can be drawn beside the owner's card. */
export function petsByOwner(): Record<number, PetSummary[]> {
	const rows = getDb()
		.prepare(
			`SELECT o.person_id AS owner, ${SUMMARY_COLS}
			   FROM pet_owners o JOIN pets ON pets.id = o.pet_id
			  ORDER BY (pets.deceased OR pets.death_year IS NOT NULL), COALESCE(pets.home_year, pets.birth_year, 9999), pets.name COLLATE NOCASE`
		)
		.all() as (PetSummary & { owner: number })[];
	const out: Record<number, PetSummary[]> = {};
	for (const { owner, ...pet } of rows) (out[owner] ??= []).push(pet);
	return out;
}

export type PetShow = 'all' | 'living' | 'gone';

/** Every pet, for the Pets page: filtered by name, kind or owner, living or gone. */
export function listPets(opts: { q?: string; show?: PetShow; species?: Species | null } = {}): PetTile[] {
	const db = getDb();
	const conds: string[] = [];
	const args: (string | number)[] = [];
	for (const t of (opts.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
		const like = `%${t.replace(/[\\%_]/g, '\\$&')}%`;
		conds.push(`(name LIKE ? ESCAPE '\\' OR breed LIKE ? ESCAPE '\\' OR species_other LIKE ? ESCAPE '\\'
			OR EXISTS (SELECT 1 FROM pet_owners o JOIN persons p ON p.id = o.person_id
			            WHERE o.pet_id = pets.id AND (p.given LIKE ? ESCAPE '\\' OR p.surname LIKE ? ESCAPE '\\')))`);
		args.push(like, like, like, like, like);
	}
	if (opts.show === 'living') conds.push('NOT deceased AND death_year IS NULL');
	if (opts.show === 'gone') conds.push('(deceased OR death_year IS NOT NULL)');
	if (opts.species) {
		conds.push('species = ?');
		args.push(opts.species);
	}
	const rows = db
		.prepare(
			`SELECT ${SUMMARY_COLS}, (SELECT COUNT(*) FROM memory_pets mp WHERE mp.pet_id = pets.id) AS memories
			   FROM pets ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
			  ORDER BY name COLLATE NOCASE, id`
		)
		.all(...args) as (PetSummary & { memories: number })[];
	if (!rows.length) return [];
	const links = db
		.prepare(
			`SELECT o.pet_id AS pet, p.id, p.given, p.surname FROM pet_owners o JOIN persons p ON p.id = o.person_id
			  WHERE o.pet_id IN (${rows.map(() => '?').join(',')}) ORDER BY o.position, o.rowid`
		)
		.all(...rows.map((r) => r.id)) as { pet: number; id: number; given: string; surname: string }[];
	return rows.map((r) => ({
		...r,
		owners: links.filter((l) => l.pet === r.id).map((l) => ({ id: l.id, name: fullName(l) }))
	}));
}

/** Pets whose name (or breed) matches, for the memory tag picker. */
export function searchPets(q: string, limit = 6): PetSummary[] {
	const terms = q.trim().split(/\s+/).filter(Boolean).slice(0, 5);
	if (!terms.length) return [];
	const conds = terms.map(() => `(name LIKE ? ESCAPE '\\' OR breed LIKE ? ESCAPE '\\')`);
	const args = terms.flatMap((t) => {
		const like = `%${t.replace(/[\\%_]/g, '\\$&')}%`;
		return [like, like];
	});
	return getDb()
		.prepare(`SELECT ${SUMMARY_COLS} FROM pets WHERE ${conds.join(' AND ')} ORDER BY name COLLATE NOCASE LIMIT ?`)
		.all(...args, limit) as PetSummary[];
}

export function petCount(): number {
	return getDb().prepare('SELECT COUNT(*) FROM pets').pluck().get() as number;
}

// ---------- adding and editing ----------

export interface PetInput {
	name: string;
	species: Species;
	species_other: string;
	breed: string;
	sex: 'M' | 'F' | 'U';
	color: string;
	bio: string;
	birth_date: string;
	home_date: string;
	death_date: string;
	deceased: boolean;
	owners: { personId: number; from: string; to: string }[];
}

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

/** The pet form: owners come as `owner` ids, each with `owner_from_<id>` and `owner_to_<id>` years. */
export function readPetInput(fd: FormData): PetInput {
	const ids = [...new Set(fd.getAll('owner').map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_OWNERS);
	const sex = String(fd.get('sex'));
	return {
		name: clean(fd.get('name'), 100),
		species: asSpecies(fd.get('species')),
		species_other: clean(fd.get('species_other'), 60),
		breed: clean(fd.get('breed'), 100),
		sex: sex === 'M' || sex === 'F' ? sex : 'U',
		color: clean(fd.get('color'), 200),
		bio: clean(fd.get('bio'), 20000),
		birth_date: clean(fd.get('birth_date'), 60),
		home_date: clean(fd.get('home_date'), 60),
		death_date: clean(fd.get('death_date'), 60),
		deceased: fd.get('deceased') === 'on',
		owners: ids.map((personId) => ({ personId, from: clean(fd.get(`owner_from_${personId}`), 4), to: clean(fd.get(`owner_to_${personId}`), 4) }))
	};
}

type Prev = { birth_date: string | null; home_date: string | null; death_date: string | null };

function toColumns(i: PetInput, prev?: Prev) {
	if (!i.name) throw new UserError('Please give the pet’s name.');
	const b = parseDate(checkedDate(i.birth_date, prev?.birth_date, 'Born'));
	const h = parseDate(checkedDate(i.home_date, prev?.home_date, 'Came home'));
	const d = parseDate(checkedDate(i.death_date, prev?.death_date, 'Passed away'));
	const before = (x: typeof b, y: typeof b) => (x.iso && y.iso ? y.iso < x.iso : x.year != null && y.year != null && y.year < x.year);
	if (before(b, d)) throw new UserError('The date they passed away is before the date they were born.');
	if (before(b, h)) throw new UserError('The date they came home is before the date they were born.');
	if (before(h, d)) throw new UserError('The date they passed away is before the date they came home.');
	return {
		name: i.name,
		species: i.species,
		species_other: i.species === 'other' ? i.species_other : '',
		breed: i.breed,
		sex: i.sex,
		color: i.color,
		bio: i.bio,
		birth_date: b.text || null,
		birth_iso: b.iso,
		birth_year: b.year,
		home_date: h.text || null,
		home_iso: h.iso,
		home_year: h.year,
		death_date: d.text || null,
		death_iso: d.iso,
		death_year: d.year,
		deceased: i.deceased || d.text ? 1 : 0
	};
}

function checkOwners(owners: PetInput['owners']): { personId: number; from: number | null; to: number | null }[] {
	if (!owners.length) throw new UserError('Choose who the pet belonged to.');
	const people = getSummaries(owners.map((o) => o.personId));
	if (people.size !== owners.length) throw new UserError('Someone chosen as an owner is no longer in the tree.');
	return owners.map((o) => {
		const who = people.get(o.personId)!;
		const name = who.given.split(/[\s,]+/)[0] || who.surname || 'someone';
		const from = readYear(o.from);
		const to = readYear(o.to);
		if (typeof from === 'string') throw new UserError(`${name}’s “from” year: ${from.toLowerCase()}.`);
		if (typeof to === 'string') throw new UserError(`${name}’s “until” year: ${to.toLowerCase()}.`);
		if (from != null && to != null && to < from) throw new UserError(`${name}’s years are the wrong way round (${from} is after ${to}).`);
		return { personId: o.personId, from, to };
	});
}

function saveOwners(petId: number, owners: { personId: number; from: number | null; to: number | null }[]) {
	const db = getDb();
	db.prepare('DELETE FROM pet_owners WHERE pet_id = ?').run(petId);
	const add = db.prepare('INSERT INTO pet_owners (pet_id, person_id, from_year, to_year, position) VALUES (?, ?, ?, ?, ?)');
	owners.forEach((o, i) => add.run(petId, o.personId, o.from, o.to, i));
}

export function createPet(input: PetInput): number {
	const c = toColumns(input);
	const owners = checkOwners(input.owners);
	const db = getDb();
	return db.transaction(() => {
		const r = db
			.prepare(
				`INSERT INTO pets (name, species, species_other, breed, sex, color, bio, birth_date, birth_iso, birth_year,
				   home_date, home_iso, home_year, death_date, death_iso, death_year, deceased)
				 VALUES (@name, @species, @species_other, @breed, @sex, @color, @bio, @birth_date, @birth_iso, @birth_year,
				   @home_date, @home_iso, @home_year, @death_date, @death_iso, @death_year, @deceased)`
			)
			.run(c);
		const id = Number(r.lastInsertRowid);
		saveOwners(id, owners);
		return id;
	})();
}

export function updatePet(id: number, input: PetInput) {
	const db = getDb();
	const prev = db.prepare('SELECT birth_date, home_date, death_date FROM pets WHERE id = ?').get(id) as Prev | undefined;
	if (!prev) throw new UserError('That pet is no longer in the tree.');
	const c = toColumns(input, prev);
	const owners = checkOwners(input.owners);
	db.transaction(() => {
		db.prepare(
			`UPDATE pets SET name=@name, species=@species, species_other=@species_other, breed=@breed, sex=@sex, color=@color, bio=@bio,
			   birth_date=@birth_date, birth_iso=@birth_iso, birth_year=@birth_year, home_date=@home_date, home_iso=@home_iso, home_year=@home_year,
			   death_date=@death_date, death_iso=@death_iso, death_year=@death_year, deceased=@deceased, updated_at=datetime('now')
			 WHERE id=@id`
		).run({ ...c, id });
		saveOwners(id, owners);
	})();
}

/** Removes a pet. Memories that were only about this pet go with it (see purgeUntaggedMemories). */
export function deletePet(id: number) {
	const db = getDb();
	const photo = db.prepare('SELECT photo_id FROM pets WHERE id = ?').pluck().get(id) as number | null | undefined;
	db.prepare('DELETE FROM pets WHERE id = ?').run(id);
	if (photo != null && !mediaInUse(photo)) deleteMediaFile(photo);
}
