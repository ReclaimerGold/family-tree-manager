/**
 * Who is related to whom, and how — computed in the browser from the bare family links.
 *
 * Every family is a set of partners plus their children. From that we answer:
 *  - immediate family (parents, partners, children, siblings) for the info card;
 *  - "how is B related to A?" in plain English ("second cousin once removed", "mother-in-law"),
 *    together with the chain of people that connects them, so the map can draw the path.
 */

import { FROM_STATUS_CODE, makesInLaws, partnerWord, type CoupleStatus } from './couples.ts';
import { FROM_CODE, childWord, isLineal, parentWord, type Link } from './links.ts';

export type Sex = 'M' | 'F' | 'U';
/**
 * Compact family as sent by the server: partner ids, child ids, and — only when some child isn't a birth child of
 * both — one string per child with a letter per partner (b birth, a adopted, f foster, s step, g guardian). Last,
 * only when the couple isn't married, a letter for their status (see STATUS_CODE in couples.ts).
 */
export type Fam = [partners: number[], children: number[], rels?: string[] | null, status?: string];

export interface Kin {
	/** All parents, whatever the link. */
	parents: Map<number, number[]>;
	children: Map<number, number[]>;
	partners: Map<number, number[]>;
	/** Links that aren't birth links, keyed "parent>child". */
	links: Map<string, Link>;
	/** Couples who aren't married, keyed "lower id-higher id". */
	couples: Map<string, CoupleStatus>;
}

const push = (m: Map<number, number[]>, k: number, v: number) => {
	const a = m.get(k);
	if (!a) m.set(k, [v]);
	else if (!a.includes(v)) a.push(v);
};

// When the same parent and child are linked in two families, the closest link wins.
const RANK: Record<Link, number> = { birth: 5, adopted: 4, step: 3, guardian: 2, foster: 1 };

export function buildKin(fams: Fam[]): Kin {
	const kin: Kin = { parents: new Map(), children: new Map(), partners: new Map(), links: new Map(), couples: new Map() };
	const seen = new Map<string, Link>();
	for (const [ps, cs, rels, status] of fams) {
		for (const a of ps) for (const b of ps) if (a !== b) push(kin.partners, a, b);
		if (status && ps.length === 2) kin.couples.set(coupleKey(ps[0], ps[1]), FROM_STATUS_CODE[status] ?? 'unknown');
		cs.forEach((c, ci) =>
			ps.forEach((p, pi) => {
				push(kin.parents, c, p);
				push(kin.children, p, c);
				const l = FROM_CODE[rels?.[ci]?.[pi] ?? 'b'] ?? 'birth';
				const key = `${p}>${c}`;
				const had = seen.get(key);
				if (!had || RANK[l] > RANK[had]) seen.set(key, l);
			})
		);
	}
	for (const [k, l] of seen) if (l !== 'birth') kin.links.set(k, l);
	return kin;
}

const get = (m: Map<number, number[]>, id: number) => m.get(id) ?? [];

const coupleKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
/** What two partners are to each other (married when not recorded otherwise). */
export const coupleStatus = (kin: Kin, a: number, b: number): CoupleStatus => kin.couples.get(coupleKey(a, b)) ?? 'married';

/** How `child` is related to `parent` (birth when not recorded otherwise). */
export const linkOf = (kin: Kin, parent: number, child: number): Link => kin.links.get(`${parent}>${child}`) ?? 'birth';
/** Parents through birth or adoption: the ones whose families are this person's family. */
const lineParents = (kin: Kin, id: number) => get(kin.parents, id).filter((p) => isLineal(linkOf(kin, p, id)));

export interface ImmediateFamily {
	parents: number[];
	partners: number[];
	children: number[];
	siblings: number[];
}

export function immediateFamily(kin: Kin, id: number): ImmediateFamily {
	const parents = get(kin.parents, id);
	const siblings = new Set<number>();
	for (const p of parents) for (const c of get(kin.children, p)) if (c !== id) siblings.add(c);
	return { parents, partners: get(kin.partners, id), children: get(kin.children, id), siblings: [...siblings] };
}

