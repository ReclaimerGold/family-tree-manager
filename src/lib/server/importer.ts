import { parseGedcom, decodeGedcom, type GedFact, type GedMedia, type GedPerson, type GedResult } from '#lib/gedcom.ts';
import { getDb } from './db';

export interface ImportSummary {
	people: number;
	families: number;
	events: number;
	photos: number;
	warnings: string[];
	source: string;
}

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

export function parseUpload(bytes: Uint8Array): GedResult {
	return parseGedcom(decodeGedcom(bytes));
}

// ---------- shared write helpers (also used by the merge) ----------

export function insertPerson(p: GedPerson, importId: number): number {
	const r = getDb()
		.prepare(
			`INSERT INTO persons (given, surname, suffix, sex, birth_date, birth_iso, birth_year, birth_place,
			   death_date, death_iso, death_year, death_place, deceased, occupation, notes, nickname, import_id)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.run(
			p.given,
			p.surname,
			p.suffix,
			p.sex,
			p.birth.date || null,
			p.birth.iso,
			p.birth.year,
			p.birth.place || null,
			p.death.date || null,
			p.death.iso,
			p.death.year,
			p.death.place || null,
			p.deceased ? 1 : 0,
			p.occupation || null,
			p.notes || null,
			p.nickname,
			importId
		);
	return Number(r.lastInsertRowid);
}

const ONCE = new Set(['BIRT', 'DEAT', 'BURI', 'CREM', 'CHR', 'BAPM', 'MARR', 'DIV']);

/** Adds events and photo references, skipping any the person (or family) already has. Returns how many were new. */
export function addFacts(owner: { person?: number; family?: number }, events: GedFact[], media: GedMedia[], importId: number) {
	const db = getDb();
	const col = owner.person != null ? 'person_id' : 'family_id';
	const id = owner.person ?? owner.family!;
	const hasEvent = db.prepare(`SELECT 1 FROM events WHERE ${col} = ? AND type = ? AND date = ? AND place = ? AND value = ?`);
	// Events that happen once: the same date is the same event, however the place is spelled.
	const hasOnce = db.prepare(`SELECT 1 FROM events WHERE ${col} = ? AND type = ? AND upper(date) = upper(?)`);
	const addEvent = db.prepare(
		`INSERT INTO events (${col}, type, label, value, date, iso, year, place, note, import_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	const hasPhoto = db.prepare(`SELECT 1 FROM photo_refs WHERE ${col} = ? AND file = ?`);
	const addPhoto = db.prepare(`INSERT INTO photo_refs (${col}, file, title, import_id) VALUES (?, ?, ?, ?)`);
	let events_ = 0;
	let photos = 0;
	for (const e of events) {
		if (hasEvent.get(id, e.type, e.date, e.place, e.value)) continue;
		if (e.date && ONCE.has(e.type) && hasOnce.get(id, e.type, e.date)) continue;
		addEvent.run(id, e.type, e.label, e.value, e.date, e.iso, e.year, e.place, e.note, importId);
		events_++;
	}
	for (const m of media) {
		if (hasPhoto.get(id, m.file)) continue;
		addPhoto.run(id, m.file, m.title, importId);
		photos++;
	}
	return { events: events_, photos };
}

export function startImport(filename: string, userId: number | null, people: number, families: number): number {
	const r = getDb()
		.prepare('INSERT INTO imports (filename, user_id, people, families) VALUES (?, ?, ?, ?)')
		.run(filename.slice(0, 255), userId, people, families);
	return Number(r.lastInsertRowid);
}

/** Parses a GEDCOM upload and appends it to the tree in one transaction. Nothing is merged or overwritten. */
export function importGedcom(bytes: Uint8Array, filename: string, userId: number | null): ImportSummary {
	return importParsed(parseUpload(bytes), filename, userId);
}

export function importParsed(parsed: GedResult, filename: string, userId: number | null): ImportSummary {
	const warnings = [...parsed.warnings];
	if (!parsed.persons.length) return { people: 0, families: 0, events: 0, photos: 0, warnings, source: parsed.source };

	const db = getDb();
	const result = db.transaction(() => {
		const importId = startImport(filename, userId, parsed.persons.length, parsed.families.length);
		const idOf = new Map<string, number>();
		let events = 0;
		let photos = 0;
		for (const p of parsed.persons) {
			const id = insertPerson(p, importId);
			idOf.set(p.xref, id);
			const n = addFacts({ person: id }, p.events, p.media, importId);
			events += n.events;
			photos += n.photos;
		}

		const insertFamily = db.prepare(
			'INSERT INTO families (partner1_id, partner2_id, marriage_date, marriage_place, divorced, status, import_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
		);
		const insertChild = db.prepare('INSERT OR IGNORE INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)');
		const famByX = new Map(parsed.families.map((f) => [f.xref, f]));
		const linksOf = (fx: string, kid: string) => famByX.get(fx)?.links[kid] ?? ['birth', 'birth'];
		const famId = new Map<string, number>();

		const lookup = (xref: string | null, ctx: string) => {
			if (!xref) return null;
			const id = idOf.get(xref);
			if (id == null && warnings.length < 100) warnings.push(`${ctx} refers to missing person ${xref}`);
			return id ?? null;
		};

		for (const f of parsed.families) {
			const r = insertFamily.run(
				lookup(f.partner1, `Family ${f.xref}`),
				lookup(f.partner2, `Family ${f.xref}`),
				f.marriage.date || null,
				f.marriage.place || null,
				f.divorced ? 1 : 0,
				f.status,
				importId
			);
			const id = Number(r.lastInsertRowid);
			famId.set(f.xref, id);
			for (const c of f.children) {
				const cid = lookup(c, `Family ${f.xref}`);
				if (cid != null) insertChild.run(id, cid, ...linksOf(f.xref, c));
			}
			const n = addFacts({ family: id }, f.events, f.media, importId);
			events += n.events;
			photos += n.photos;
		}

		// Some exporters only record the child side (FAMC) of the link.
		for (const p of parsed.persons) {
			for (const fx of p.famc) {
				const fid = famId.get(fx);
				if (fid != null) insertChild.run(fid, idOf.get(p.xref)!, ...linksOf(fx, p.xref));
			}
		}

		return { people: parsed.persons.length, families: parsed.families.length, events, photos };
	})();

	return { ...result, warnings, source: parsed.source };
}
