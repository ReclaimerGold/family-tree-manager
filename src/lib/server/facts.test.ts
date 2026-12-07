import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildGedcom, parseGedcom } from '../gedcom';

let people: typeof import('./people');
let facts: typeof import('./facts');
let db: ReturnType<typeof import('./db').getDb>;

const blank = { suffix: '', birth_date: '', birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' };
const add = (extra: Record<string, unknown> = {}) => people.createPerson({ ...blank, given: 'Ann', surname: 'Test', sex: 'F', ...extra } as never);
const ev = (o: Partial<import('../facts').LifeEvent>) => ({ id: null, type: 'RESI', label: '', value: '', date: '', place: '', note: '', ...o });

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	people = await import('./people');
	facts = await import('./facts');
	db = (await import('./db')).getDb();
});
beforeEach(() => {
	for (const t of ['events', 'photo_refs', 'family_children', 'families', 'persons']) db.prepare(`DELETE FROM ${t}`).run();
});

describe('appearance, background and life events', () => {
	it('saves, edits and removes them', () => {
		const id = add();
		facts.saveFacts(id, {
			attributes: { hair: 'Auburn', eyes: 'Green', height: '5 ft 6 in', religion: 'Lutheran' },
			events: [ev({ type: 'RESI', date: 'from 1990 to 1998', place: 'Sioux Falls, SD' }), ev({ type: '_MILT', date: '1944', value: 'US Navy' })]
		});
		let f = facts.factsOf(id);
		expect(f.attributes).toMatchObject({ hair: 'Auburn', eyes: 'Green', height: '5 ft 6 in', religion: 'Lutheran' });
		expect(f.events.map((e) => [e.label, e.date])).toEqual([['Military service', '1944'], ['Residence', 'FROM 1990 TO 1998']]);

		// change one, drop the other, clear an attribute
		const navy = f.events.find((e) => e.type === '_MILT')!;
		facts.saveFacts(id, { attributes: { hair: 'Gray', eyes: 'Green', height: '170 cm' }, events: [{ ...navy, value: 'US Navy, Pacific' }] });
		f = facts.factsOf(id);
		expect(f.attributes).toEqual({ hair: 'Gray', eyes: 'Green', height: '170 cm' });
		expect(f.events).toHaveLength(1);
		expect(f.events[0]).toMatchObject({ id: navy.id, value: 'US Navy, Pacific' });
	});

	it('refuses dates that aren’t real, but keeps an old unreadable one untouched', () => {
		const id = add();
		expect(() => facts.saveFacts(id, { attributes: {}, events: [ev({ date: '31 FEB 1900' })] })).toThrow(/no 31 Feb/);
		expect(() => facts.saveFacts(id, { attributes: {}, events: [ev({ date: '04-06-2019' })] })).toThrow(/two ways/);
		db.prepare(`INSERT INTO events (person_id, type, label, date) VALUES (?, 'RESI', 'Residence', '6 FEB')`).run(id);
		const old = facts.factsOf(id).events[0];
		expect(() => facts.saveFacts(id, { attributes: {}, events: [{ ...old, place: 'Here' }] })).not.toThrow();
	});

	it('checks birth and death dates on people too', () => {
		expect(() => add({ birth_date: '30 FEB 1950' })).toThrow(/no 30 Feb/);
		expect(() => add({ birth_date: '1950', death_date: '1940' })).toThrow(/before the birth/);
		const id = add({ birth_date: 'about 1850' });
		expect(people.getPerson(id)!.birth_date).toBe('ABT 1850');
		db.prepare(`UPDATE persons SET birth_date = '04-06-2019' WHERE id = ?`).run(id);
		expect(() => people.updatePerson(id, { ...blank, given: 'Ann', surname: 'Test', sex: 'F', birth_date: '04-06-2019' } as never)).not.toThrow();
	});

	it('lists people whose dates need checking', () => {
		add({ given: 'Fine', birth_date: '1900' });
		const bad = add({ given: 'Bad' });
		db.prepare(`UPDATE persons SET birth_date = '6 FEB' WHERE id = ?`).run(bad);
		const r = people.searchPersons('', 50, 0, { show: 'dates' });
		expect(r.rows.map((x) => x.given)).toEqual(['Bad']);
	});
});

describe('GEDCOM', () => {
	it('carries hair colour, height and cause of death out and back in', () => {
		const out = buildGedcom(
			[{ id: 1, given: 'Ann', surname: 'Lee', suffix: '', sex: 'F', birth_date: null, birth_place: null, death_date: '1950', death_place: null, deceased: 1, occupation: null, notes: null }],
			[],
			[],
			[
				{ person_id: 1, family_id: null, type: 'DSCR', label: 'Hair color', value: 'Auburn', date: '', place: '', note: '' },
				{ person_id: 1, family_id: null, type: '_HEIG', label: 'Height', value: '5 ft 6 in', date: '', place: '', note: '' },
				{ person_id: 1, family_id: null, type: 'CAUS', label: 'Cause of death', value: 'Influenza', date: '', place: '', note: '' }
			] as never
		);
		expect(out).toContain('1 DSCR Auburn\n2 TYPE Hair color');
		expect(out).toContain('1 DEAT\n2 DATE 1950\n2 CAUS Influenza');
		const p = parseGedcom(out).persons[0];
		expect(p.events.map((e) => [e.type, e.label, e.value])).toEqual(
			expect.arrayContaining([['DSCR', 'Hair color', 'Auburn'], ['_HEIG', 'Height', '5 ft 6 in'], ['CAUS', 'Cause of death', 'Influenza']])
		);
	});
});
