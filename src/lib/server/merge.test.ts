import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseGedcom } from '../gedcom';

let importer: typeof import('./importer');
let merge: typeof import('./merge');
let db: ReturnType<typeof import('./db').getDb>;

const TREE = `0 HEAD
0 @I1@ INDI
1 NAME Ingrid Mae /Nordby/
1 SEX F
1 BIRT
2 DATE 12 MAR 1935
1 FAMS @F1@
0 @I2@ INDI
1 NAME Robert /Vance/
1 SEX M
1 BIRT
2 DATE 1933
1 FAMS @F1@
0 @I3@ INDI
1 NAME Mary /Vance/
1 SEX F
1 BIRT
2 DATE 1960
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
1 CHIL @I3@
0 TRLR
`;

// The other file: Ingrid (with a nickname and a burial), her parents, her husband (birth date more precise) and a
// daughter recorded with a different birth year.
const OTHER = `0 HEAD
0 @P1@ INDI
1 NAME Ingrid /Nordby/
2 NICK Gigi
1 SEX F
1 BIRT
2 DATE 12 MAR 1935
2 PLAC Fargo, North Dakota
1 BURI
2 DATE 2010
2 PLAC Fargo
1 FAMC @G1@
1 FAMS @G2@
0 @P2@ INDI
1 NAME Harold Lee /Nordby/
1 SEX M
1 BIRT
2 DATE 1905
1 FAMS @G1@
0 @P3@ INDI
1 NAME Astrid Helen /Nordby/
1 SEX F
1 FAMS @G1@
0 @P4@ INDI
1 NAME Robert /Vance/
1 SEX M
1 BIRT
2 DATE 4 JUL 1933
1 FAMS @G2@
0 @P5@ INDI
1 NAME Mary Ann /Vance/
1 SEX F
1 FAMC @G2@
0 @G1@ FAM
1 HUSB @P2@
1 WIFE @P3@
1 CHIL @P1@
1 MARR
2 DATE 1930
0 @G2@ FAM
1 HUSB @P4@
1 WIFE @P1@
1 CHIL @P5@
1 MARR
2 DATE 1955
0 TRLR
`;

const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
const person = (given: string) => db.prepare('SELECT * FROM persons WHERE given = ?').get(given) as Record<string, unknown>;

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	importer = await import('./importer');
	merge = await import('./merge');
	db = (await import('./db')).getDb();
});

beforeEach(() => {
	for (const t of ['events', 'photo_refs', 'family_children', 'families', 'persons', 'imports']) db.prepare(`DELETE FROM ${t}`).run();
	importer.importGedcom(new TextEncoder().encode(TREE), 'tree.ged', null);
});

