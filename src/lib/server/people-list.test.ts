import { beforeAll, describe, expect, it } from 'vitest';
import { ageText } from '../people-format';

let people: typeof import('./people');

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	people = await import('./people');
	(await import('./sample')).loadSample(null);
});

const names = (r: { rows: { given: string }[] }) => r.rows.map((p) => p.given);

describe('people list: sorting and filters', () => {
	it('sorts by last name then first name by default', () => {
		const r = people.searchPersons('');
		expect(r.total).toBe(15);
		const surnames = r.rows.map((p) => p.surname.toLowerCase());
		expect(surnames).toEqual([...surnames].sort());
		expect(r.rows[0].surname).toBe('Carter');
	});

	it('sorts oldest and youngest first by birth date', () => {
		expect(names(people.searchPersons('', 3, 0, { sort: 'oldest' }))).toEqual(['Harold', 'Walter', 'Dorothy']);
		expect(names(people.searchPersons('', 3, 0, { sort: 'youngest' }))).toEqual(['Noah', 'Mia', 'Oliver']);
	});

	it('sorts by first name and by recently added', () => {
		expect(people.searchPersons('', 1, 0, { sort: 'first' }).rows[0].given).toBe('Daniel');
		expect(people.searchPersons('', 1, 0, { sort: 'added' }).rows[0].given).toBe('Noah');
	});

	it('puts people with unknown birth dates last when sorting by age', () => {
		const id = people.createPerson({ given: 'Nobody', surname: 'Known', suffix: '', sex: 'U', birth_date: '', birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' });
		expect(people.searchPersons('', 100, 0, { sort: 'oldest' }).rows.at(-1)!.id).toBe(id);
		expect(people.searchPersons('', 100, 0, { sort: 'youngest' }).rows.at(-1)!.id).toBe(id);
		people.deletePerson(id);
	});

	it('filters living, deceased and under 18, and combines with search', () => {
		expect(people.searchPersons('', 50, 0, { show: 'deceased' }).total).toBe(4);
		expect(people.searchPersons('', 50, 0, { show: 'living' }).total).toBe(11);
		const minors = names(people.searchPersons('', 50, 0, { show: 'minors', sort: 'oldest' }));
		expect(minors).toEqual(expect.arrayContaining(['Mia', 'Noah']));
		expect(minors).not.toContain('Harold');
		expect(minors).not.toContain('Michael Robert');
		expect(people.searchPersons('harold', 50, 0, { show: 'living' }).total).toBe(0);
	});

	it('treats LIKE wildcards in the search literally', () => {
		expect(people.searchPersons('%').total).toBe(0);
	});
});

describe('ageText', () => {
	const base = { id: 1, given: 'A', surname: 'B', suffix: '', sex: 'U' as const, birth_date: null, death_date: null, birth_place: null, occupation: null };
	const today = new Date(Date.UTC(2026, 11, 5));
	it('computes exact ages', () => {
		expect(ageText({ ...base, birth_iso: '1985-05-15', birth_year: 1985, death_iso: null, death_year: null, deceased: 0 }, today)).toBe('Age 41');
		expect(ageText({ ...base, birth_iso: '1930-03-12', birth_year: 1930, death_iso: '1999-11-03', death_year: 1999, deceased: 1 }, today)).toBe('Died aged 69');
	});
	it('is approximate with only years, and blank when unknown', () => {
		expect(ageText({ ...base, birth_iso: null, birth_year: 1950, death_iso: null, death_year: null, deceased: 0 }, today)).toBe('Age ~76');
		expect(ageText({ ...base, birth_iso: null, birth_year: null, death_iso: null, death_year: null, deceased: 0 }, today)).toBe('');
	});
});
