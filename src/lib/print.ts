/**
 * Printing part of the tree: who goes in the document, what goes in it, and how big the paper is.
 * Client-safe and pure (the server module in server/print.ts reads the database).
 *
 * Everything the builder knows lives in the address, so a document can be bookmarked or shared:
 *   /print?person=109&scope=tree&up=3&down=2&include=chart,profiles,memories&paper=letter&orient=portrait&split=1
 */
import type { AncestorNode, DescendantNode } from './tree-layout.ts';
import type { Kin } from './kinship.ts';
import { nameParts } from './people-format.ts';

export type Scope = 'person' | 'family' | 'ancestors' | 'descendants' | 'tree' | 'everyone';
export const SCOPES: { value: Scope; label: string; hint: string }[] = [
	{ value: 'person', label: 'Just this person', hint: 'One profile page' },
	{ value: 'family', label: 'Their immediate family', hint: 'Parents, partners, children and siblings' },
	{ value: 'ancestors', label: 'Ancestors', hint: 'Parents, grandparents and further back' },
	{ value: 'descendants', label: 'Descendants', hint: 'Children, grandchildren and their partners' },
	{ value: 'tree', label: 'Ancestors and descendants', hint: 'Their branch of the tree' },
	{ value: 'everyone', label: 'Everyone', hint: 'The whole family tree' }
];
const SCOPE_SET = new Set<string>(SCOPES.map((s) => s.value));

export type Part = 'cover' | 'chart' | 'directory' | 'profiles' | 'memories';
export const PARTS: { value: Part; label: string; hint: string }[] = [
	{ value: 'cover', label: 'Cover page', hint: 'Title, who is included and when it was made' },
	{ value: 'chart', label: 'Tree chart', hint: 'The family drawn as a tree' },
	{ value: 'directory', label: 'Directory', hint: 'A compact list of everyone, with dates and places' },
	{ value: 'profiles', label: 'A page per person', hint: 'Details, family and life events' },
	{ value: 'memories', label: 'Their shared memories', hint: 'Stories, photos and captions on each person’s page' }
];
const PART_ORDER: Part[] = PARTS.map((p) => p.value);

export type Paper = 'letter' | 'a4';
export type Orient = 'portrait' | 'landscape';

export interface PrintOptions {
	person: number | null;
	scope: Scope;
	up: number;
	down: number;
	include: Part[];
	paper: Paper;
	orient: Orient;
	/** Spread a chart that would be too small to read over several pages. */
	split: boolean;
}

export const MAX_DEPTH = 8;
const clampDepth = (v: string | null, fallback: number) => {
	const n = v === null || v === '' ? NaN : Math.round(Number(v));
	return Number.isFinite(n) ? Math.min(MAX_DEPTH, Math.max(1, n)) : fallback;
};

/** Sensible contents for a scope when the address doesn't say. */
export function defaultParts(scope: Scope, people: number): Part[] {
	if (scope === 'person') return ['profiles', 'memories'];
	if (scope === 'everyone') return ['cover', 'directory'];
	if (scope === 'family') return ['chart', 'profiles'];
	return people <= 30 ? ['cover', 'chart', 'profiles'] : ['cover', 'chart', 'directory'];
}

/** Reads the builder's address. `include` stays null when it isn't given, so the caller can pick defaults. */
export function readOptions(q: URLSearchParams): Omit<PrintOptions, 'include'> & { include: Part[] | null } {
	const id = Number(q.get('person'));
	const scope = q.get('scope') ?? '';
	const inc = q.get('include');
	return {
		person: Number.isInteger(id) && id > 0 ? id : null,
		scope: SCOPE_SET.has(scope) ? (scope as Scope) : 'tree',
		up: clampDepth(q.get('up'), 3),
		down: clampDepth(q.get('down'), 2),
		include: inc === null ? null : PART_ORDER.filter((p) => inc.split(',').includes(p)),
		paper: q.get('paper') === 'a4' ? 'a4' : 'letter',
		orient: q.get('orient') === 'landscape' ? 'landscape' : 'portrait',
		// big charts are spread over pages unless asked not to: one squeezed page can't be read
		split: q.get('split') !== '0'
	};
}

