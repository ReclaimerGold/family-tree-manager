import type { Link } from './links.ts';
import { tidySurname, type PersonSummary } from './people-format.ts';

/** The shape the server sends: parents above a person, spouses + children below. */
export interface AncestorNode {
	person: PersonSummary;
	parents: AncestorNode[];
	/** How the person below is related to this one, when it isn't by birth (drawn as a dashed or dotted line). */
	link?: Link;
}
export interface DescendantNode {
	person: PersonSummary;
	spouses: PersonSummary[];
	children: DescendantNode[];
	/** Whole-tree view: the generation row this unit sits on (partners always share one). */
	level?: number;
	/** Whole-tree view: ids of spouses drawn as faded stand-ins because their real box is in their own parents' branch. */
	ghosts?: number[];
	/** Both recorded parents of this person, so the connector can start from the right couple when someone has several partners. */
	parents?: number[];
	/** How this person is related to the parents above, when it isn't by birth. */
	link?: Link;
	/** Whole-tree view: a stand-in for someone whose real box is under their other family (an adopted or step child). */
	stub?: boolean;
}

export const BOX_W = 168;
export const BOX_H = 64;
export const GAP_X = 22; // between sibling subtrees / parents
export const GAP_SPOUSE = 16; // between partners
export const GAP_Y = 58; // between generations
export const GAP_TREES = 110; // between separate family branches in the whole-tree view

export type Role = 'focus' | 'ancestor' | 'descendant' | 'spouse' | 'ghost';

export interface Box {
	key: string;
	person: PersonSummary;
	x: number;
	y: number;
	role: Role;
	/** Whole-tree view: which family branch ({@link Group}) the box belongs to. */
	gid?: number;
}
export type Point = [number, number];
/** An orthogonal connector, tagged with the people it joins so it can be highlighted. */
export interface Line {
	pts: Point[];
	ids: number[];
	kind: 'couple' | 'descent';
	/** A child line that isn't a birth link: adopted (dashed) or step / foster / guardian (dotted). */
	link?: Link;
}
/** One separate family branch in the whole-tree view (used for labels when zoomed out). */
export interface Group {
	id: number;
	label: string;
	count: number;
	x: number;
	y: number;
	width: number;
	height: number;
}
export interface Layout {
	boxes: Box[];
	lines: Line[];
	groups: Group[];
	minX: number;
	minY: number;
	width: number;
	height: number;
}