/** Every ancestor of `id` (and `id` itself at depth 0), with the next person on the way back down to `id`. */
function ancestors(kin: Kin, id: number) {
	const out = new Map<number, { d: number; down: number | null }>([[id, { d: 0, down: null }]]);
	let frontier = [id];
	for (let d = 1; frontier.length && d < 60; d++) {
		const next: number[] = [];
		for (const x of frontier)
			for (const p of lineParents(kin, x))
				if (!out.has(p)) {
					out.set(p, { d, down: x });
					next.push(p);
				}
		frontier = next;
	}
	return out;
}

/** From an ancestor back down to the person the map was built for. */
function chainDown(map: Map<number, { d: number; down: number | null }>, from: number) {
	const out = [from];
	for (let cur = map.get(from)!.down; cur != null; cur = map.get(cur)!.down) out.push(cur);
	return out;
}

const WORDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (n: number) => WORDS[n] ?? `${n}th`;
const COUNT = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times', 'seven times', 'eight times', 'nine times', 'ten times'];
const times = (n: number) => COUNT[n] ?? `${n} times`;
/** 0 → "", 1 → "great-", 2 → "great-great-", 3 → "3× great-" */
const greats = (n: number) => (n <= 0 ? '' : n === 1 ? 'great-' : n === 2 ? 'great-great-' : `${n}× great-`);
const g = (sex: Sex, m: string, f: string, n: string) => (sex === 'M' ? m : sex === 'F' ? f : n);

/**
 * The blood relationship of someone `up` generations above the common ancestor on one side and `down` on the other.
 * `up` is how far the reference person climbs; `down` how far we then descend to reach the other person.
 */
export function bloodTerm(up: number, down: number, sex: Sex, half = false): string {
	if (up === 0 && down === 0) return 'self';
	if (up === 0) {
		if (down === 1) return g(sex, 'son', 'daughter', 'child');
		return greats(down - 2) + g(sex, 'grandson', 'granddaughter', 'grandchild');
	}
	if (down === 0) {
		if (up === 1) return g(sex, 'father', 'mother', 'parent');
		return greats(up - 2) + g(sex, 'grandfather', 'grandmother', 'grandparent');
	}
	if (up === 1 && down === 1) return (half ? 'half-' : '') + g(sex, 'brother', 'sister', 'sibling');
	if (up === 1) return greats(down - 2) + g(sex, 'nephew', 'niece', 'nephew or niece');
	if (down === 1) return greats(up - 2) + g(sex, 'uncle', 'aunt', 'aunt or uncle');
	const n = Math.min(up, down) - 1;
	const r = Math.abs(up - down);
	return `${ordinal(n)} cousin${r ? ` ${times(r)} removed` : ''}`;
}

export interface Relation {
	/**
	 * How `to` is related to `from`, written for a possessive owner: "{own} great-grandfather",
	 * "husband of {own} first cousin". Use {@link phrase} to fill in "your" / "Erik's".
	 */
	term: string;
	/** blood (incl. adoption), marriage (in-laws), family (step, foster, guardian), distant (connected some other way). */
	kind: 'self' | 'blood' | 'marriage' | 'family' | 'distant';
	/** People along the way, from `from` to `to` inclusive. */
	path: number[];
}

interface Blood {
	up: number;
	down: number;
	path: number[];
	half: boolean;
}

