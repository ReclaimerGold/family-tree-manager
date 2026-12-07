import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseGedcom } from '../gedcom';
import { buildKin, phrase, relate } from '../kinship';
import { layoutForest, layoutTree } from '../tree-layout';

let people: typeof import('./people');
let merge: typeof import('./merge');
let db: ReturnType<typeof import('./db').getDb>;

const blank = { suffix: '', birth_date: '', birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' };
const add = (given: string, sex: 'M' | 'F') => people.createPerson({ ...blank, given, surname: 'Test', sex } as never);
const rels = (child: number) =>
	db
		.prepare('SELECT f.partner1_id AS a, f.partner2_id AS b, c.rel1, c.rel2 FROM family_children c JOIN families f ON f.id = c.family_id WHERE c.person_id = ? ORDER BY f.id')
		.all(child) as { a: number | null; b: number | null; rel1: string; rel2: string }[];

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	people = await import('./people');
	merge = await import('./merge');
	db = (await import('./db')).getDb();
});
beforeEach(() => {
	for (const t of ['events', 'photo_refs', 'family_children', 'families', 'persons', 'imports']) db.prepare(`DELETE FROM ${t}`).run();
});

describe('adding step-parents and adoptive parents', () => {
	it('puts a step-parent with the parent they married, and names everyone', () => {
		const mum = add('Mum', 'F');
		const dad = add('Dad', 'M');
		const kid = add('Kid', 'F');
		const step = add('Stepdad', 'M');
		people.addParent(kid, mum);
		people.addParent(kid, dad);
		people.addSpouse(mum, step);
		people.addParent(kid, step, 'step', mum);
		const r = rels(kid);
		expect(r).toHaveLength(2);
		// birth family, then mum + stepdad's family with the child as mum's birth child and stepdad's stepchild
		expect(r[1]).toMatchObject({ a: mum, b: step, rel1: 'birth', rel2: 'step' });
		expect(db.prepare('SELECT COUNT(*) n FROM families WHERE ? IN (partner1_id, partner2_id) AND ? IN (partner1_id, partner2_id)').get(mum, step)).toEqual({ n: 1 });

		const kin = buildKin(people.familyLinks());
		const sexOf = (id: number) => (id === mum || id === kid ? 'F' : 'M') as 'F' | 'M';
		expect(phrase(relate(kin, kid, step, sexOf)!)).toBe('Your stepfather');
		expect(phrase(relate(kin, kid, dad, sexOf)!)).toBe('Your father');
		expect(phrase(relate(kin, step, kid, sexOf)!)).toBe('Your stepdaughter');
	});

	it('records a step-parent adoption without touching the birth parent', () => {
		const mum = add('Mum', 'F');
		const kid = add('Kid', 'M');
		const step = add('Stepdad', 'M');
		people.addParent(kid, mum);
		people.addParent(kid, step, 'adopted', mum); // fills the free slot in mum's family
		expect(rels(kid)).toEqual([{ a: mum, b: step, rel1: 'birth', rel2: 'adopted' }]);
	});

	it('keeps adoptive parents in their own family and allows only one set of birth parents', () => {
		const [m, d, am, ad, x] = [add('M', 'F'), add('D', 'M'), add('AM', 'F'), add('AD', 'M'), add('X', 'M')];
		const kid = add('Kid', 'F');
		people.addParent(kid, m);
		people.addParent(kid, d);
		people.addParent(kid, am, 'adopted');
		people.addParent(kid, ad, 'adopted');
		expect(rels(kid).map((r) => [r.rel1, r.rel2])).toEqual([['birth', 'birth'], ['adopted', 'adopted']]);
		expect(() => people.addParent(kid, x)).toThrow(/two birth parents/);
	});

	it('adds a stepchild through the partner, and links can be changed later', () => {
		const me = add('Me', 'M');
		const wife = add('Wife', 'F');
		const kid = add('Kid', 'M');
		people.addSpouse(me, wife);
		people.addChild(me, kid, wife, 'step');
		const [fam] = rels(kid);
		expect(fam.a === me ? [fam.rel1, fam.rel2] : [fam.rel2, fam.rel1]).toEqual(['step', 'birth']);
		const famId = (db.prepare('SELECT family_id FROM family_children WHERE person_id = ?').get(kid) as { family_id: number }).family_id;
		people.setChildLink(famId, kid, me, 'adopted');
		const [after] = rels(kid);
		expect(after.a === me ? after.rel1 : after.rel2).toBe('adopted');
	});
});