interface Part {
	boxes: Box[];
	lines: Line[];
	cx: number; // centre x of the main person's box
	top: number; // y of the main person's box
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const shift = (l: Line, dx: number, dy = 0): Line => ({ ...l, pts: l.pts.map(([x, y]): Point => [x + dx, y + dy]) });

// ---------- ancestors: grow upwards ----------

function measureUp(n: AncestorNode): number {
	if (!n.parents.length) return BOX_W;
	return Math.max(BOX_W, sum(n.parents.map(measureUp)) + GAP_X * (n.parents.length - 1));
}

function placeUp(n: AncestorNode, left: number, gen: number, role: Role): Part {
	const width = measureUp(n);
	const y = -gen * (BOX_H + GAP_Y);
	const boxes: Box[] = [];
	const lines: Line[] = [];
	let cx = left + width / 2;

	if (n.parents.length) {
		const total = sum(n.parents.map(measureUp)) + GAP_X * (n.parents.length - 1);
		let cursor = left + (width - total) / 2;
		const parts = n.parents.map((p) => {
			const part = placeUp(p, cursor, gen + 1, 'ancestor');
			cursor += measureUp(p) + GAP_X;
			return part;
		});
		for (const p of parts) {
			boxes.push(...p.boxes);
			lines.push(...p.lines);
		}
		cx = (parts[0].cx + parts[parts.length - 1].cx) / 2;
		const bus = y - GAP_Y / 2;
		const ids = n.parents.map((p) => p.person.id);
		lines.push({ pts: [[cx, y], [cx, bus]], ids: [n.person.id, ...ids], kind: 'descent' });
		n.parents.forEach((p, i) =>
			lines.push({ pts: [[cx, bus], [parts[i].cx, bus], [parts[i].cx, y - GAP_Y]], ids: [n.person.id, p.person.id], kind: 'descent', ...(p.link ? { link: p.link } : {}) })
		);
	}
	boxes.push({ key: `a${n.person.id}-${gen}-${Math.round(cx)}`, person: n.person, x: cx - BOX_W / 2, y, role });
	return { boxes, lines, cx, top: y };
}

// ---------- descendants: grow downwards ----------
//
// Big families make trees very wide: a couple with 16 children needs 16 boxes side by side. Children who have
// no children of their own ("leaves") are therefore stacked in compact columns of up to STACK_ROWS, hung from a
// vertical line, while children with families of their own keep the normal tree shape.

export const STACK_MIN = 4; // stack leaves when a couple has at least this many
export const STACK_ROWS = 6;
const STACK_GAP = 14; // vertical gap between stacked boxes
const SPINE = 14; // room for the vertical line left of a column

const unitWidth = (n: DescendantNode) => (1 + n.spouses.length) * BOX_W + n.spouses.length * GAP_SPOUSE;
const isLeaf = (n: DescendantNode) => !n.children.length;
const parentKey = (n: DescendantNode) => (n.parents ? [...n.parents].sort((a, b) => a - b).join(',') : '');

type Slot = { kind: 'tree'; node: DescendantNode; width: number } | { kind: 'stack'; nodes: DescendantNode[]; cols: DescendantNode[][]; colW: number[]; width: number };

/** Children grouped by their pair of parents; each group's leaves become one stacked slot when there are enough. */
function slotsOf(n: DescendantNode): { key: string; slots: Slot[] }[] {
	const groups = new Map<string, DescendantNode[]>();
	for (const c of n.children) groups.set(parentKey(c), [...(groups.get(parentKey(c)) ?? []), c]);
	return [...groups].map(([key, kids]) => {
		const leaves = kids.filter(isLeaf);
		const stack = leaves.length >= STACK_MIN;
		const slots: Slot[] = kids.filter((c) => !stack || !isLeaf(c)).map((c) => ({ kind: 'tree', node: c, width: measureDown(c) }));
		if (stack) {
			const ncols = Math.ceil(leaves.length / STACK_ROWS);
			const rows = Math.ceil(leaves.length / ncols);
			const cols = Array.from({ length: ncols }, (_, i) => leaves.slice(i * rows, (i + 1) * rows));
			const colW = cols.map((col) => SPINE + Math.max(...col.map(unitWidth)));
			slots.push({ kind: 'stack', nodes: leaves, cols, colW, width: sum(colW) + GAP_X * (ncols - 1) });
		}
		return { key, slots };
	});
}

const childrenWidth = (n: DescendantNode) => {
	const slots = slotsOf(n).flatMap((g) => g.slots);
	return slots.length ? sum(slots.map((s) => s.width)) + GAP_X * (slots.length - 1) : 0;
};
function measureDown(n: DescendantNode): number {
	return Math.max(unitWidth(n), childrenWidth(n));
}

/** Left-to-right order of a couple's boxes. With two or more partners, the second sits on the left: [s2] [person] [s1] [s3…]. */
function unitOrder(n: DescendantNode): PersonSummary[] {
	const [s1, s2, ...rest] = n.spouses;
	if (!s1) return [n.person];
	if (!s2) return [n.person, s1];
	return [s2, n.person, s1, ...rest];
}

/** Boxes and partner lines for one person and their partners, with the person's box at (x, y). */
function placeUnit(n: DescendantNode, uLeft: number, y: number, role: Role) {
	const boxes: Box[] = [];
	const lines: Line[] = [];
	const xOf = new Map<number, number>();
	unitOrder(n).forEach((p, i) => {
		const x = uLeft + i * (BOX_W + GAP_SPOUSE);
		xOf.set(p.id, x);
		if (p.id === n.person.id)
			boxes.push(
				n.stub
					? { key: `x${n.person.id}-${(n.parents ?? []).join('-')}`, person: p, x, y, role: 'ghost' }
					: { key: `d${n.person.id}`, person: p, x, y, role }
			);
		else {
			const ghost = n.ghosts?.includes(p.id);
			boxes.push({ key: `${ghost ? 'g' : 's'}${n.person.id}-${p.id}`, person: p, x, y, role: ghost ? 'ghost' : 'spouse' });
		}
	});
	const px = xOf.get(n.person.id)!;
	const mid = y + BOX_H / 2;
	// Partner connectors always run to the main person (a third partner's line passes behind the first).
	for (const s of n.spouses) {
		const sx = xOf.get(s.id)!;
		const pts: Point[] = sx < px ? [[sx + BOX_W, mid], [px, mid]] : [[px + BOX_W, mid], [sx, mid]];
		lines.push({ pts, ids: [n.person.id, s.id], kind: 'couple' });
	}
	return { boxes, lines, xOf, px };
}

function placeDown(n: DescendantNode, left: number, gen: number, role: Role): Part {
	const width = measureDown(n);
	const row = n.level ?? gen;
	const y = row * (BOX_H + GAP_Y);
	const uLeft = left + (width - unitWidth(n)) / 2;
	const { boxes, lines, xOf, px } = placeUnit(n, uLeft, y, role);
	const mid = y + BOX_H / 2;

	if (n.children.length) {
		// Where each family's lines start: the gap between the two parents, or under a lone parent.
		const anchorOf = (key: string) => {
			const ps = (key ? key.split(',').map(Number) : [n.person.id]).filter((id) => xOf.has(id));
			if (!ps.length) ps.push(n.person.id);
			if (ps.length >= 2) {
				const [a, b] = ps.map((id) => xOf.get(id)!).sort((p, q) => p - q);
				if (b - a <= BOX_W + GAP_SPOUSE + 1) return { x: a + BOX_W + GAP_SPOUSE / 2, y: mid, ids: ps };
				return { x: (a + b + BOX_W) / 2, y: y + BOX_H, ids: ps };
			}
			return { x: xOf.get(ps[0])! + BOX_W / 2, y: y + BOX_H, ids: ps };
		};
		const groups = slotsOf(n)
			.map((g) => ({ ...g, a: anchorOf(g.key) }))
			.sort((p, q) => p.a.x - q.a.x);

		const total = childrenWidth(n);
		let cursor = left + (width - total) / 2;
		const childTop = (row + 1) * (BOX_H + GAP_Y);
		groups.forEach((g, k) => {
			const bus = y + BOX_H + GAP_Y / 2 + (groups.length > 1 ? (k - (groups.length - 1) / 2) * 7 : 0);
			const drops: { x: number; id: number; pts: Point[]; link?: Link }[] = [];
			for (const slot of g.slots) {
				if (slot.kind === 'tree') {
					const part = placeDown(slot.node, cursor, row + 1, 'descendant');
					boxes.push(...part.boxes);
					lines.push(...part.lines);
					drops.push({ x: part.cx, id: slot.node.person.id, pts: [[part.cx, bus], [part.cx, part.top]], link: slot.node.link });
				} else {
					let cx = cursor;
					slot.cols.forEach((col, ci) => {
						const spine = cx + SPINE / 2;
						col.forEach((c, i) => {
							const top = childTop + i * (BOX_H + STACK_GAP);
							const u = placeUnit(c, cx + SPINE, top, 'descendant');
							boxes.push(...u.boxes);
							lines.push(...u.lines);
							drops.push({ x: spine, id: c.person.id, pts: [[spine, bus], [spine, top + BOX_H / 2], [cx + SPINE, top + BOX_H / 2]], link: c.link });
						});
						cx += slot.colW[ci] + GAP_X;
					});
				}
				cursor += slot.width + GAP_X;
			}
			const ax = g.a.x;
			lines.push({ pts: [[ax, g.a.y], [ax, bus]], ids: [...g.a.ids, ...drops.map((d) => d.id)], kind: 'descent' });
			for (const d of drops) lines.push({ pts: [[ax, bus], ...d.pts], ids: [...g.a.ids, d.id], kind: 'descent', ...(d.link ? { link: d.link } : {}) });
		});
	}
	return { boxes, lines, cx: px + BOX_W / 2, top: y };
}

function bounds(all: Box[], lines: Line[], groups: Group[] = []): Layout {
	// Every box needs its own key (the map is keyed on them); never let odd data draw the same box twice.
	const seen = new Set<string>();
	const boxes = all.filter((b) => !seen.has(b.key) && (seen.add(b.key), true));
	if (!boxes.length) return { boxes, lines, groups, minX: 0, minY: 0, width: BOX_W, height: BOX_H };
	const minX = Math.min(...boxes.map((b) => b.x));
	const maxX = Math.max(...boxes.map((b) => b.x + BOX_W));
	const minY = Math.min(...boxes.map((b) => b.y));
	const maxY = Math.max(...boxes.map((b) => b.y + BOX_H));
	return { boxes, lines, groups, minX, minY, width: maxX - minX, height: maxY - minY };
}

/** A branch is named after the surnames most of its people carry (not its oldest couple, whom few people know). */
export function branchLabel(boxes: Box[]): string {
	const count = new Map<string, number>();
	for (const b of boxes) {
		if (b.role === 'ghost') continue;
		const name = tidySurname(b.person.surname.replace(/\(.*?\)/g, '').trim());
		if (name) count.set(name, (count.get(name) ?? 0) + 1);
	}
	const [first, second] = [...count].sort((x, y) => y[1] - x[1]);
	if (!first) return 'Family';
	return second && second[1] >= Math.max(3, first[1] * 0.35) ? `${first[0]} & ${second[0]}` : first[0];
}

/** Lays out every family branch, wrapped into rows so the whole forest is roughly screen-shaped. */
export function layoutForest(trees: DescendantNode[], aspect = 1.7): Layout {
	// Place every tree at the origin first, so we know how big each one is.
	const parts = trees.map((t) => {
		const part = placeDown(t, 0, 0, 'descendant');
		const ys = part.boxes.map((b) => b.y);
		const top = Math.min(...ys);
		return { ...part, tree: t, width: measureDown(t), height: Math.max(...ys) + BOX_H - top, top };
	});
	if (!parts.length) return bounds([], []);

	const area = parts.reduce((n, p) => n + (p.width + GAP_TREES) * (p.height + GAP_TREES), 0);
	const rowWidth = Math.max(Math.max(...parts.map((p) => p.width)), Math.sqrt(area * aspect));
	const boxes: Box[] = [];
	const lines: Line[] = [];
	const groups: Group[] = [];
	let x = 0;
	let y = 0;
	let rowH = 0;
	for (const p of parts) {
		if (x > 0 && x + p.width > rowWidth) {
			x = 0;
			y += rowH + GAP_TREES;
			rowH = 0;
		}
		const dy = y - p.top;
		boxes.push(...p.boxes.map((b) => ({ ...b, x: b.x + x, y: b.y + dy, gid: p.tree.person.id })));
		lines.push(...p.lines.map((l) => shift(l, x, dy)));
		groups.push({ id: p.tree.person.id, label: branchLabel(p.boxes), count: p.boxes.filter((b) => b.role !== 'ghost').length, x, y, width: p.width, height: p.height });
		x += p.width + GAP_TREES;
		rowH = Math.max(rowH, p.height);
	}
	// Two branches both called "Nordby": name each after the person it starts with — "Nordby (Austin)".
	const seen = new Map<string, number>();
	for (const g of groups) seen.set(g.label, (seen.get(g.label) ?? 0) + 1);
	const used = new Set<string>();
	for (const [i, g] of groups.entries()) {
		if (seen.get(g.label)! < 2) continue;
		// the oldest person in the branch who carries its name
		const surname = g.label.split(' & ')[0];
		const bearers = parts[i].boxes.filter((b) => b.role !== 'ghost' && tidySurname(b.person.surname.replace(/\(.*?\)/g, '').trim()) === surname);
		const top = bearers.sort((a, b) => a.y - b.y || a.x - b.x)[0]?.person ?? parts[i].tree.person;
		const head = top.given.replace(/[(),]/g, ' ').trim().split(/\s+/)[0];
		let label = head ? `${g.label} (${head})` : g.label;
		for (let n = 2; used.has(label); n++) label = `${g.label} (${head || 'branch'} ${n})`;
		used.add(label);
		g.label = label;
	}
	return bounds(boxes, lines, groups);
}

/** Lays out one person with their ancestors above and descendants below. Pure and deterministic. */
export function layoutTree(anc: AncestorNode | null, desc: DescendantNode): Layout {
	const down = placeDown(desc, 0, 0, 'focus');
	let boxes = down.boxes;
	let lines = down.lines;

	if (anc && anc.parents.length) {
		const up = placeUp(anc, 0, 0, 'focus');
		const dx = down.cx - up.cx;
		// The focus box is already drawn by the descendant side.
		boxes = [...boxes, ...up.boxes.filter((b) => b.role !== 'focus').map((b) => ({ ...b, x: b.x + dx }))];
		lines = [...lines, ...up.lines.map((l) => shift(l, dx))];
	}
	return bounds(boxes, lines);
}
