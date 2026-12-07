import { describe, expect, it } from 'vitest';
import { buildKin } from './kinship.ts';
import {
	MIN_READABLE,
	bySurname,
	cutsAlong,
	PX_PER_IN,
	defaultParts,
	estimatePages,
	familyIds,
	fitScale,
	MAX_SCALE,
	optionsQuery,
	pageBox,
	readOptions,
	tileChart,
	treeIds,
	wrapWords
} from './print.ts';
import type { AncestorNode, DescendantNode } from './tree-layout.ts';
import type { PersonSummary } from './people-format.ts';

const P = (id: number): PersonSummary => ({ id, given: `P${id}`, surname: 'X', suffix: '', sex: 'U', birth_date: null, birth_year: null, death_date: null, death_year: null, deceased: 0 });

describe('options in the address', () => {
	it('reads defaults and clamps bad values', () => {
		const o = readOptions(new URLSearchParams('person=abc&scope=nope&up=99&down=-3&paper=a5&orient=sideways'));
		expect(o).toEqual({ person: null, scope: 'tree', up: 8, down: 1, include: null, paper: 'letter', orient: 'portrait', split: true });
	});

	it('keeps only known parts, in a fixed order', () => {
		const o = readOptions(new URLSearchParams('include=memories,bogus,chart'));
		expect(o.include).toEqual(['chart', 'memories']);
		expect(readOptions(new URLSearchParams('include=')).include).toEqual([]);
	});

	it('round-trips through the query string', () => {
		const o = { person: 109, scope: 'tree' as const, up: 3, down: 2, include: ['profiles' as const, 'chart' as const], paper: 'a4' as const, orient: 'landscape' as const, split: true };
		const back = readOptions(new URLSearchParams(optionsQuery(o)));
		expect(back).toEqual({ ...o, include: ['chart', 'profiles'] });
	});

	it('only writes the generations a scope uses', () => {
		const q = optionsQuery({ person: 1, scope: 'person', up: 3, down: 2, include: [], paper: 'letter', orient: 'portrait', split: false });
		expect(q).not.toContain('up=');
		expect(q).not.toContain('down=');
		expect(q).toContain('split=0');
		expect(optionsQuery({ person: 1, scope: 'person', up: 3, down: 2, include: [], paper: 'letter', orient: 'portrait', split: true })).not.toContain('split');
	});

	it('suggests the directory rather than profiles for big selections', () => {
		expect(defaultParts('person', 1)).toContain('profiles');
		expect(defaultParts('everyone', 375)).toEqual(['cover', 'directory']);
		expect(defaultParts('tree', 12)).toContain('profiles');
		expect(defaultParts('tree', 80)).not.toContain('profiles');
	});
});

describe('who is included', () => {
	it('lists a tree in reading order: the person, ancestors by generation, then descendants', () => {
		const anc: AncestorNode = {
			person: P(1),
			parents: [
				{ person: P(2), parents: [{ person: P(4), parents: [] }] },
				{ person: P(3), parents: [] }
			]
		};
		const desc: DescendantNode = {
			person: P(1),
			spouses: [P(5)],
			children: [{ person: P(6), spouses: [P(7)], children: [{ person: P(8), spouses: [], children: [] }] }]
		};
		expect(treeIds(anc, desc)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(treeIds(anc, null)).toEqual([1, 2, 3, 4]);
		expect(treeIds(null, desc)).toEqual([1, 5, 6, 7, 8]);
	});

	it('never lists anyone twice (cousins who married, a person drawn twice)', () => {
		const desc: DescendantNode = {
			person: P(1),
			spouses: [P(2)],
			children: [
				{ person: P(3), spouses: [P(4)], children: [] },
				{ person: P(4), spouses: [P(3)], children: [] }
			]
		};
		expect(treeIds(null, desc)).toEqual([1, 2, 3, 4]);
	});

	it('finds immediate family: parents, partners, children and siblings', () => {
		// 1+2 → 3, 4 ; 3+5 → 6 ; 2+7 → 8 (a half-sibling of 3)
		const kin = buildKin([
			[[1, 2], [3, 4]],
			[[3, 5], [6]],
			[[2, 7], [8]]
		]);
		expect(familyIds(kin, 3).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 8]);
		expect(familyIds(kin, 3)[0]).toBe(3);
		expect(familyIds(kin, 99)).toEqual([99]);
	});
});

describe('paper', () => {
	it('knows Letter and A4 in both directions', () => {
		const l = pageBox('letter', 'portrait');
		expect(l.width).toBe(8.5 * PX_PER_IN);
		expect(l.height).toBe(11 * PX_PER_IN);
		expect(l.contentWidth).toBe(7.5 * PX_PER_IN);
		expect(l.css).toBe('letter portrait');
		const a = pageBox('a4', 'landscape');
		expect(a.width).toBeCloseTo((297 / 25.4) * PX_PER_IN);
		expect(a.height).toBeCloseTo((210 / 25.4) * PX_PER_IN);
		expect(a.css).toBe('A4 landscape');
	});
});

