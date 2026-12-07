/** A person's life as a list of dated moments: their own events, marriages, and the births of their children. */
import { fullName } from '#lib/people-format.ts';
import { childWord, type Link } from '#lib/links.ts';
import { attributeOf } from '#lib/facts.ts';
import type { Sex } from '#lib/kinship.ts';
import { getDb } from './db';

export interface Moment {
	label: string;
	date: string;
	year: number | null;
	iso: string | null;
	place: string;
	detail: string;
	/** Another person this moment is about (spouse, child), if any. */
	other?: { id: number; name: string };
	kind: 'birth' | 'death' | 'family' | 'event';
}

export interface PhotoRef {
	file: string;
	title: string;
}

interface Row {
	type: string;
	label: string;
	value: string;
	date: string;
	iso: string | null;
	year: number | null;
	place: string;
	note: string;
}

const FAMILY_TYPES = new Set(['MARR', 'DIV', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARS', 'ANUL', 'DIVF']);
const sortKey = (m: Moment) => m.iso ?? (m.year != null ? `${String(m.year).padStart(4, '0')}-99` : '9999');

export function lifeOf(id: number): { moments: Moment[]; photos: PhotoRef[] } {
	const db = getDb();
	const p = db.prepare('SELECT * FROM persons WHERE id = ?').get(id) as
		| { sex: string; birth_date: string | null; birth_iso: string | null; birth_year: number | null; birth_place: string | null; death_date: string | null; death_iso: string | null; death_year: number | null; death_place: string | null; deceased: number }
		| undefined;
	if (!p) return { moments: [], photos: [] };

	const moments: Moment[] = [];
	if (p.birth_date || p.birth_place)
		moments.push({ label: 'Born', date: p.birth_date ?? '', year: p.birth_year, iso: p.birth_iso, place: p.birth_place ?? '', detail: '', kind: 'birth' });

	const own = db.prepare('SELECT * FROM events WHERE person_id = ? ORDER BY id').all(id) as Row[];
	for (const e of own) {
		if (e.type === 'BIRT' || e.type === 'DEAT') continue; // already shown from the person's own fields
		if (attributeOf(e)) continue; // hair colour, religion… are shown with the person's details, not as moments
		moments.push({ label: e.label, date: e.date, year: e.year, iso: e.iso, place: e.place, detail: [e.value, e.note].filter(Boolean).join(' · '), kind: 'event' });
	}

	type Fam = { id: number; partner1_id: number | null; partner2_id: number | null; marriage_date: string | null; marriage_place: string | null };
	const fams = db.prepare('SELECT * FROM families WHERE partner1_id = ? OR partner2_id = ?').all(id, id) as Fam[];
	const person = db.prepare('SELECT id, given, surname, suffix, sex, birth_date, birth_iso, birth_year FROM persons WHERE id = ?');
	const famEvents = db.prepare('SELECT * FROM events WHERE family_id = ? ORDER BY id');
	const kids = db.prepare('SELECT p.id, p.given, p.surname, p.suffix, p.sex, p.birth_date, p.birth_iso, p.birth_year, c.rel1, c.rel2 FROM family_children c JOIN persons p ON p.id = c.person_id WHERE c.family_id = ?');
	type P = { id: number; given: string; surname: string; suffix: string; sex: string; birth_date: string | null; birth_iso: string | null; birth_year: number | null };
	for (const f of fams) {
		const otherId = f.partner1_id === id ? f.partner2_id : f.partner1_id;
		const partner = otherId != null ? (person.get(otherId) as P | undefined) : undefined;
		const other = partner ? { id: partner.id, name: fullName(partner) } : undefined;
		const events = famEvents.all(f.id) as Row[];
		const hasMarr = events.some((e) => e.type === 'MARR');
		if (!hasMarr && (f.marriage_date || f.marriage_place)) {
			const y = f.marriage_date?.match(/\d{4}/)?.[0];
			moments.push({ label: 'Married', date: f.marriage_date ?? '', year: y ? Number(y) : null, iso: null, place: f.marriage_place ?? '', detail: '', other, kind: 'family' });
		}
		for (const e of events) {
			const label = e.type === 'MARR' ? 'Married' : FAMILY_TYPES.has(e.type) ? e.label : `${e.label} (family)`;
			moments.push({ label, date: e.date, year: e.year, iso: e.iso, place: e.place, detail: [e.value, e.note].filter(Boolean).join(' · '), other, kind: 'family' });
		}
		for (const c of kids.all(f.id) as (P & { rel1: Link; rel2: Link })[]) {
			if (!c.birth_date) continue;
			const word = childWord(f.partner1_id === id ? c.rel1 : c.rel2, c.sex as Sex);
			const label = `${word[0].toUpperCase()}${word.slice(1)} born`;
			moments.push({ label, date: c.birth_date, year: c.birth_year, iso: c.birth_iso, place: '', detail: '', other: { id: c.id, name: fullName(c) }, kind: 'family' });
		}
	}

	if (p.death_date || p.death_place || p.deceased)
		moments.push({ label: 'Died', date: p.death_date ?? '', year: p.death_year, iso: p.death_iso, place: p.death_place ?? '', detail: '', kind: 'death' });

	// Two files often record the same event with the place spelled differently ("SD" / "South Dakota"):
	// keep one per label, date and person, preferring the most detailed.
	const seen = new Map<string, Moment>();
	for (const m of moments) {
		const key = m.date ? `${m.label}|${m.date.toUpperCase()}|${m.other?.id ?? ''}` : `${Math.random()}`;
		const had = seen.get(key);
		if (!had) seen.set(key, m);
		else if (m.place.length + m.detail.length > had.place.length + had.detail.length) seen.set(key, { ...m });
	}
	moments.splice(0, moments.length, ...seen.values());

	// Keep birth first and death (then burial) last when dates are missing; otherwise sort by date.
	const rank = (m: Moment) => (m.kind === 'birth' ? 0 : m.kind === 'death' ? 2 : 1);
	const dated = moments.filter((m) => m.iso || m.year != null);
	const undated = moments.filter((m) => !m.iso && m.year == null);
	dated.sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || rank(a) - rank(b));
	undated.sort((a, b) => rank(a) - rank(b));
	// An undated birth goes first; other undated moments go after the dated ones.
	const out = [...undated.filter((m) => m.kind === 'birth'), ...dated, ...undated.filter((m) => m.kind !== 'birth')];
	const deathAt = out.findIndex((m) => m.kind === 'death');
	if (deathAt >= 0 && !out[deathAt].iso && out[deathAt].year == null) {
		// keep burial etc. after an undated death
		const [d] = out.splice(deathAt, 1);
		const after = out.findIndex((m) => /buri|crem/i.test(m.label));
		out.splice(after >= 0 ? after : out.length, 0, d);
	}

	const photos = db
		.prepare(
			`SELECT file, title FROM photo_refs WHERE person_id = ?
			 UNION SELECT r.file, r.title FROM photo_refs r JOIN families f ON f.id = r.family_id WHERE f.partner1_id = ? OR f.partner2_id = ?`
		)
		.all(id, id, id) as PhotoRef[];
	return { moments: out, photos };
}