function closestBlood(kin: Kin, a: number, b: number): Blood | null {
	const A = ancestors(kin, a);
	const B = ancestors(kin, b);
	let best: { ca: number; up: number; down: number } | null = null;
	for (const [ca, { d: up }] of A) {
		const hit = B.get(ca);
		if (!hit) continue;
		const down = hit.d;
		if (!best || up + down < best.up + best.down || (up + down === best.up + best.down && Math.max(up, down) < Math.max(best.up, best.down)))
			best = { ca, up, down };
	}
	if (!best) return null;
	const path = [...chainDown(A, best.ca).reverse(), ...chainDown(B, best.ca).slice(1)];
	let half = false;
	if (best.up === 1 && best.down === 1) {
		const pa = lineParents(kin, a);
		const pb = lineParents(kin, b);
		const shared = pa.filter((p) => pb.includes(p)).length;
		half = shared === 1 && (pa.length > 1 || pb.length > 1);
	}
	return { ...best, path, half };
}

/** How `to` is related to `from`. Returns null when the two are not connected at all. */
export function relate(kin: Kin, from: number, to: number, sexOf: (id: number) => Sex): Relation | null {
	if (from === to) return { term: 'self', kind: 'self', path: [from] };
	const sex = sexOf(to);

	const blood = closestBlood(kin, from, to);
	if (blood) {
		// Parent and child are named for the link ("adoptive mother", "adopted son"); anything further that runs
		// through an adoption says so.
		if (blood.up === 1 && blood.down === 0) return { term: `{own} ${parentWord(linkOf(kin, to, from), sex)}`, kind: 'blood', path: blood.path };
		if (blood.up === 0 && blood.down === 1) return { term: `{own} ${childWord(linkOf(kin, from, to), sex)}`, kind: 'blood', path: blood.path };
		const adopted = blood.path.some((x, i) => i > 0 && (linkOf(kin, blood.path[i - 1], x) === 'adopted' || linkOf(kin, x, blood.path[i - 1]) === 'adopted'));
		return { term: `{own} ${bloodTerm(blood.up, blood.down, sex, blood.half)}${adopted ? ' (by adoption)' : ''}`, kind: 'blood', path: blood.path };
	}

	// Step, foster and guardian links name the direct relationship only.
	if (get(kin.parents, from).includes(to)) return { term: `{own} ${parentWord(linkOf(kin, to, from), sex)}`, kind: 'family', path: [from, to] };
	if (get(kin.children, from).includes(to)) return { term: `{own} ${childWord(linkOf(kin, from, to), sex)}`, kind: 'family', path: [from, to] };

	const partners = get(kin.partners, from);
	if (partners.includes(to)) return { term: `{own} ${partnerWord(coupleStatus(kin, from, to), sex)}`, kind: 'marriage', path: [from, to] };

	const sibling = stepSibling(kin, from, to, sex);
	if (sibling) return sibling;

	// `to` is the partner of one of my blood relatives. Married partners are in-laws (and step-parents); others are
	// named through the relative: "your mother's partner", "your brother's ex-wife".
	let best: { term: string; path: number[]; cost: number } | null = null;
	for (const p of get(kin.partners, to)) {
		const r = closestBlood(kin, from, p);
		if (!r) continue;
		const cost = r.up + r.down;
		if (best && best.cost <= cost) continue;
		const st = coupleStatus(kin, to, p);
		let term: string;
		if (!makesInLaws(st)) term = `{own} ${bloodTerm(r.up, r.down, sexOf(p), r.half)}’s ${partnerWord(st, sex)}`;
		else if (r.up === 1 && r.down === 0) term = `{own} ${g(sex, 'stepfather', 'stepmother', 'step-parent')}`;
		else if (r.up === 0 && r.down === 1) term = `{own} ${g(sex, 'son-in-law', 'daughter-in-law', 'child-in-law')}`;
		else if (r.up === 1 && r.down === 1) term = `{own} ${g(sex, 'brother-in-law', 'sister-in-law', 'sibling-in-law')}`;
		else term = `${partnerWord('married', sex)} of {own} ${bloodTerm(r.up, r.down, sexOf(p), r.half)}`;
		best = { term, path: [...r.path, to], cost };
	}
	// `to` is a blood relative of my partner
	for (const s of partners) {
		const r = closestBlood(kin, s, to);
		if (!r) continue;
		const cost = r.up + r.down;
		if (best && best.cost <= cost) continue;
		const st = coupleStatus(kin, from, s);
		let term: string;
		if (!makesInLaws(st)) term = `{own} ${partnerWord(st, sexOf(s))}’s ${bloodTerm(r.up, r.down, sex, r.half)}`;
		else if (r.up === 1 && r.down === 0) term = `{own} ${g(sex, 'father-in-law', 'mother-in-law', 'parent-in-law')}`;
		else if (r.up === 1 && r.down === 1) term = `{own} ${g(sex, 'brother-in-law', 'sister-in-law', 'sibling-in-law')}`;
		else if (r.up === 0 && r.down === 1) term = `{own} ${g(sex, 'stepson', 'stepdaughter', 'stepchild')}`;
		else term = `{own} ${partnerWord('married', sexOf(s))}’s ${bloodTerm(r.up, r.down, sex, r.half)}`;
		best = { term, path: [from, ...r.path], cost };
	}
	if (best) return { term: best.term, kind: 'marriage', path: best.path };

	const path = shortestPath(kin, from, to);
	return path ? { term: 'connected through marriages', kind: 'distant', path } : null;
}

