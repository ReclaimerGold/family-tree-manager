import { describe, expect, it } from 'vitest';
import { BOX_H, BOX_W, layoutForest, layoutTree, type AncestorNode, type DescendantNode } from './tree-layout';

const p = (id: number) => ({ id, given: `P${id}`, surname: 'X', suffix: '', sex: 'U' as const, birth_date: null, birth_year: null, death_date: null, death_year: null, deceased: 0 });
const anc = (id: number, ...parents: AncestorNode[]): AncestorNode => ({ person: p(id), parents });
const desc = (id: number, spouses: number[] = [], ...children: DescendantNode[]): DescendantNode => ({ person: p(id), spouses: spouses.map(p), children });

function overlaps(boxes: { x: number; y: number }[]) {
	for (let i = 0; i < boxes.length; i++)
		for (let j = i + 1; j < boxes.length; j++) {
			const a = boxes[i], b = boxes[j];
			if (Math.abs(a.y - b.y) < BOX_H && Math.abs(a.x - b.x) < BOX_W) return true;
		}
	return false;
}

describe('layoutTree', () => {
	it('lays out a lone person', () => {
		const l = layoutTree(null, desc(1));
		expect(l.boxes).toHaveLength(1);
		expect(l.width).toBe(BOX_W);
	});

	it('never overlaps boxes in a wide family with spouses and uneven branches', () => {
		const d = desc(1, [2, 3], desc(4, [5], desc(6), desc(7), desc(8), desc(9)), desc(10), desc(11, [12], desc(13, [14], desc(15), desc(16))));
		const a = anc(1, anc(100, anc(200), anc(201, anc(300), anc(301))), anc(101, anc(202)));
		const l = layoutTree(a, d);
		expect(overlaps(l.boxes)).toBe(false);
		// every person appears exactly once
		const ids = l.boxes.map((b) => b.person.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('puts ancestors above and descendants below the focus, and centres the focus under its parents', () => {
		const l = layoutTree(anc(1, anc(2), anc(3)), desc(1, [], desc(4)));
		const by = (id: number) => l.boxes.find((b) => b.person.id === id)!;
		expect(by(2).y).toBeLessThan(by(1).y);
		expect(by(4).y).toBeGreaterThan(by(1).y);
		expect(by(1).x + BOX_W / 2).toBeCloseTo((by(2).x + by(3).x + BOX_W) / 2);
		expect(by(1).role).toBe('focus');
	});

	it('centres a couple over their children', () => {
		const l = layoutTree(null, desc(1, [2], desc(3), desc(4), desc(5)));
		const by = (id: number) => l.boxes.find((b) => b.person.id === id)!;
		const coupleMid = (by(1).x + by(2).x + BOX_W) / 2;
		const kidsMid = (by(3).x + by(5).x + BOX_W) / 2;
		expect(coupleMid).toBeCloseTo(kidsMid);
	});
});

describe('connectors', () => {
	it('starts each child line at the right couple when someone has two partners', () => {
		// 1 had child 4 with partner 2, and child 5 with partner 3
		const kid = (id: number, parents: number[]): DescendantNode => ({ ...desc(id), parents });
		const l = layoutTree(null, { ...desc(1, [2, 3]), children: [kid(4, [1, 2]), kid(5, [1, 3])] });
		const by = (id: number) => l.boxes.find((b) => b.person.id === id)!;
		// second partner sits on the left, so neither child's line has to cross the other couple
		expect(by(3).x).toBeLessThan(by(1).x);
		expect(by(2).x).toBeGreaterThan(by(1).x);
		const stemOf = (child: number) => l.lines.find((ln) => ln.kind === 'descent' && ln.ids.includes(child) && ln.pts.length === 2)!;
		expect(stemOf(5).pts[0][0]).toBeCloseTo((by(3).x + BOX_W + by(1).x) / 2);
		expect(stemOf(4).pts[0][0]).toBeCloseTo((by(1).x + BOX_W + by(2).x) / 2);
		// and the child of the left-hand couple is placed on the left
		expect(by(5).x).toBeLessThan(by(4).x);
	});

	it('tags every line with the people it joins', () => {
		const l = layoutTree(anc(1, anc(2), anc(3)), desc(1, [9], desc(4)));
		expect(l.lines.some((ln) => ln.kind === 'couple' && ln.ids.includes(1) && ln.ids.includes(9))).toBe(true);
		expect(l.lines.some((ln) => ln.kind === 'descent' && ln.ids.includes(1) && ln.ids.includes(4))).toBe(true);
		expect(l.lines.some((ln) => ln.kind === 'descent' && ln.ids.includes(1) && ln.ids.includes(2))).toBe(true);
	});
});

describe('big families', () => {
	it('stacks childless children in columns so wide families stay readable', () => {
		const kids = Array.from({ length: 16 }, (_, i) => desc(100 + i));
		const l = layoutTree(null, { ...desc(1, [2]), children: [desc(50, [], desc(51)), ...kids] });
		expect(overlaps(l.boxes)).toBe(false);
		// 16 leaves in 3 columns of ≤ 6, plus one ordinary branch: far narrower than 17 boxes in a row
		expect(l.width).toBeLessThan(6 * BOX_W);
		const xs = new Set(l.boxes.filter((b) => b.person.id >= 100).map((b) => b.x));
		expect(xs.size).toBe(3);
		// every stacked child still has a line to its parents
		for (const k of kids) expect(l.lines.some((ln) => ln.kind === 'descent' && ln.ids.includes(1) && ln.ids.includes(k.person.id))).toBe(true);
	});
});

describe('branch names', () => {
	it('tells apart two branches with the same surname by who they start with', () => {
		const p = (id: number, given: string, surname: string) => ({ id, given, surname, suffix: '', sex: 'M' as const, birth_date: null, birth_year: null, death_date: null, death_year: null, deceased: 0 });
		const tree = (id: number, given: string) => ({ person: p(id, given, 'Nordby'), spouses: [], children: [{ person: p(id + 1, 'Kid', 'Nordby'), spouses: [], children: [] }] });
		const { groups } = layoutForest([tree(1, 'Austin'), tree(10, 'Olaf Johan'), { person: p(20, 'Ann', 'Berg'), spouses: [], children: [] }]);
		expect(groups.map((g) => g.label)).toEqual(['Nordby (Austin)', 'Nordby (Olaf)', 'Berg']);
	});
});
