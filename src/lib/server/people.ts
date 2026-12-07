import type { Fam } from '#lib/kinship.ts';
import { CODE, isLineal, strongest, type Link } from '#lib/links.ts';
import { STATUS_CODE, hasMarriage, type CoupleStatus } from '#lib/couples.ts';
import { dateProblem, normalizeDate, parseDate } from '#lib/dates.ts';
import type { PersonSummary, PersonTile, ShowKey, SortKey } from '#lib/people-format.ts';
import type { AncestorNode, DescendantNode } from '#lib/tree-layout.ts';
export type { AncestorNode, DescendantNode };
import { getDb } from './db';

export class UserError extends Error {}

export interface Person {
	id: number;
	given: string;
	surname: string;
	suffix: string;
	sex: 'M' | 'F' | 'U';
	birth_date: string | null;
	birth_iso: string | null;
	birth_year: number | null;
	birth_place: string | null;
	death_date: string | null;
	death_iso: string | null;
	death_year: number | null;
	death_place: string | null;
	deceased: number;
	occupation: string | null;
	notes: string | null;
	nickname: string;
}

export interface Family {
	id: number;
	partner1_id: number | null;
	partner2_id: number | null;
	marriage_date: string | null;
	marriage_place: string | null;
	divorced: number;
	status: CoupleStatus;
}

export type { PersonSummary };

const SUMMARY_COLS =
	"id, given, surname, suffix, sex, birth_date, birth_year, death_date, death_year, deceased, (SELECT '/media/' || file FROM media WHERE media.id = persons.photo_id) AS photo";

// ---------- people ----------

export function getPerson(id: number): Person | undefined {
	return getDb().prepare('SELECT * FROM persons WHERE id = ?').get(id) as Person | undefined;
}

export function getSummaries(ids: number[]): Map<number, PersonSummary> {
	const map = new Map<number, PersonSummary>();
	if (!ids.length) return map;
	const rows = getDb()
		.prepare(`SELECT ${SUMMARY_COLS} FROM persons WHERE id IN (${ids.map(() => '?').join(',')})`)
		.all(...ids) as PersonSummary[];
	for (const r of rows) map.set(r.id, r);
	return map;
}

const TILE_COLS = `${SUMMARY_COLS}, birth_iso, death_iso, birth_place, occupation, (SELECT COUNT(*) FROM memory_people mp WHERE mp.person_id = persons.id) AS memories`;

// Birth as a sortable string even when only a year is known.
const BIRTH_KEY = `COALESCE(birth_iso, printf('%04d-00-00', birth_year))`;

const ORDER: Record<SortKey, string> = {
	name: `surname COLLATE NOCASE, given COLLATE NOCASE, birth_year`,
	first: `given COLLATE NOCASE, surname COLLATE NOCASE, birth_year`,
	oldest: `(birth_year IS NULL), ${BIRTH_KEY} ASC, surname COLLATE NOCASE, given COLLATE NOCASE`,
	youngest: `(birth_year IS NULL), ${BIRTH_KEY} DESC, surname COLLATE NOCASE, given COLLATE NOCASE`,
	added: `id DESC`
};

const FILTER: Record<ShowKey, string> = {
	all: '',
	living: `deceased = 0 AND death_year IS NULL`,
	deceased: `(deceased = 1 OR death_year IS NOT NULL)`,
	// Under 18 and alive; if only a birth year is known, count them as a minor through the end of that year + 18
	minors: `deceased = 0 AND death_year IS NULL AND COALESCE(birth_iso, birth_year || '-12-31') > date('now', '-18 years')`,
	// dates that couldn't be read when they were entered or imported (date_ok is registered in db.ts)
	dates: `(NOT date_ok(birth_date) OR NOT date_ok(death_date)
	          OR EXISTS (SELECT 1 FROM events e WHERE e.person_id = persons.id AND NOT date_ok(e.date)))`
};

/**
 * A date from a form, in the standard form. An unchanged old value is kept as it was, so a record imported with a
 * date we can't read can still be edited; anything newly typed must be a real date.
 */
export function checkedDate(text: string, previous: string | null | undefined, what: string): string {
	const t = text.trim();
	if (!t) return '';
	if (previous != null && t === previous.trim()) return t;
	const problem = dateProblem(t);
	if (problem) throw new UserError(`${what}: ${problem[0].toLowerCase()}${problem.slice(1)}.`);
	return normalizeDate(t);
}

export function searchPersons(
	q: string,
	limit = 50,
	offset = 0,
	opts: { sort?: SortKey; show?: ShowKey } = {}
) {
	const db = getDb();
	const terms = q
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 5);
	const conds = terms.map(() => `(given LIKE ? ESCAPE '\\' OR surname LIKE ? ESCAPE '\\')`);
	const params = terms.flatMap((t) => {
		const like = `%${t.replace(/[\\%_]/g, '\\$&')}%`;
		return [like, like];
	});
	const filter = FILTER[opts.show ?? 'all'];
	if (filter) conds.push(filter);
	const clause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
	const total = (db.prepare(`SELECT COUNT(*) AS n FROM persons ${clause}`).get(...params) as { n: number }).n;
	const rows = db
		.prepare(`SELECT ${TILE_COLS} FROM persons ${clause} ORDER BY ${ORDER[opts.sort ?? 'name']} LIMIT ? OFFSET ?`)
		.all(...params, limit, offset) as PersonTile[];
	return { rows, total };
}