describe('drawing', () => {
	it('shows step-parents in the family view without their ancestors, with dotted lines', () => {
		const mum = add('Mum', 'F');
		const kid = add('Kid', 'F');
		const step = add('Stepdad', 'M');
		const stepGran = add('StepGran', 'F');
		people.addParent(kid, mum);
		people.addSpouse(mum, step);
		people.addParent(kid, step, 'step', mum);
		people.addParent(step, stepGran);
		const anc = people.ancestorTree(kid, 3)!;
		expect(anc.parents.map((p) => p.person.given).sort()).toEqual(['Mum', 'Stepdad']);
		const stepNode = anc.parents.find((p) => p.person.id === step)!;
		expect(stepNode.link).toBe('step');
		expect(stepNode.parents).toEqual([]); // StepGran isn't Kid's grandmother
		const layout = layoutTree(anc, people.descendantTree(kid, 1)!);
		expect(layout.lines.some((l) => l.link === 'step')).toBe(true);
	});

	it('draws a child once in the whole tree, with a stand-in under their other family', () => {
		const [m, d, am, ad] = [add('M', 'F'), add('D', 'M'), add('AM', 'F'), add('AD', 'M')];
		const kid = add('Kid', 'F');
		people.addParent(kid, m);
		people.addParent(kid, d);
		people.addParent(kid, am, 'adopted');
		people.addParent(kid, ad, 'adopted');
		const { roots } = people.wholeForest();
		const nodes: { id: number; stub: boolean; link?: string }[] = [];
		const walk = (n: (typeof roots)[number]) => (nodes.push({ id: n.person.id, stub: !!n.stub, link: n.link }), n.children.forEach(walk));
		roots.forEach(walk);
		const kids = nodes.filter((n) => n.id === kid);
		expect(kids).toHaveLength(2);
		// drawn for real with the adoptive parents (dashed line), a stand-in under the birth parents
		expect(kids.find((n) => !n.stub)!.link).toBe('adopted');
		expect(kids.find((n) => n.stub)!.link).toBeUndefined();
		const layout = layoutForest(roots);
		expect(layout.boxes.filter((b) => b.person.id === kid).map((b) => b.role).sort()).toEqual(['descendant', 'ghost']);
		expect(layout.lines.some((l) => l.link === 'adopted')).toBe(true);
	});
});

describe('merging adoption from a file', () => {
	const TREE = `0 HEAD
0 @I1@ INDI
1 NAME Kid /Lee/
1 SEX F
1 BIRT
2 DATE 1 JAN 1990
1 FAMC @F1@
0 @I2@ INDI
1 NAME Mum /Lee/
1 SEX F
1 BIRT
2 DATE 1 JAN 1960
1 FAMS @F1@
0 @F1@ FAM
1 WIFE @I2@
1 CHIL @I1@
0 TRLR
`;
	it('adds adoptive parents next to birth parents, and refuses a second set of birth parents', async () => {
		const importer = await import('./importer');
		importer.importGedcom(new TextEncoder().encode(TREE), 't.ged', null);
		const file = TREE.replace('0 TRLR', `0 @I3@ INDI
1 NAME Ada /Ray/
1 SEX F
1 FAMS @F2@
0 @I4@ INDI
1 NAME Bea /Ray/
1 SEX F
1 FAMS @F3@
0 @F2@ FAM
1 WIFE @I3@
1 CHIL @I1@
2 _MREL Adopted
0 @F3@ FAM
1 WIFE @I4@
1 CHIL @I1@
0 TRLR`);
		const r = merge.mergeGedcom(parseGedcom(file), { filename: 'f.ged', userId: null });
		expect(r.links).toContain('Kid Lee → adopted child of Ada Ray');
		expect(r.conflicts.some((c) => c.startsWith('Kid Lee already has parents'))).toBe(true); // Bea as a second birth mother
		const kid = (db.prepare("SELECT id FROM persons WHERE given = 'Kid'").get() as { id: number }).id;
		expect(rels(kid).map((x) => [x.rel1, x.rel2])).toEqual([['birth', 'birth'], ['adopted', 'birth']]); // Ada is the family's only (first) parent
	});
});