describe('fitting a chart', () => {
	it('shrinks to the tighter side and caps growth', () => {
		expect(fitScale(2000, 500, 1000, 1000)).toBe(0.5);
		expect(fitScale(500, 4000, 1000, 1000)).toBe(0.25);
		expect(fitScale(100, 100, 1000, 1000)).toBe(MAX_SCALE);
		expect(fitScale(100, 100, 1000, 1000, 1)).toBe(1);
	});

	it('uses one page when the chart is readable on it', () => {
		const t = tileChart({ x: 0, y: 0, width: 1200, height: 800 }, 700, 800);
		expect(t.tiles).toHaveLength(1);
		expect(t.scale).toBeCloseTo(700 / 1200);
	});

	it('spreads a wide chart over the fewest readable pages', () => {
		// 4000 wide: needs scale 0.5, so 2000px of paper across, i.e. 3 pages of 700
		const t = tileChart({ x: -100, y: -50, width: 4000, height: 600 }, 700, 900);
		expect(t.scale).toBeGreaterThanOrEqual(MIN_READABLE);
		expect(t.cols * t.rows).toBe(3);
		expect(t.rows).toBe(1);
		// the pages cover the whole drawing
		const left = Math.min(...t.tiles.map((x) => x.x));
		const right = Math.max(...t.tiles.map((x) => x.x + x.width));
		expect(left).toBeLessThanOrEqual(-100);
		expect(right).toBeGreaterThanOrEqual(3900);
	});

	it('leaves out pages with nothing on them', () => {
		// an L-shaped drawing: the bottom-right page would be empty
		const boxes = [
			{ x: 0, y: 0, width: 100, height: 50 },
			{ x: 1900, y: 0, width: 100, height: 50 },
			{ x: 0, y: 1900, width: 100, height: 50 }
		];
		const t = tileChart({ x: 0, y: 0, width: 2000, height: 2000 }, 600, 600, { boxes, minScale: 0.5 });
		expect(t.cols * t.rows).toBe(4);
		expect(t.tiles).toHaveLength(3);
	});

	it('moves page cuts into the gaps between boxes', () => {
		// pages 100 wide from 0: the first cut at 100 would split the box at 90–150, so the second page starts before it
		expect(cutsAlong(0, 300, 100, [[90, 150], [200, 260]])).toEqual([0, 82, 182, 282]);
		// a cut that falls between boxes stays put
		expect(cutsAlong(0, 200, 100, [[10, 60], [120, 170]])).toEqual([0, 100]);
		// no clear gap (boxes in two rows overlap every candidate): pages overlap by a box width instead
		expect(cutsAlong(0, 450, 200, [[150, 210], [100, 160], [60, 120]])).toEqual([0, 132, 332]);
		// a box wider than half a page is cut rather than stalling
		expect(cutsAlong(0, 250, 100, [[20, 240]])).toEqual([0, 100, 200]);
	});

	it('prints every box whole on some page when splitting', () => {
		const boxes = Array.from({ length: 12 }, (_, i) => ({ x: i * 190, y: 0, width: 168, height: 64 }));
		const bounds = { x: -24, y: -24, width: 11 * 190 + 168 + 48, height: 112 };
		const t = tileChart(bounds, 700, 900, { boxes });
		for (const b of boxes) expect(t.tiles.some((p) => b.x >= p.x && b.x + b.width <= p.x + p.width)).toBe(true);
	});

	it('gives up gracefully on enormous charts', () => {
		const t = tileChart({ x: 0, y: 0, width: 100000, height: 3000 }, 700, 900, { maxPages: 12 });
		expect(t.cols * t.rows).toBeLessThanOrEqual(12);
		expect(t.tiles.length).toBeGreaterThan(0);
		expect(t.scale).toBeLessThan(MIN_READABLE);
	});
});

describe('estimating pages', () => {
	it('adds up the parts', () => {
		const e = estimatePages({ include: ['cover', 'chart', 'directory', 'profiles'], people: 40, chartPages: 2, contentHeight: 912 });
		expect(e.cover).toBe(1);
		expect(e.chart).toBe(2);
		expect(e.directory).toBe(2);
		expect(e.profiles).toBe(40);
		expect(e.total).toBe(45);
		expect(estimatePages({ include: [], people: 40, chartPages: 2, contentHeight: 912 }).total).toBe(0);
	});
});

describe('wrapping names', () => {
	it('wraps on spaces and marks what was cut', () => {
		expect(wrapWords('Mary Elizabeth Anne', 10, 2)).toEqual(['Mary', 'Elizabeth…']);
		expect(wrapWords('Mary Ann', 20)).toEqual(['Mary Ann']);
		expect(wrapWords('Bartholomew-Fitzwilliam', 10, 1)).toEqual(['Bartholom…']);
		expect(wrapWords('', 10)).toEqual([]);
	});
});

describe('sorting by last name', () => {
	it('ignores maiden-name brackets and puts nameless people last', () => {
		const people = [
			{ given: 'Ann', surname: '' },
			{ given: 'Mary', surname: '(Klein)' },
			{ given: 'Bo', surname: 'Ackley' },
			{ given: 'Al', surname: 'ackley' },
			{ given: 'Jo', surname: 'Lund' }
		];
		expect(people.sort(bySurname).map((p) => p.given)).toEqual(['Al', 'Bo', 'Mary', 'Jo', 'Ann']);
	});
});