export interface PersonInput {
	given: string;
	surname: string;
	suffix: string;
	sex: string;
	birth_date: string;
	birth_place: string;
	death_date: string;
	death_place: string;
	deceased: boolean;
	occupation: string;
	notes: string;
	/** Only set by the full person form; null leaves the stored nickname alone. */
	nickname?: string | null;
}

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

export function readPersonInput(fd: FormData): PersonInput {
	return {
		given: clean(fd.get('given'), 200),
		surname: clean(fd.get('surname'), 200),
		suffix: clean(fd.get('suffix'), 50),
		sex: ['M', 'F'].includes(String(fd.get('sex'))) ? String(fd.get('sex')) : 'U',
		birth_date: clean(fd.get('birth_date'), 60),
		birth_place: clean(fd.get('birth_place'), 300),
		death_date: clean(fd.get('death_date'), 60),
		death_place: clean(fd.get('death_place'), 300),
		deceased: fd.get('deceased') === 'on',
		occupation: clean(fd.get('occupation'), 300),
		notes: clean(fd.get('notes'), 20000),
		nickname: fd.has('nickname') ? clean(fd.get('nickname'), 100).replace(/^["“”']+|["“”']+$/g, '') : null
	};
}

function toColumns(i: PersonInput, prev?: { birth_date: string | null; death_date: string | null }) {
	if (!i.given && !i.surname) throw new UserError('Please enter at least a first or last name.');
	const b = parseDate(checkedDate(i.birth_date, prev?.birth_date, 'Birth date'));
	const d = parseDate(checkedDate(i.death_date, prev?.death_date, 'Death date'));
	if ((b.iso && d.iso && d.iso < b.iso) || (b.year != null && d.year != null && d.year < b.year))
		throw new UserError('The death date is before the birth date.');
	return {
		given: i.given,
		surname: i.surname,
		suffix: i.suffix,
		sex: i.sex,
		birth_date: b.text || null,
		birth_iso: b.iso,
		birth_year: b.year,
		birth_place: i.birth_place || null,
		death_date: d.text || null,
		death_iso: d.iso,
		death_year: d.year,
		death_place: i.death_place || null,
		deceased: i.deceased || d.text || i.death_place ? 1 : 0,
		occupation: i.occupation || null,
		notes: i.notes || null,
		nickname: i.nickname ?? null
	};
}

export function createPerson(input: PersonInput): number {
	const c = toColumns(input);
	const r = getDb()
		.prepare(
			`INSERT INTO persons (given, surname, suffix, sex, birth_date, birth_iso, birth_year, birth_place,
			   death_date, death_iso, death_year, death_place, deceased, occupation, notes, nickname)
			 VALUES (@given, @surname, @suffix, @sex, @birth_date, @birth_iso, @birth_year, @birth_place,
			   @death_date, @death_iso, @death_year, @death_place, @deceased, @occupation, @notes, @nickname)`
		)
		.run({ ...c, nickname: c.nickname ?? '' });
	return Number(r.lastInsertRowid);
}

export function updatePerson(id: number, input: PersonInput) {
	const prev = getDb().prepare('SELECT birth_date, death_date FROM persons WHERE id = ?').get(id) as { birth_date: string | null; death_date: string | null } | undefined;
	if (!prev) throw new UserError('Person not found.');
	const c = toColumns(input, prev);
	const r = getDb()
		.prepare(
			`UPDATE persons SET given=@given, surname=@surname, suffix=@suffix, sex=@sex,
			   birth_date=@birth_date, birth_iso=@birth_iso, birth_year=@birth_year, birth_place=@birth_place,
			   death_date=@death_date, death_iso=@death_iso, death_year=@death_year, death_place=@death_place,
			   deceased=@deceased, occupation=@occupation, notes=@notes, nickname=coalesce(@nickname, nickname), updated_at=datetime('now')
			 WHERE id=@id`
		)
		.run({ ...c, id });
	if (!r.changes) throw new UserError('Person not found.');
}

export function deletePerson(id: number) {
	const db = getDb();
	db.transaction(() => {
		db.prepare('DELETE FROM persons WHERE id = ?').run(id);
		// A family with at most one partner and no children carries no information.
		db.prepare(
			`DELETE FROM families WHERE (partner1_id IS NULL OR partner2_id IS NULL)
			   AND NOT EXISTS (SELECT 1 FROM family_children c WHERE c.family_id = families.id)`
		).run();
	})();
}

// ---------- relationships ----------

/**
 * A couple must be one family. If the same two people end up recorded as partners twice (e.g. a spouse added, then
 * also added as the other parent of a child), merge the records: children, events and photos move to the oldest one,
 * marriage details fill its blanks, and the extra record is removed. Returns how many records were merged away.
 */
export function mergeDuplicateCouples(): number {
	const db = getDb();
	type F = { id: number; partner1_id: number; partner2_id: number; marriage_date: string | null; marriage_place: string | null; divorced: number };
	const dups = db
		.prepare(
			`SELECT f.* FROM families f WHERE f.partner1_id IS NOT NULL AND f.partner2_id IS NOT NULL AND EXISTS (
			   SELECT 1 FROM families g WHERE g.id < f.id
			     AND min(g.partner1_id, g.partner2_id) = min(f.partner1_id, f.partner2_id)
			     AND max(g.partner1_id, g.partner2_id) = max(f.partner1_id, f.partner2_id))
			 ORDER BY f.id`
		)
		.all() as F[];
	if (!dups.length) return 0;
	const keeperOf = db.prepare(
		`SELECT * FROM families WHERE min(partner1_id, partner2_id) = ? AND max(partner1_id, partner2_id) = ? ORDER BY id LIMIT 1`
	);
	const kids = db.prepare('SELECT person_id, rel1, rel2 FROM family_children WHERE family_id = ?');
	const addKid = db.prepare('INSERT OR IGNORE INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)');
	db.transaction(() => {
		for (const d of dups) {
			const keep = keeperOf.get(Math.min(d.partner1_id, d.partner2_id), Math.max(d.partner1_id, d.partner2_id)) as F;
			const swapped = keep.partner1_id !== d.partner1_id;
			for (const k of kids.all(d.id) as { person_id: number; rel1: string; rel2: string }[])
				addKid.run(keep.id, k.person_id, swapped ? k.rel2 : k.rel1, swapped ? k.rel1 : k.rel2);
			db.prepare('UPDATE events SET family_id = ? WHERE family_id = ?').run(keep.id, d.id);
			db.prepare('UPDATE photo_refs SET family_id = ? WHERE family_id = ?').run(keep.id, d.id);
			db.prepare(
				`UPDATE families SET marriage_date = coalesce(marriage_date, ?), marriage_place = coalesce(marriage_place, ?),
				   divorced = max(divorced, ?) WHERE id = ?`
			).run(d.marriage_date, d.marriage_place, d.divorced, keep.id);
			db.prepare('DELETE FROM families WHERE id = ?').run(d.id);
		}
	})();
	return dups.length;
}

export interface FamilyView extends Family {
	partner1: PersonSummary | null;
	partner2: PersonSummary | null;
	children: PersonSummary[];
	/** How each child is related to partner1 and partner2 (birth, adopted, step…). */
	rels: Record<number, [Link, Link]>;
}

function viewFamilies(fams: Family[]): FamilyView[] {
	if (!fams.length) return [];
	const db = getDb();
	const kids = db
		.prepare(`SELECT family_id, person_id, rel1, rel2 FROM family_children WHERE family_id IN (${fams.map(() => '?').join(',')})`)
		.all(...fams.map((f) => f.id)) as { family_id: number; person_id: number; rel1: Link; rel2: Link }[];
	const ids = new Set<number>(kids.map((k) => k.person_id));
	for (const f of fams) {
		if (f.partner1_id) ids.add(f.partner1_id);
		if (f.partner2_id) ids.add(f.partner2_id);
	}
	const people = getSummaries([...ids]);
	const byYear = (a: PersonSummary, b: PersonSummary) => (a.birth_year ?? 9999) - (b.birth_year ?? 9999);
	return fams.map((f) => ({
		...f,
		partner1: f.partner1_id ? (people.get(f.partner1_id) ?? null) : null,
		partner2: f.partner2_id ? (people.get(f.partner2_id) ?? null) : null,
		children: kids
			.filter((k) => k.family_id === f.id)
			.map((k) => people.get(k.person_id))
			.filter((p): p is PersonSummary => !!p)
			.sort(byYear),
		rels: Object.fromEntries(kids.filter((k) => k.family_id === f.id).map((k) => [k.person_id, [k.rel1, k.rel2] as [Link, Link]]))
	}));
}

/** Families in which `id` is a child (their parents + siblings). */
export function parentFamilies(id: number): FamilyView[] {
	const fams = getDb()
		.prepare('SELECT f.* FROM families f JOIN family_children c ON c.family_id = f.id WHERE c.person_id = ?')
		.all(id) as Family[];
	return viewFamilies(fams);
}

/** Families in which `id` is a partner (their spouses + children). */
export function partnerFamilies(id: number): FamilyView[] {
	const fams = getDb()
		.prepare('SELECT * FROM families WHERE partner1_id = ? OR partner2_id = ? ORDER BY marriage_date')
		.all(id, id) as Family[];
	return viewFamilies(fams);
}

function descendantIds(id: number): Set<number> {
	const db = getDb();
	const seen = new Set<number>();
	const queue = [id];
	const kids = db.prepare(
		`SELECT c.person_id FROM families f JOIN family_children c ON c.family_id = f.id
		  WHERE f.partner1_id = ? OR f.partner2_id = ?`
	);
	while (queue.length) {
		const cur = queue.pop()!;
		for (const r of kids.all(cur, cur) as { person_id: number }[]) {
			if (!seen.has(r.person_id)) {
				seen.add(r.person_id);
				queue.push(r.person_id);
			}
		}
	}
	return seen;
}

function mustExist(id: number, label = 'Person') {
	if (!getPerson(id)) throw new UserError(`${label} not found.`);
}

/**
 * Add a parent of any kind. A birth (or adoptive) parent joins the child's family of that kind if it has room.
 * A step-parent, foster parent or guardian who is the partner of one of the child's parents (`partnerOf`) joins
 * that couple's family, so the child hangs from the right couple on the tree; otherwise they get a family of their own.
 */
export function addParent(childId: number, parentId: number, link: Link = 'birth', partnerOf: number | null = null, status: CoupleStatus = 'married') {
	if (childId === parentId) throw new UserError('A person cannot be their own parent.');
	mustExist(childId);
	mustExist(parentId);
	if (descendantIds(childId).has(parentId)) throw new UserError('That person is a descendant, so they cannot also be a parent.');
	const db = getDb();
	type Row = Family & { rel1: Link; rel2: Link };
	db.transaction(() => {
		const fams = db
			.prepare('SELECT f.*, c.rel1, c.rel2 FROM families f JOIN family_children c ON c.family_id = f.id WHERE c.person_id = ? ORDER BY f.id')
			.all(childId) as Row[];
		if (fams.some((f) => f.partner1_id === parentId || f.partner2_id === parentId)) throw new UserError('Already a parent.');

		if (partnerOf != null) {
			mustExist(partnerOf);
			const mine = fams.find((f) => f.partner1_id === partnerOf || f.partner2_id === partnerOf);
			if (!mine) throw new UserError('Choose one of this person’s parents.');
			// how the child is related to the parent the new one is the partner of
			const theirLink = mine.partner1_id === partnerOf ? mine.rel1 : mine.rel2;
			let fam = db
				.prepare('SELECT * FROM families WHERE (partner1_id = @a AND partner2_id = @b) OR (partner1_id = @b AND partner2_id = @a)')
				.get({ a: partnerOf, b: parentId }) as Family | undefined;
			if (!fam) {
				// The child's family with that parent may have the other slot free: fill it rather than start another.
				if (mine.partner1_id == null || mine.partner2_id == null) {
					const slot = mine.partner1_id == null ? 1 : 2;
					// (the couple is new, so their status is what the form says)
					db.prepare(`UPDATE families SET partner${slot}_id = ?, status = ?, divorced = ? WHERE id = ?`).run(parentId, status, status === 'divorced' ? 1 : 0, mine.id);
					db.prepare(`UPDATE family_children SET rel${slot} = ? WHERE family_id = ? AND person_id = ?`).run(link, mine.id, childId);
					return;
				}
				const r = db
					.prepare('INSERT INTO families (partner1_id, partner2_id, status, divorced) VALUES (?, ?, ?, ?)')
					.run(partnerOf, parentId, status, status === 'divorced' ? 1 : 0);
				fam = { id: Number(r.lastInsertRowid), partner1_id: partnerOf, partner2_id: parentId } as Family;
			}
			const [r1, r2] = fam.partner1_id === parentId ? [link, theirLink] : [theirLink, link];
			db.prepare(
				`INSERT INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)
				 ON CONFLICT (family_id, person_id) DO UPDATE SET rel1 = excluded.rel1, rel2 = excluded.rel2`
			).run(fam.id, childId, r1, r2);
			return;
		}

		// A family of the same kind with a free slot: birth with birth, adoptive with adoptive.
		const kindOf = (f: Row) => (f.partner1_id != null ? f.rel1 : f.rel2);
		const open = fams.find((f) => (f.partner1_id == null || f.partner2_id == null) && kindOf(f) === link);
		if (open) {
			const slot = open.partner1_id == null ? 1 : 2;
			db.prepare(`UPDATE families SET partner${slot}_id = ? WHERE id = ?`).run(parentId, open.id);
			db.prepare(`UPDATE family_children SET rel${slot} = ? WHERE family_id = ? AND person_id = ?`).run(link, open.id, childId);
		} else {
			const full = fams.find((f) => kindOf(f) === link && f.partner1_id != null && f.partner2_id != null);
			if (full && link === 'birth') throw new UserError('This person already has two birth parents recorded.');
			if (full && link === 'adopted') throw new UserError('This person already has two adoptive parents recorded. Add another family instead.');
			const r = db.prepare('INSERT INTO families (partner1_id) VALUES (?)').run(parentId);
			db.prepare('INSERT INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)').run(Number(r.lastInsertRowid), childId, link, link);
		}
		// The new parent may already be the other parent's partner: then that is the child's family.
		mergeDuplicateCouples();
	})();
}

export function addSpouse(personId: number, spouseId: number, marriageDate = '', marriagePlace = '', status: CoupleStatus = 'married') {
	if (personId === spouseId) throw new UserError('A person cannot be their own spouse.');
	mustExist(personId);
	mustExist(spouseId);
	const db = getDb();
	const exists = db
		.prepare(
			`SELECT 1 FROM families WHERE (partner1_id = @a AND partner2_id = @b) OR (partner1_id = @b AND partner2_id = @a)`
		)
		.get({ a: personId, b: spouseId });
	if (exists) throw new UserError('They are already recorded as partners.');
	const married = hasMarriage(status);
	db.prepare('INSERT INTO families (partner1_id, partner2_id, marriage_date, marriage_place, status, divorced) VALUES (?, ?, ?, ?, ?, ?)').run(
		personId,
		spouseId,
		(married && checkedDate(marriageDate, null, 'Marriage date')) || null,
		(married && marriagePlace.trim().slice(0, 300)) || null,
		status,
		status === 'divorced' ? 1 : 0
	);
}

/** Record what a couple are to each other (married, partners, divorced…). */
export function setCoupleStatus(familyId: number, status: CoupleStatus) {
	const r = getDb()
		.prepare('UPDATE families SET status = ?, divorced = ? WHERE id = ? AND partner1_id IS NOT NULL AND partner2_id IS NOT NULL')
		.run(status, status === 'divorced' ? 1 : 0, familyId);
	if (!r.changes) throw new UserError('That couple was not found.');
}

/**
 * Add a child. `link` is how the child is related to `parentId`; the other parent gets the same link, except for a
 * stepchild, who is the other parent's own child.
 */
export function addChild(parentId: number, childId: number, otherParentId: number | null, link: Link = 'birth') {
	if (parentId === childId || otherParentId === childId) throw new UserError('A person cannot be their own parent.');
	mustExist(parentId);
	mustExist(childId);
	if (descendantIds(childId).has(parentId) || (otherParentId && descendantIds(childId).has(otherParentId))) {
		throw new UserError('That would make someone their own ancestor.');
	}
	const db = getDb();
	db.transaction(() => {
		let fam: Family | undefined;
		if (otherParentId) {
			mustExist(otherParentId);
			fam = db
				.prepare(`SELECT * FROM families WHERE (partner1_id = @a AND partner2_id = @b) OR (partner1_id = @b AND partner2_id = @a)`)
				.get({ a: parentId, b: otherParentId }) as Family | undefined;
			if (!fam) {
				const r = db.prepare('INSERT INTO families (partner1_id, partner2_id) VALUES (?, ?)').run(parentId, otherParentId);
				fam = { id: Number(r.lastInsertRowid) } as Family;
			}
		} else {
			fam = db
				.prepare(
					`SELECT * FROM families WHERE (partner1_id = @a AND partner2_id IS NULL) OR (partner2_id = @a AND partner1_id IS NULL) LIMIT 1`
				)
				.get({ a: parentId }) as Family | undefined;
			if (!fam) {
				const r = db.prepare('INSERT INTO families (partner1_id) VALUES (?)').run(parentId);
				fam = { id: Number(r.lastInsertRowid) } as Family;
			}
		}
		const row = db.prepare('SELECT partner1_id FROM families WHERE id = ?').get(fam.id) as { partner1_id: number | null };
		const other: Link = link === 'step' ? 'birth' : link;
		const [r1, r2] = row.partner1_id === parentId ? [link, other] : [other, link];
		db.prepare(
			`INSERT INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)
			 ON CONFLICT (family_id, person_id) DO UPDATE SET rel1 = excluded.rel1, rel2 = excluded.rel2`
		).run(fam.id, childId, r1, r2);
	})();
}

/** Change how a child is related to one parent of a family (e.g. birth → adopted, or step). */
export function setChildLink(familyId: number, childId: number, parentId: number, link: Link) {
	const f = getDb().prepare('SELECT partner1_id, partner2_id FROM families WHERE id = ?').get(familyId) as Family | undefined;
	if (!f || (f.partner1_id !== parentId && f.partner2_id !== parentId)) throw new UserError('That parent isn’t in this family.');
	const slot = f.partner1_id === parentId ? 1 : 2;
	const r = getDb().prepare(`UPDATE family_children SET rel${slot} = ? WHERE family_id = ? AND person_id = ?`).run(link, familyId, childId);
	if (!r.changes) throw new UserError('That child isn’t in this family.');
}

export function removeChildLink(familyId: number, personId: number) {
	const db = getDb();
	db.transaction(() => {
		db.prepare('DELETE FROM family_children WHERE family_id = ? AND person_id = ?').run(familyId, personId);
		pruneFamily(familyId);
	})();
}

export function removePartner(familyId: number, personId: number) {
	const db = getDb();
	db.transaction(() => {
		db.prepare('UPDATE families SET partner1_id = NULL WHERE id = ? AND partner1_id = ?').run(familyId, personId);
		db.prepare('UPDATE families SET partner2_id = NULL WHERE id = ? AND partner2_id = ?').run(familyId, personId);
		pruneFamily(familyId);
	})();
}

function pruneFamily(familyId: number) {
	getDb()
		.prepare(
			`DELETE FROM families WHERE id = ? AND (partner1_id IS NULL OR partner2_id IS NULL)
			   AND NOT EXISTS (SELECT 1 FROM family_children WHERE family_id = ?)`
		)
		.run(familyId, familyId);
}

// ---------- trees ----------

/** How strongly a family is "the" family a child belongs under: adoptive, then birth, then step, guardian, foster. */
const LINK_WEIGHT: Record<Link, number> = { adopted: 2.5, birth: 2, step: 1, guardian: 0.8, foster: 0.5 };
const familyWeight = (r1: Link, r2: Link, p1: number | null, p2: number | null) => (p1 != null ? LINK_WEIGHT[r1] : 0) + (p2 != null ? LINK_WEIGHT[r2] : 0);

export function ancestorTree(id: number, depth: number): AncestorNode | null {
	const root = getSummaries([id]).get(id);
	if (!root) return null;
	const db = getDb();
	// Every family the person is a child of (birth, adoptive, step…), the closest first. Up to two families are shown.
	const parentsOf = db.prepare(
		`SELECT f.partner1_id AS a, f.partner2_id AS b, c.rel1 AS r1, c.rel2 AS r2 FROM families f
		   JOIN family_children c ON c.family_id = f.id WHERE c.person_id = ? ORDER BY f.id`
	);
	const build = (p: PersonSummary, d: number, link?: Link): AncestorNode => {
		if (d === 0) return { person: p, parents: [], link };
		const rows = (parentsOf.all(p.id) as { a: number | null; b: number | null; r1: Link; r2: Link }[])
			.sort((x, y) => familyWeight(y.r1, y.r2, y.a, y.b) - familyWeight(x.r1, x.r2, x.a, x.b))
			.slice(0, 2);
		const pairs: [number, Link][] = [];
		for (const r of rows)
			for (const [pid, l] of [[r.a, r.r1], [r.b, r.r2]] as [number | null, Link][])
				if (pid != null && !pairs.some(([x]) => x === pid)) pairs.push([pid, l]);
		const sums = getSummaries(pairs.map(([x]) => x));
		return {
			person: p,
			link,
			parents: pairs
				.filter(([x]) => sums.has(x))
				// a step-parent's or guardian's own ancestors are not this person's ancestors
				.map(([x, l]) => build(sums.get(x)!, isLineal(l) ? d - 1 : 0, l === 'birth' ? undefined : l))
		};
	};
	return build(root, depth);
}

export function descendantTree(id: number, depth: number): DescendantNode | null {
	const root = getSummaries([id]).get(id);
	if (!root) return null;
	const seen = new Set<number>();
	const build = (p: PersonSummary, d: number): DescendantNode => {
		seen.add(p.id);
		const fams = partnerFamilies(p.id);
		const spouses: PersonSummary[] = [];
		const kids: { k: PersonSummary; parents: number[]; link: Link; mine: Link }[] = [];
		for (const f of fams) {
			const other = f.partner1_id === p.id ? f.partner2 : f.partner1;
			if (other && !spouses.some((x) => x.id === other.id)) spouses.push(other);
			const parents = [f.partner1_id, f.partner2_id].filter((x): x is number => x != null);
			for (const k of f.children) {
				if (kids.some((x) => x.k.id === k.id)) continue;
				const [r1, r2] = f.rels[k.id] ?? ['birth', 'birth'];
				const mine = f.partner1_id === p.id ? r1 : r2;
				kids.push({ k, parents, link: strongest([f.partner1_id != null ? r1 : 'birth', f.partner2_id != null ? r2 : 'birth']), mine });
			}
		}
		return {
			person: p,
			spouses,
			children:
				d === 0
					? []
					: kids
							.filter(({ k }) => !seen.has(k.id))
							.map(({ k, parents, link, mine }) => ({
								// a stepchild's or ward's own descendants are not this person's descendants
								...build(k, isLineal(mine) ? d - 1 : 0),
								parents,
								...(link !== 'birth' ? { link } : {})
							}))
		};
	};
	return build(root, depth);
}

// ---------- stats / export ----------

export function stats() {
	const db = getDb();
	const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
	return {
		people: one('SELECT COUNT(*) AS n FROM persons'),
		families: one('SELECT COUNT(*) AS n FROM families'),
		surnames: one(`SELECT COUNT(DISTINCT lower(surname)) AS n FROM persons WHERE surname <> ''`)
	};
}

export function recentPeople(limit = 8) {
	return getDb()
		.prepare(`SELECT ${SUMMARY_COLS} FROM persons ORDER BY id DESC LIMIT ?`)
		.all(limit) as PersonSummary[];
}

/**
 * Where the map starts when nobody has picked a person: the earliest-born person who has no recorded parents
 * but does have children, so the whole family fans out below them.
 */
export function defaultFocus(): number | null {
	const db = getDb();
	const row = db
		.prepare(
			`SELECT p.id FROM persons p
			  WHERE NOT EXISTS (SELECT 1 FROM family_children c WHERE c.person_id = p.id)
			    AND EXISTS (SELECT 1 FROM families f JOIN family_children c ON c.family_id = f.id
			                 WHERE f.partner1_id = p.id OR f.partner2_id = p.id)
			  ORDER BY COALESCE(p.birth_year, 9999), p.id LIMIT 1`
		)
		.get() as { id: number } | undefined;
	if (row) return row.id;
	return (db.prepare('SELECT id FROM persons ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id ?? null;
}

export function loadMap(focusId: number, up: number, down: number) {
	const ancestors = ancestorTree(focusId, up);
	const descendants = descendantTree(focusId, down);
	if (!ancestors || !descendants) return null;
	return { ancestors, descendants };
}

// ---------- relationships ----------

/** Every family as [partner ids, child ids]: all the browser needs to work out how people are related. */
export function familyLinks(): Fam[] {
	const db = getDb();
	const fams = db.prepare('SELECT id, partner1_id AS a, partner2_id AS b, status FROM families').all() as { id: number; a: number | null; b: number | null; status: CoupleStatus }[];
	const kids = new Map<number, { p: number; r1: Link; r2: Link }[]>();
	for (const r of db.prepare('SELECT family_id AS f, person_id AS p, rel1 AS r1, rel2 AS r2 FROM family_children').all() as { f: number; p: number; r1: Link; r2: Link }[])
		kids.set(r.f, [...(kids.get(r.f) ?? []), r]);
	return fams.map((f) => {
		const ks = kids.get(f.id) ?? [];
		const partners = [f.a, f.b].filter((x): x is number => x != null);
		const out: Fam = [partners, ks.map((k) => k.p)];
		// one letter per partner present, in the same order as `partners`
		const rels = ks.map((k) => [f.a != null ? CODE[k.r1] : '', f.b != null ? CODE[k.r2] : ''].join(''));
		const some = rels.some((r) => /[^b]/.test(r));
		if (some) out.push(rels);
		if (f.status !== 'married' && f.a != null && f.b != null) {
			if (!some) out.push(null);
			out.push(STATUS_CODE[f.status]);
		}
		return out;
	});
}

export function allSummaries(): PersonSummary[] {
	return getDb().prepare(`SELECT ${SUMMARY_COLS} FROM persons`).all() as PersonSummary[];
}

// ---------- whole tree ----------

/**
 * Everyone in the database as a forest of family branches, ready to draw.
 *
 * - Each person is drawn for real exactly once: under their parents, or as the head of a branch if no parents are known.
 * - A spouse who is also someone's child elsewhere appears next to their partner as a faded "ghost"; the real box is in
 *   their own parents' branch.
 * - Every unit carries a generation `level` so partners share a row and children sit below their parents.
 * - Branches that are linked by marriages are placed next to each other.
 */
export function wholeForest(): { roots: DescendantNode[]; count: number } {
	const db = getDb();
	const people = db.prepare(`SELECT ${SUMMARY_COLS} FROM persons`).all() as PersonSummary[];
	const byId = new Map(people.map((p) => [p.id, p]));
	const fams = db.prepare('SELECT id, partner1_id AS p1, partner2_id AS p2 FROM families ORDER BY id').all() as {
		id: number;
		p1: number | null;
		p2: number | null;
	}[];
	const links = db.prepare('SELECT family_id AS f, person_id AS p, rel1 AS r1, rel2 AS r2 FROM family_children').all() as {
		f: number;
		p: number;
		r1: Link;
		r2: Link;
	}[];
	const famById = new Map(fams.map((f) => [f.id, f]));
	const relOf = new Map(links.map((l) => [`${l.f}:${l.p}`, [l.r1, l.r2] as [Link, Link]]));
	/** The family someone is drawn under when they have several (adoptive, birth, step…); the others get a stand-in. */
	const primary = new Map<number, number>();
	for (const l of links) {
		const f = famById.get(l.f);
		if (!f) continue;
		const w = familyWeight(l.r1, l.r2, f.p1, f.p2);
		const cur = primary.get(l.p);
		const cw = cur == null ? -1 : familyWeight(...relOf.get(`${cur}:${l.p}`)!, famById.get(cur)!.p1, famById.get(cur)!.p2);
		if (w > cw) primary.set(l.p, l.f);
	}
	const linkFor = (famId: number, kid: number) => {
		const f = famById.get(famId)!;
		const [r1, r2] = relOf.get(`${famId}:${kid}`) ?? ['birth', 'birth'];
		return strongest([f.p1 != null ? r1 : 'birth', f.p2 != null ? r2 : 'birth']);
	};

	const year = (id: number) => byId.get(id)?.birth_year ?? 9999;
	const kidsOf = new Map<number, number[]>();
	const parentFams = new Map<number, number[]>();
	for (const l of links) {
		if (!byId.has(l.p)) continue;
		kidsOf.set(l.f, [...(kidsOf.get(l.f) ?? []), l.p]);
		parentFams.set(l.p, [...(parentFams.get(l.p) ?? []), l.f]);
	}
	for (const ks of kidsOf.values()) ks.sort((a, b) => year(a) - year(b) || a - b);
	const partnersOf = (f: { p1: number | null; p2: number | null }) =>
		[f.p1, f.p2].filter((x): x is number => x != null && byId.has(x));
	const partnerFams = new Map<number, typeof fams>();
	for (const f of fams) for (const p of partnersOf(f)) partnerFams.set(p, [...(partnerFams.get(p) ?? []), f]);

	// --- generation levels: partners share a row, children are one row below their parents
	const level = new Map<number, number>(people.map((p) => [p.id, 0]));
	for (let pass = 0; pass < 2000; pass++) {
		let changed = false;
		for (const f of fams) {
			const ps = partnersOf(f);
			const L = Math.max(0, ...ps.map((p) => level.get(p)!));
			for (const p of ps) if (level.get(p)! < L) (level.set(p, L), (changed = true));
			for (const c of kidsOf.get(f.id) ?? []) if (level.get(c)! < L + 1) (level.set(c, L + 1), (changed = true));
		}
		if (!changed) break;
	}
	// Pull branch heads (people with no known parents) down so they sit just above their children instead of at the top.
	const isHead = (p: number) => !parentFams.has(p);
	const comp = new Map<number, number>(); // union-find over heads who are only married to other heads
	const find = (x: number): number => (comp.get(x) === x ? x : (comp.set(x, find(comp.get(x)!)), comp.get(x)!));
	for (const p of people) if (isHead(p.id)) comp.set(p.id, p.id);
	const blocked = new Set<number>();
	for (const f of fams) {
		const ps = partnersOf(f);
		const heads = ps.filter(isHead);
		if (heads.length !== ps.length) for (const h of heads) blocked.add(h); // tied to a partner who has parents
		else for (const h of heads.slice(1)) comp.set(find(h), find(heads[0]));
	}
	const limit = new Map<number, number>();
	for (const f of fams) {
		const ps = partnersOf(f);
		const kids = kidsOf.get(f.id) ?? [];
		if (!ps.length || !ps.every(isHead) || !kids.length) continue;
		const r = find(ps[0]);
		limit.set(r, Math.min(limit.get(r) ?? Infinity, Math.min(...kids.map((k) => level.get(k)!)) - 1));
	}
	const rootBlocked = new Set<number>();
	for (const b of blocked) rootBlocked.add(find(b));
	for (const p of people) {
		if (!isHead(p.id)) continue;
		const r = find(p.id);
		if (rootBlocked.has(r) || !limit.has(r)) continue;
		level.set(p.id, Math.max(level.get(p.id)!, limit.get(r)!));
	}

	// --- build the branches
	const placed = new Set<number>();
	const sur = (id: number) => (byId.get(id)?.surname ?? '').replace(/\(.*?\)/g, '').trim().toLowerCase();
	/**
	 * A couple's children are drawn under one of them. When the partner hasn't been drawn yet (they will be, under their
	 * own parents), leave the children for them if the children carry the partner's surname, or, failing a match, if the
	 * partner is the father. Otherwise a family's children follow whichever line happens to be drawn first.
	 */
	const leaveKidsFor = (member: number, other: number | null, famId: number) => {
		if (other == null || placed.has(other) || !parentFams.has(other)) return false;
		const kids = kidsOf.get(famId) ?? [];
		if (!kids.length) return false;
		const tally = new Map<string, number>();
		for (const k of kids) tally.set(sur(k), (tally.get(sur(k)) ?? 0) + 1);
		const top = [...tally].sort((a, b) => b[1] - a[1])[0][0];
		const mine = sur(member);
		const theirs = sur(other);
		if (top && top === theirs && top !== mine) return true;
		if (top !== mine && top !== theirs) return byId.get(other)?.sex === 'M' && byId.get(member)?.sex !== 'M';
		return false;
	};
	const buildUnit = (root: number): DescendantNode => {
		placed.add(root);
		const members = [root];
		const others: { id: number; ghost: boolean }[] = [];
		const kidIds: { id: number; parents: number[]; fam: number }[] = [];
		for (let i = 0; i < members.length; i++) {
			for (const f of partnerFams.get(members[i]) ?? []) {
				const other = f.p1 === members[i] ? f.p2 : f.p1;
				if (other != null && byId.has(other) && !members.includes(other) && !others.some((o) => o.id === other)) {
					const ghost = parentFams.has(other) || placed.has(other);
					others.push({ id: other, ghost });
					if (!ghost) (members.push(other), placed.add(other));
				}
				if (leaveKidsFor(members[i], other, f.id)) continue;
				for (const k of kidsOf.get(f.id) ?? []) kidIds.push({ id: k, parents: partnersOf(f), fam: f.id });
			}
		}
		// real partners are members[1..]; others holds them (and ghosts) in the order they were met
		const children: DescendantNode[] = [];
		for (const c of kidIds) {
			const link = linkFor(c.fam, c.id);
			const extra = link !== 'birth' ? { link } : {};
			if (primary.get(c.id) !== c.fam) {
				// drawn for real under their main family; a faded stand-in here keeps this family's line
				if (!children.some((x) => x.person.id === c.id))
					children.push({ person: byId.get(c.id)!, spouses: [], children: [], stub: true, parents: c.parents, level: level.get(c.id), ...extra });
			} else if (!placed.has(c.id)) children.push({ ...buildUnit(c.id), parents: c.parents, ...extra });
		}
		return {
			person: byId.get(root)!,
			spouses: others.map((o) => byId.get(o.id)!),
			ghosts: others.filter((o) => o.ghost).map((o) => o.id),
			children,
			level: level.get(root)
		};
	};

	const order = [...people].sort((a, b) => year(a.id) - year(b.id) || a.id - b.id);
	const trees: DescendantNode[] = [];
	// Someone with no recorded parents who married into a family belongs beside their partner, not at the top of a
	// branch of their own: start branches from true heads of lines first.
	const marriedIn = (id: number) => (partnerFams.get(id) ?? []).some((f) => {
		const other = f.p1 === id ? f.p2 : f.p1;
		return other != null && parentFams.has(other);
	});
	for (const p of order) if (!placed.has(p.id) && isHead(p.id) && !marriedIn(p.id)) trees.push(buildUnit(p.id));
	for (const p of order) if (!placed.has(p.id) && isHead(p.id)) trees.push(buildUnit(p.id));
	for (const p of order) if (!placed.has(p.id)) trees.push(buildUnit(p.id)); // unreachable leftovers

	// --- order branches so ones joined by marriages sit side by side
	const real = (t: DescendantNode, out = new Set<number>()) => {
		if (!t.stub) out.add(t.person.id);
		for (const s of t.spouses) if (!t.ghosts?.includes(s.id)) out.add(s.id);
		t.children.forEach((c) => real(c, out));
		return out;
	};
	const ghostsIn = (t: DescendantNode, out: number[] = []) => {
		out.push(...(t.ghosts ?? []));
		if (t.stub) out.push(t.person.id);
		t.children.forEach((c) => ghostsIn(c, out));
		return out;
	};
	const owner = new Map<number, number>();
	const sizes = trees.map((t, i) => {
		const ids = real(t);
		for (const id of ids) owner.set(id, i);
		return ids.size;
	});
	const weight = trees.map(() => new Map<number, number>());
	trees.forEach((t, i) => {
		for (const g of ghostsIn(t)) {
			const j = owner.get(g);
			if (j != null && j !== i) {
				weight[i].set(j, (weight[i].get(j) ?? 0) + 1);
				weight[j].set(i, (weight[j].get(i) ?? 0) + 1);
			}
		}
	});
	const done = new Set<number>();
	const sequence: number[] = [];
	const next = (from: number | null) => {
		let best = -1;
		let bestScore = -1;
		for (let i = 0; i < trees.length; i++) {
			if (done.has(i)) continue;
			const score = from == null ? sizes[i] : (weight[from].get(i) ?? 0) * 100000 + sizes[i];
			if (score > bestScore) (best = i), (bestScore = score);
		}
		return best;
	};
	let last: number | null = null;
	while (sequence.length < trees.length) {
		// prefer a branch joined to the one just placed; otherwise the biggest remaining
		let pick: number = last == null ? -1 : next(last);
		if (pick < 0 || (last != null && !weight[last].get(pick))) {
			const linked = sequence.flatMap((s) => [...weight[s].keys()]).filter((j) => !done.has(j));
			pick = linked.length ? linked.sort((a, b) => sizes[b] - sizes[a])[0] : next(null);
		}
		done.add(pick);
		sequence.push(pick);
		last = pick;
	}
	return { roots: sequence.map((i) => trees[i]), count: people.length };
}