describe('couple status', () => {
	const statusOf = (a: number, b: number) =>
		(db.prepare('SELECT status, divorced FROM families WHERE (partner1_id = ? AND partner2_id = ?) OR (partner1_id = ? AND partner2_id = ?)').get(a, b, b, a) as { status: string; divorced: number }).status;

	it('records unmarried partners raising a child, and names them', () => {
		const dad = add('Dad', 'M');
		const partner = add('Partner', 'M');
		const kid = add('Kid', 'M');
		people.addParent(kid, dad);
		people.addParent(kid, partner, 'step', dad, 'partners');
		expect(statusOf(dad, partner)).toBe('partners');
		const kin = buildKin(people.familyLinks());
		const sex = (id: number) => (id === kid || id === dad || id === partner ? 'M' : 'U') as 'M';
		expect(phrase(relate(kin, partner, kid, sex)!)).toBe('Your stepson');
		expect(phrase(relate(kin, partner, dad, sex)!)).toBe('Your partner');
		expect(phrase(relate(kin, kid, partner, sex)!)).toBe('Your stepfather');
	});

	it('changes status, keeping the divorced flag in step, and leaves an existing couple alone when adding a parent', () => {
		const a = add('A', 'F');
		const b = add('B', 'M');
		people.addSpouse(a, b, '1990', 'Here', 'married');
		const fam = (db.prepare('SELECT id FROM families').get() as { id: number }).id;
		people.setCoupleStatus(fam, 'divorced');
		expect(db.prepare('SELECT status, divorced FROM families WHERE id = ?').get(fam)).toEqual({ status: 'divorced', divorced: 1 });
		people.setCoupleStatus(fam, 'partners');
		expect(db.prepare('SELECT status, divorced FROM families WHERE id = ?').get(fam)).toEqual({ status: 'partners', divorced: 0 });
		const kid = add('Kid', 'F');
		people.addParent(kid, a);
		people.addParent(kid, b, 'step', a, 'married');
		expect(statusOf(a, b)).toBe('partners');
	});

	it('drops marriage details for couples who are not married', () => {
		const a = add('A', 'F');
		const b = add('B', 'M');
		people.addSpouse(a, b, '1990', 'Here', 'partners');
		expect(db.prepare('SELECT marriage_date, marriage_place, status FROM families').get()).toEqual({ marriage_date: null, marriage_place: null, status: 'partners' });
	});

	it('takes the status from a merged file unless a marriage is recorded', () => {
		const a = people.createPerson({ ...blank, given: 'Ann', surname: 'Test', sex: 'F', birth_date: '3 Mar 1970' } as never);
		const b = people.createPerson({ ...blank, given: 'Bob', surname: 'Test', sex: 'M', birth_date: '4 Apr 1968' } as never);
		people.addSpouse(a, b);
		const ged = `0 HEAD\n0 @I1@ INDI\n1 NAME Ann /Test/\n1 SEX F\n1 BIRT\n2 DATE 3 MAR 1970\n0 @I2@ INDI\n1 NAME Bob /Test/\n1 SEX M\n1 BIRT\n2 DATE 4 APR 1968\n0 @F1@ FAM\n1 HUSB @I2@\n1 WIFE @I1@\n1 _STAT Never Married\n0 TRLR\n`;
		const r = merge.mergeGedcom(parseGedcom(ged), { filename: 'x.ged', userId: null });
		expect(r.matched).toHaveLength(2);
		expect(statusOf(a, b)).toBe('partners');
	});
});