/** The address for a set of options (the inverse of {@link readOptions}). */
export function optionsQuery(o: PrintOptions): string {
	const q = new URLSearchParams();
	if (o.person) q.set('person', String(o.person));
	q.set('scope', o.scope);
	if (o.scope === 'ancestors' || o.scope === 'tree') q.set('up', String(o.up));
	if (o.scope === 'descendants' || o.scope === 'tree') q.set('down', String(o.down));
	q.set('include', PART_ORDER.filter((p) => o.include.includes(p)).join(','));
	q.set('paper', o.paper);
	q.set('orient', o.orient);
	if (!o.split) q.set('split', '0');
	return q.toString();
}

// ---------- who is in the document ----------

/**
 * Everyone drawn in an ancestor and/or descendant tree, in reading order: the person, then each generation of
 * ancestors (parents, grandparents…), then each generation below (partners, children, their partners…).
 */
export function treeIds(anc: AncestorNode | null, desc: DescendantNode | null): number[] {
	const out: number[] = [];
	const seen = new Set<number>();
	const add = (id: number) => !seen.has(id) && (seen.add(id), out.push(id));
	const root = anc?.person.id ?? desc?.person.id;
	if (root != null) add(root);
	let up: AncestorNode[] = anc ? [anc] : [];
	while (up.length) {
		const next: AncestorNode[] = [];
		for (const n of up) for (const p of n.parents) (add(p.person.id), next.push(p));
		up = next;
	}
	let down: DescendantNode[] = desc ? [desc] : [];
	while (down.length) {
		const next: DescendantNode[] = [];
		for (const n of down) {
			add(n.person.id);
			for (const s of n.spouses) add(s.id);
			next.push(...n.children);
		}
		down = next;
	}
	return out;
}

/** The person, then their parents, partners, children and siblings. */
export function familyIds(kin: Kin, id: number): number[] {
	const sibs = new Set<number>();
	const parents = kin.parents.get(id) ?? [];
	for (const p of parents) for (const c of kin.children.get(p) ?? []) if (c !== id) sibs.add(c);
	return [...new Set([id, ...parents, ...(kin.partners.get(id) ?? []), ...(kin.children.get(id) ?? []), ...sibs])];
}

// ---------- paper ----------

/** CSS pixels per inch: what the browser prints at. */
export const PX_PER_IN = 96;
const MM = PX_PER_IN / 25.4;
const SIZES: Record<Paper, { w: number; h: number; css: string; label: string }> = {
	letter: { w: 8.5 * PX_PER_IN, h: 11 * PX_PER_IN, css: 'letter', label: 'Letter' },
	a4: { w: 210 * MM, h: 297 * MM, css: 'A4', label: 'A4' }
};
export const PAPERS: { value: Paper; label: string }[] = [
	{ value: 'letter', label: 'Letter (US)' },
	{ value: 'a4', label: 'A4' }
];
/** Page margins, in inches: room for the page number at the bottom. */
export const MARGIN = { top: 0.5, side: 0.5, bottom: 0.6 };

export interface PageBox {
	/** Whole sheet, CSS px. */
	width: number;
	height: number;
	/** Margins, CSS px. */
	top: number;
	side: number;
	bottom: number;
	/** The printable area inside the margins, CSS px. */
	contentWidth: number;
	contentHeight: number;
	/** The `@page { size }` value. */
	css: string;
}

export function pageBox(paper: Paper, orient: Orient): PageBox {
	const s = SIZES[paper];
	const [width, height] = orient === 'landscape' ? [s.h, s.w] : [s.w, s.h];
	const top = MARGIN.top * PX_PER_IN;
	const side = MARGIN.side * PX_PER_IN;
	const bottom = MARGIN.bottom * PX_PER_IN;
	return {
		width,
		height,
		top,
		side,
		bottom,
		contentWidth: width - 2 * side,
		contentHeight: height - top - bottom,
		css: `${s.css} ${orient}`
	};
}

