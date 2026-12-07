/** Loading and saving a person's attributes (hair colour, religion…) and life events (residences, burial…). */
import { ATTRIBUTES, EVENT_CHOICES, HIDDEN_EVENT_TYPES, attributeOf, heightCm, type LifeEvent, type PersonFacts } from '#lib/facts.ts';
export type { LifeEvent, PersonFacts };
import { EVENT_LABELS } from '#lib/gedcom.ts';
import { parseDate } from '#lib/dates.ts';
import { getDb } from './db';
import { UserError, checkedDate } from './people';

type Row = LifeEvent & { id: number; iso: string | null; year: number | null };

const sortKey = (e: { iso: string | null; year: number | null }) => e.iso ?? (e.year != null ? `${String(e.year).padStart(4, '0')}-99` : '9999');

export function factsOf(personId: number): PersonFacts {
	const rows = getDb().prepare('SELECT id, type, label, value, date, iso, year, place, note FROM events WHERE person_id = ? ORDER BY id').all(personId) as Row[];
	const attributes: Record<string, string> = {};
	const events: LifeEvent[] = [];
	for (const r of rows) {
		if (HIDDEN_EVENT_TYPES.has(r.type)) continue;
		const a = attributeOf(r);
		if (a && !(a.key in attributes)) attributes[a.key] = r.value;
		else if (!a) events.push(r);
	}
	events.sort((x, y) => sortKey(x as Row).localeCompare(sortKey(y as Row)));
	return { attributes, events: events.map(({ id, type, label, value, date, place, note }) => ({ id, type, label, value, date, place, note })) };
}

const text = (v: FormDataEntryValue | null | undefined, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Reads the attribute fields and the life-event rows of the person form (null when the form has none). */
export function readFactsInput(fd: FormData): PersonFacts | null {
	if (!fd.has('facts')) return null;
	const attributes: Record<string, string> = {};
	for (const a of ATTRIBUTES) attributes[a.key] = text(fd.get(`attr_${a.key}`), a.kind === 'long' ? 2000 : 300);
	const col = (k: string) => fd.getAll(k);
	const types = col('ev_type');
	const events: LifeEvent[] = types.map((t, i) => {
		const id = Number(col('ev_id')[i]);
		return {
			id: Number.isInteger(id) && id > 0 ? id : null,
			type: text(t, 20),
			label: text(col('ev_label')[i], 80),
			value: text(col('ev_value')[i], 500),
			date: text(col('ev_date')[i], 80),
			place: text(col('ev_place')[i], 300),
			note: text(col('ev_note')[i], 4000)
		};
	});
	return { attributes, events };
}

/** Saves the form's attributes and life events: rows that were removed from the list are deleted. */
export function saveFacts(personId: number, input: PersonFacts) {
	const db = getDb();
	const rows = db.prepare('SELECT id, type, label, value, date, iso, year, place, note FROM events WHERE person_id = ?').all(personId) as Row[];
	const byId = new Map(rows.map((r) => [r.id, r]));
	const insert = db.prepare('INSERT INTO events (person_id, type, label, value, date, iso, year, place, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
	const update = db.prepare('UPDATE events SET type = ?, label = ?, value = ?, date = ?, iso = ?, year = ?, place = ?, note = ? WHERE id = ? AND person_id = ?');
	const remove = db.prepare('DELETE FROM events WHERE id = ? AND person_id = ?');

	// attributes: one row each (extra copies from imports are tidied away)
	for (const a of ATTRIBUTES) {
		const value = input.attributes[a.key] ?? '';
		if (a.kind === 'height' && value && heightCm(value) == null) throw new UserError('Height: use feet and inches or centimetres.');
		const mine = rows.filter((r) => attributeOf(r)?.key === a.key);
		if (!value) {
			for (const r of mine) remove.run(r.id, personId);
			continue;
		}
		if (mine[0]) {
			if (mine[0].value !== value || mine[0].label !== a.label) update.run(a.type, a.label, value, '', null, null, '', mine[0].note, mine[0].id, personId);
			for (const r of mine.slice(1)) remove.run(r.id, personId);
		} else insert.run(personId, a.type, a.label, value, '', null, null, '', '');
	}

	// life events
	const editable = new Set(rows.filter((r) => !HIDDEN_EVENT_TYPES.has(r.type) && !attributeOf(r)).map((r) => r.id));
	const kept = new Set<number>();
	const known = new Map(EVENT_CHOICES.map((c) => [c.type, c.label]));
	input.events.forEach((e, i) => {
		const prev = e.id != null && editable.has(e.id) ? byId.get(e.id)! : null;
		if (!e.type || !/^_?[A-Z0-9]{3,15}$/.test(e.type) || HIDDEN_EVENT_TYPES.has(e.type)) throw new UserError(`Life event ${i + 1}: choose what kind of event it is.`);
		const label = e.type === 'EVEN' || e.type === 'FACT' ? e.label : prev && prev.type === e.type ? prev.label : (known.get(e.type) ?? EVENT_LABELS[e.type] ?? e.type);
		if (!label) throw new UserError(`Life event ${i + 1}: give the event a name.`);
		if (!e.date && !e.place && !e.value && !e.note) {
			if (prev) return; // emptied: removed below
			return; // a blank new row: ignore
		}
		const date = checkedDate(e.date, prev?.date, label);
		const p = parseDate(date);
		if (prev) {
			kept.add(prev.id);
			update.run(e.type, label, e.value, date, p.iso, p.year, e.place, e.note, prev.id, personId);
		} else insert.run(personId, e.type, label, e.value, date, p.iso, p.year, e.place, e.note);
	});
	for (const id of editable) if (!kept.has(id)) remove.run(id, personId);
}