/**
 * Brothers and sisters who aren't related by blood: children of the same step- or foster parent, or of two parents
 * who are partners ("my stepfather's daughter" is my stepsister).
 */
function stepSibling(kin: Kin, from: number, to: number, sex: Sex): Relation | null {
	const word = (kind: 'step' | 'foster') =>
		kind === 'foster' ? `foster ${g(sex, 'brother', 'sister', 'sibling')}` : g(sex, 'stepbrother', 'stepsister', 'step-sibling');
	const mine = get(kin.parents, from);
	const theirs = get(kin.parents, to);
	for (const p of mine) {
		if (!theirs.includes(p)) continue;
		const ls = [linkOf(kin, p, from), linkOf(kin, p, to)];
		if (ls.includes('foster')) return { term: `{own} ${word('foster')}`, kind: 'family', path: [from, p, to] };
		if (ls.includes('step')) return { term: `{own} ${word('step')}`, kind: 'family', path: [from, p, to] };
	}
	for (const p of mine)
		for (const q of get(kin.partners, p))
			if (theirs.includes(q)) return { term: `{own} ${word('step')}`, kind: 'family', path: [from, p, q, to] };
	return null;
}

/** Any chain of parent/child/partner links between two people (breadth-first, so the shortest). */
export function shortestPath(kin: Kin, from: number, to: number): number[] | null {
	const prev = new Map<number, number>([[from, from]]);
	let frontier = [from];
	while (frontier.length && !prev.has(to)) {
		const next: number[] = [];
		for (const x of frontier)
			for (const y of [...get(kin.parents, x), ...get(kin.children, x), ...get(kin.partners, x)])
				if (!prev.has(y)) {
					prev.set(y, x);
					next.push(y);
				}
		frontier = next;
	}
	if (!prev.has(to)) return null;
	const out = [to];
	while (out[0] !== from) out.unshift(prev.get(out[0])!);
	return out;
}

/** "{own} great-grandfather" → "Your great-grandfather" / "Erik’s great-grandfather". */
export function phrase(r: Relation, own = 'your', capitalise = true): string {
	if (r.kind === 'self') return own === 'your' ? 'You' : 'Same person';
	if (r.kind === 'distant') return capitalise ? 'Connected through marriages' : 'connected through marriages';
	const s = r.term.replace('{own}', own);
	return capitalise ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Consecutive pairs along a path, tagged as partner links or parent/child links (for highlighting the map). */
export function pathEdges(kin: Kin, path: number[]): Edge[] {
	const out: Edge[] = [];
	for (let i = 1; i < path.length; i++) {
		const a = path[i - 1];
		const b = path[i];
		out.push([a, b, get(kin.partners, a).includes(b) ? 'partner' : 'child']);
	}
	return out;
}
export type Edge = [number, number, 'partner' | 'child'];