describe('mergeGedcom', () => {
	it('matches people by name and birth, then through family', () => {
		const { rows } = merge.matchPeople(parseGedcom(OTHER));
		const by = Object.fromEntries(rows.map((r) => [r.xref, r]));
		expect(by['@P1@'].how).toBe('name and birth date');
		expect(by['@P4@'].how).toBe('name and birth year');
		expect(by['@P5@'].how).toBe('family'); // Mary Ann, no birth date, child of matched Robert & Ingrid
		expect(by['@P2@']).toBeUndefined();
	});

	it('previews without changing anything', () => {
		const before = [count('persons'), count('families'), count('family_children'), count('events'), count('imports')];
		const r = merge.mergeGedcom(parseGedcom(OTHER), { filename: 'other.ged', userId: null, dryRun: true });
		expect(r.added.map((a) => a.name)).toEqual(['Harold Lee Nordby', 'Astrid Helen Nordby']);
		expect(r.links).toContain('Ingrid Mae Nordby → child of Harold Lee Nordby & Astrid Helen Nordby');
		expect([count('persons'), count('families'), count('family_children'), count('events'), count('imports')]).toEqual(before);
	});

	it('adds parents, fills blanks and keeps existing values', () => {
		const r = merge.mergeGedcom(parseGedcom(OTHER), { filename: 'other.ged', userId: null });
		expect(count('persons')).toBe(5);
		const ingrid = person('Ingrid Mae');
		expect(ingrid.birth_place).toBe('Fargo, North Dakota');
		expect(ingrid.nickname).toBe('Gigi');
		const parents = db
			.prepare('SELECT p.given FROM family_children c JOIN families f ON f.id = c.family_id JOIN persons p ON p.id IN (f.partner1_id, f.partner2_id) WHERE c.person_id = ? ORDER BY p.given')
			.all(ingrid.id) as { given: string }[];
		expect(parents.map((p) => p.given)).toEqual(['Astrid Helen', 'Harold Lee']);
		expect(person('Robert').birth_date).toBe('4 JUL 1933'); // more precise date replaces a bare year
		expect(person('Mary').given).toBe('Mary'); // name in the tree is kept
		const marr = db.prepare('SELECT marriage_date FROM families WHERE partner1_id = ?').get(person('Robert').id) as { marriage_date: string };
		expect(marr.marriage_date).toBe('1955');
		expect(count('family_children')).toBe(2); // Mary not linked twice
		expect(r.events).toBeGreaterThan(0);
		expect((db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'BURI'").get() as { n: number }).n).toBe(1);
	});

	it('is idempotent: merging the same file again adds nothing', () => {
		merge.mergeGedcom(parseGedcom(OTHER), { filename: 'other.ged', userId: null });
		const before = [count('persons'), count('families'), count('family_children'), count('events')];
		const r = merge.mergeGedcom(parseGedcom(OTHER), { filename: 'other.ged', userId: null });
		expect(r.added).toHaveLength(0);
		expect(r.links).toHaveLength(0);
		expect([count('persons'), count('families'), count('family_children'), count('events')]).toEqual(before);
	});

	it('reports conflicting dates and parents instead of overwriting', () => {
		const clash = OTHER.replace('2 DATE 12 MAR 1935\n2 PLAC Fargo', '2 DATE 13 MAR 1935\n2 PLAC Fargo').replace(
			'1 NAME Mary Ann /Vance/\n1 SEX F',
			'1 NAME Mary Ann /Vance/\n1 SEX F\n1 BIRT\n2 DATE 1960'
		);
		// Mary already has parents (Robert & Ingrid) — a file that gives her other parents must not add a second set
		const other = clash.replace('0 @G2@ FAM\n1 HUSB @P4@\n1 WIFE @P1@', '0 @G2@ FAM\n1 HUSB @P2@');
		const r = merge.mergeGedcom(parseGedcom(other), { filename: 'x.ged', userId: null });
		expect(r.conflicts.some((c) => c.startsWith('Ingrid Mae Nordby: born 12 MAR 1935 in the tree, 13 MAR 1935'))).toBe(true);
		expect(r.conflicts.some((c) => c.startsWith('Mary Vance already has parents'))).toBe(true);
		expect(person('Ingrid Mae').birth_date).toBe('12 MAR 1935');
	});

	it('can be told a match is wrong', () => {
		const r = merge.mergeGedcom(parseGedcom(OTHER), { filename: 'x.ged', userId: null, dryRun: true, exclude: new Set(['@P4@']) });
		expect(r.added.map((a) => a.xref)).toContain('@P4@');
	});
});

describe('matching through family', () => {
	it('accepts spelling variants and unnamed relatives, and prefers exact names', () => {
		db.prepare('DELETE FROM family_children').run();
		for (const t of ['events', 'photo_refs', 'families', 'persons', 'imports']) db.prepare(`DELETE FROM ${t}`).run();
		const tree = `0 HEAD
0 @I1@ INDI
1 NAME Nicholas /Vance/
1 SEX M
1 FAMS @F1@
0 @I2@ INDI
1 NAME /Unknown/
1 SEX F
1 FAMS @F1@
0 @I3@ INDI
1 NAME Henry John /Vance/
1 SEX M
1 BIRT
2 DATE 1 MAY 1871
1 FAMC @F1@
0 @I4@ INDI
1 NAME Mary /Vance/
1 FAMC @F1@
0 @I5@ INDI
1 NAME Mary 2 /Vance/
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I4@
1 CHIL @I5@
0 TRLR
`;
		importer.importGedcom(new TextEncoder().encode(tree), 't.ged', null);
		const file = tree.replace('Nicholas /Vance/', 'Nickolas /Vance/');
		const r = merge.mergeGedcom(parseGedcom(file), { filename: 'f.ged', userId: null });
		expect(r.added).toEqual([]);
		expect(r.conflicts).toEqual([]);
		expect(r.matched).toHaveLength(5);
		expect(count('persons')).toBe(5);
	});
});

describe('a family the tree has with one parent missing', () => {
	it('adds the missing parent to it, whichever partner is missing', () => {
		for (const t of ['events', 'photo_refs', 'family_children', 'families', 'persons', 'imports']) db.prepare(`DELETE FROM ${t}`).run();
		importer.importGedcom(new TextEncoder().encode(TREE), 'tree.ged', null);
		// Robert (the HUSB, partner1) is unlinked from the family; the file still has him
		db.prepare("UPDATE families SET partner1_id = NULL WHERE partner1_id = (SELECT id FROM persons WHERE given = 'Robert')").run();
		const r = merge.mergeGedcom(parseGedcom(TREE), { filename: 'tree.ged', userId: null });
		expect(r.conflicts).toEqual([]);
		expect(count('families')).toBe(1);
		expect(r.links).toEqual(['Robert Vance is now recorded as Ingrid Mae Nordby’s partner']);
	});
});

describe('a couple recorded twice', () => {
	it('is merged into one family, keeping the children', async () => {
		const people = await import('./people');
		for (const t of ['events', 'photo_refs', 'family_children', 'families', 'persons', 'imports']) db.prepare(`DELETE FROM ${t}`).run();
		importer.importGedcom(new TextEncoder().encode(TREE), 'tree.ged', null);
		const id = (given: string) => person(given).id as number;
		// What happened on the live site: a child with one parent, the parent's spouse added, then added as the child's parent
		const kid = people.createPerson({ given: 'Matt', surname: 'O', suffix: '', sex: 'M', birth_date: '', birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' } as never);
		people.addChild(id('Mary'), kid, null);
		const spouse = people.createPerson({ given: 'Tom', surname: 'G', suffix: '', sex: 'M', birth_date: '', birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' } as never);
		people.addSpouse(id('Mary'), spouse);
		people.addParent(kid, spouse);
		const fams = db.prepare('SELECT id FROM families WHERE ? IN (partner1_id, partner2_id)').all(id('Mary'));
		expect(fams).toHaveLength(1);
		expect(people.partnerFamilies(id('Mary'))[0].children.map((c) => c.id)).toEqual([kid]);
		// and old duplicates are repaired
		db.prepare('INSERT INTO families (partner1_id, partner2_id, marriage_date) VALUES (?, ?, ?)').run(spouse, id('Mary'), '2020');
		expect(people.mergeDuplicateCouples()).toBe(1);
		const f = people.partnerFamilies(id('Mary'));
		expect(f).toHaveLength(1);
		expect(f[0].marriage_date).toBe('2020');
	});
});
