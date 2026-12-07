import { beforeAll, describe, expect, it } from 'vitest';

let sample: typeof import('./sample');
let people: typeof import('./people');
let db: typeof import('./db');
let users: typeof import('./users');

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	db = await import('./db');
	people = await import('./people');
	sample = await import('./sample');
	users = await import('./users');
});

describe('sample family', () => {
	it('loads once, builds a four-generation tree, and removes cleanly', () => {
		expect(sample.isTreeEmpty()).toBe(true);
		const michael = sample.loadSample(null)!;
		expect(michael).toBeGreaterThan(0);
		expect(sample.loadSample(null)).toBeNull(); // idempotent

		expect(people.stats()).toMatchObject({ people: 15, families: 6 });

		// Michael -> Robert -> Harold (3 generations up from Oliver's father, 4 including Oliver)
		const tree = people.ancestorTree(michael, 3)!;
		expect(tree.parents.map((p) => p.person.given)).toEqual(['Robert James', 'Linda']);
		expect(tree.parents[0].parents.map((p) => p.person.given)).toEqual(['Harold', 'Margaret Ann']);

		const kids = people.descendantTree(michael, 2)!;
		expect(kids.children.map((c) => c.person.given)).toEqual(['Oliver', 'Mia']);

		// the matching rule used for registration finds the sample adults and minors
		expect(users.findPersonMatch('Michael', 'Johnson', '1985-05-15')).toBe(michael);
		expect(users.findPersonMatch('Oliver', 'Johnson', '2012-08-12')).not.toBeNull();

		sample.removeSample();
		expect(sample.isTreeEmpty()).toBe(true);
		expect(db.getDb().prepare('SELECT COUNT(*) AS n FROM families').get()).toEqual({ n: 0 });
	});
});