// ---------- fitting a chart to the page ----------

/** Below this a chart's names (13px on screen) print smaller than about 5pt. */
export const MIN_READABLE = 0.5;
/** Don't blow a small chart up past this. */
export const MAX_SCALE = 1.6;
/** Space kept around a chart's outermost boxes, in layout units. */
export const CHART_PAD = 24;

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** How much a drawing of `w`×`h` must shrink (or may grow) to fit an area. */
export function fitScale(w: number, h: number, areaW: number, areaH: number, max = MAX_SCALE): number {
	if (w <= 0 || h <= 0) return max;
	return Math.min(max, areaW / w, areaH / h);
}

export interface Tiling {
	cols: number;
	rows: number;
	scale: number;
	/** One viewBox per printed page, row by row. Tiles with nothing on them are left out. */
	tiles: (Rect & { row: number; col: number })[];
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Cuts a large chart into the fewest pages on which it can still be read, like a poster to tape together.
 * `bounds` is the drawing (padding included); `boxes` (optional) lets empty pages be dropped.
 */
export function tileChart(bounds: Rect, areaW: number, areaH: number, opts: { minScale?: number; maxPages?: number; boxes?: Rect[] } = {}): Tiling {
	const minScale = opts.minScale ?? MIN_READABLE;
	const maxPages = opts.maxPages ?? 24;
	const boxes = opts.boxes ?? [];
	// neighbouring pages overlap by a box, so a box cut at the edge of one page is whole on the next
	const ovX = boxes.length ? Math.max(...boxes.map((b) => b.width)) + CUT_GAP : 0;
	const ovY = boxes.length ? Math.max(...boxes.map((b) => b.height)) + CUT_GAP : 0;
	const scaleFor = (cols: number, rows: number) =>
		fitScale(bounds.width + (cols - 1) * ovX, bounds.height + (rows - 1) * ovY, cols * areaW, rows * areaH, 1);
	let best: { cols: number; rows: number; scale: number } | null = null;
	for (let pages = 1; pages <= maxPages && !best; pages++)
		for (let cols = 1; cols <= pages; cols++) {
			if (pages % cols) continue;
			const rows = pages / cols;
			const scale = scaleFor(cols, rows);
			if (scale >= minScale && (!best || scale > best.scale)) best = { cols, rows, scale };
		}
	if (!best) {
		// still too small even on the most pages we allow: use them all, in the drawing's shape
		const ratio = bounds.width / areaW / (bounds.height / areaH);
		const cols = Math.max(1, Math.min(maxPages, Math.round(Math.sqrt(maxPages * ratio))));
		const rows = Math.max(1, Math.floor(maxPages / cols));
		best = { cols, rows, scale: scaleFor(cols, rows) };
	}
	// a hair smaller, so rounding never spills onto an extra page
	const scale = best.scale * 0.995;
	const tw = areaW / scale;
	const th = areaH / scale;
	// centred on the page along a side that fits; split sides start at the drawing's edge, with cuts kept out of boxes
	const start = (lo: number, len: number, n: number, page: number) => (n === 1 || !boxes.length ? lo - (n * page - len) / 2 : lo);
	const xs = cutsAlong(start(bounds.x, bounds.width, best.cols, tw), bounds.x + bounds.width, tw, boxes.map((b) => [b.x, b.x + b.width]));
	const ys = cutsAlong(start(bounds.y, bounds.height, best.rows, th), bounds.y + bounds.height, th, boxes.map((b) => [b.y, b.y + b.height]));
	const tiles: Tiling['tiles'] = [];
	ys.forEach((y, row) =>
		xs.forEach((x, col) => {
			const t = { x, y, width: tw, height: th, row, col };
			if (!opts.boxes || opts.boxes.some((b) => overlaps(b, t))) tiles.push(t);
		})
	);
	return { cols: xs.length, rows: ys.length, scale, tiles };
}

/** Room left between a cut and the box it was moved to avoid. */
const CUT_GAP = 8;

/**
 * Where each page starts along one axis, so that every box prints whole on at least one page.
 * A page ends `size` after it starts. When that end falls inside boxes, the next page starts a little earlier:
 * in the last gap clear of every box (looking back at most one box-width), or else one box-width earlier, so the
 * pages overlap and whatever was cut at the edge is whole on the next one. Pages never move back more than that.
 */
export function cutsAlong(lo: number, hi: number, size: number, spans: [number, number][]): number[] {
	const cut = (x: number) => spans.some(([a, b]) => a < x && x < b);
	const widest = Math.max(0, ...spans.map(([a, b]) => b - a));
	const starts = [lo];
	for (let s = lo; s + size < hi - 0.5; ) {
		const end = s + size;
		let next = end;
		if (cut(end)) {
			const gaps = spans.map(([a]) => a - CUT_GAP).filter((x) => x <= end && x >= end - widest - CUT_GAP && x > s + size / 2 && !cut(x));
			if (gaps.length) next = Math.max(...gaps);
			else if (widest + CUT_GAP < size / 2) next = end - widest - CUT_GAP;
		}
		starts.push(next);
		s = next;
	}
	return starts;
}

// ---------- size of the document ----------

/** Directory rows that fit on one page (rows are about 0.3in tall). */
export const directoryRowsPerPage = (contentHeight: number) => Math.max(10, Math.floor((contentHeight - 110) / 30));

export interface Estimate {
	cover: number;
	chart: number;
	directory: number;
	profiles: number;
	total: number;
}

/** A first guess at the page count, before the preview has been measured. */
export function estimatePages(o: { include: Part[]; people: number; chartPages: number; contentHeight: number; memories?: number }): Estimate {
	const has = (p: Part) => o.include.includes(p);
	const cover = has('cover') ? 1 : 0;
	const chart = has('chart') ? o.chartPages : 0;
	const directory = has('directory') && o.people ? Math.ceil(o.people / directoryRowsPerPage(o.contentHeight)) : 0;
	const profiles = has('profiles') ? o.people + (has('memories') ? Math.ceil((o.memories ?? 0) / 2) : 0) : 0;
	return { cover, chart, directory, profiles, total: cover + chart + directory + profiles };
}

/** Profile pages for more people than this deserve a warning (and a suggestion to print the directory instead). */
export const MANY_PROFILES = 60;
/** Charts with more boxes than this are not drawn on one page. */
export const BIG_CHART = 150;

/** A to Z by last name, then first names. "(Klein)" (a maiden name in brackets) sorts under K; no last name sorts last. */
export function bySurname(a: { given: string; surname: string }, b: { given: string; surname: string }): number {
	const key = (p: { given: string; surname: string }) => nameParts(p).surname.replace(/[()[\]"“”]/g, '').trim();
	const x = key(a);
	const y = key(b);
	if (!x !== !y) return x ? -1 : 1;
	const opts = { sensitivity: 'base' } as const;
	return x.localeCompare(y, undefined, opts) || nameParts(a).given.localeCompare(nameParts(b).given, undefined, opts);
}

/** Wraps a name onto at most `lines` lines of roughly `width` characters, ending with "…" when it doesn't fit. */
export function wrapWords(text: string, width: number, lines = 2): string[] {
	const words = text.split(/\s+/).filter(Boolean);
	const out: string[] = [];
	let cur = '';
	for (const w of words) {
		const next = cur ? `${cur} ${w}` : w;
		if (next.length <= width || !cur) cur = next;
		else {
			out.push(cur);
			cur = w;
		}
	}
	if (cur) out.push(cur);
	if (out.length > lines) {
		const kept = out.slice(0, lines);
		kept[lines - 1] = kept[lines - 1].slice(0, Math.max(1, width - 1)).trimEnd() + '…';
		return kept;
	}
	return out.map((l) => (l.length > width ? l.slice(0, Math.max(1, width - 1)) + '…' : l));
}
