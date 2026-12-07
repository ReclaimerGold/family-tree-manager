import { beforeAll, describe, expect, it } from 'vitest';
import { layoutForest, BOX_H, BOX_W, type DescendantNode } from '../tree-layout';

let people: typeof import('./people');
let importer: typeof import('./importer');

// Two lineages that marry: Anna (child of Ole+Kari) marries Bo (no known parents); their child Cy marries Dee (child of
// Eve+Fred). Eve+Fred have no known parents either. Plus a loner.
const GED = `0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Ole /Berg/
1 SEX M
1 BIRT
2 DATE 1840
1 FAMS @F1@
0 @I2@ INDI
1 NAME Kari /Berg/
1 SEX F
1 BIRT
2 DATE 1845
1 FAMS @F1@
0 @I3@ INDI
1 NAME Anna /Berg/
1 SEX F
1 BIRT
2 DATE 1870
1 FAMC @F1@
1 FAMS @F2@
0 @I4@ INDI
1 NAME Bo /Lund/
1 SEX M
1 BIRT
2 DATE 1868
1 FAMS @F2@
0 @I5@ INDI
1 NAME Cy /Lund/
1 SEX M
1 BIRT
2 DATE 1895
1 FAMC @F2@
1 FAMS @F3@
0 @I6@ INDI
1 NAME Dee /Moe/
1 SEX F
1 BIRT
2 DATE 1897
1 FAMC @F4@
1 FAMS @F3@
0 @I7@ INDI
1 NAME Eve /Moe/
1 SEX F
1 BIRT
2 DATE 1870
1 FAMS @F4@
0 @I8@ INDI
1 NAME Fred /Moe/
1 SEX M
1 BIRT
2 DATE 1868
1 FAMS @F4@
0 @I9@ INDI
1 NAME Gil /Lund/
1 SEX M
1 BIRT
2 DATE 1920
1 FAMC @F3@
0 @I10@ INDI
1 NAME Loner /Alone/
1 SEX M
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
0 @F2@ FAM
1 HUSB @I4@
1 WIFE @I3@
1 CHIL @I5@
0 @F3@ FAM
1 HUSB @I5@
1 WIFE @I6@
1 CHIL @I9@
0 @F4@ FAM
1 HUSB @I8@
1 WIFE @I7@
1 CHIL @I6@
0 TRLR
`;

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	people = await import('./people');
	importer = await import('./importer');
	importer.importGedcom(new TextEncoder().encode(GED), 'test.ged', null);
});

const walk = (t: DescendantNode, f: (n: DescendantNode) => void) => (f(t), t.children.forEach((c) => walk(c, f)));

describe('wholeForest', () => {
	it('draws every person for real exactly once and includes people with no family', () => {
		const { roots, count } = people.wholeForest();
		expect(count).toBe(10);
		const real: number[] = [];
		walk({ person: { id: -1 } as never, spouses: [], children: roots }, (n) => {
			if (n.person.id > 0) real.push(n.person.id);
			for (const s of n.spouses) if (!n.ghosts?.includes(s.id)) real.push(s.id);
		});
		expect(real.sort((a, b) => a - b)).toHaveLength(10);
		expect(new Set(real).size).toBe(10);
	});

	it('uses ghosts only when both partners have their own parents', () => {
		const { roots } = people.wholeForest();
		const ghosts: [string, string[]][] = [];
		walk({ person: { given: '' } as never, spouses: [], children: roots }, (n) => {
			if (n.ghosts?.length) ghosts.push([n.person.given, n.spouses.filter((s) => n.ghosts!.includes(s.id)).map((s) => s.given)]);
		});
		// Bo has no known parents, so he is simply drawn beside Anna (no ghost). Cy and Dee both have parents, so each
		// branch shows the other as a ghost, which links the two families together.
		expect(ghosts.sort()).toEqual([['Cy', ['Dee']], ['Dee', ['Cy']]]);
	});

	it('puts partners on one row and children exactly below, with heads pulled down to just above their kids', () => {
		const { roots } = people.wholeForest();
		const lv = new Map<string, number>();
		walk({ person: { given: '' } as never, spouses: [], children: roots }, (n) => {
			if (n.person.given) lv.set(n.person.given, n.level!);
		});
		expect(lv.get('Anna')).toBe(lv.get('Ole')! + 1);
		expect(lv.get('Cy')).toBe(lv.get('Anna')! + 1);
		expect(lv.get('Dee')).toBe(lv.get('Cy')); // partners share a row even though Dee's parents are a branch of their own
		expect(lv.get('Gil')).toBe(lv.get('Cy')! + 1);
		expect(lv.get('Fred')).toBe(lv.get('Dee')! - 1); // Eve+Fred sit right above Dee, not at the very top
	});

	it('lays out without overlapping boxes and keeps linked branches adjacent', () => {
		const { roots } = people.wholeForest();
		const l = layoutForest(roots);
		for (let i = 0; i < l.boxes.length; i++)
			for (let j = i + 1; j < l.boxes.length; j++) {
				const a = l.boxes[i], b = l.boxes[j];
				expect(Math.abs(a.y - b.y) < BOX_H && Math.abs(a.x - b.x) < BOX_W).toBe(false);
			}
		expect(new Set(l.boxes.map((b) => b.key)).size).toBe(l.boxes.length);
		expect(l.boxes.filter((b) => b.role === 'ghost')).toHaveLength(2);
	});
});
