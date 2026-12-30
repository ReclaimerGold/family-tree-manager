/** Builds a printable document: the people it covers, its charts, and a profile per person. */
import { formatDate } from '#lib/dates.ts';
import { relate } from '#lib/kinship.ts';
import { childWord, parentWord, type Link } from '#lib/links.ts';
import { hasMarriage, partnerWord, type CoupleStatus } from '#lib/couples.ts';
import { whenText } from '#lib/memory-when.ts';
import { fullName, nameParts, type PersonSummary } from '#lib/people-format.ts';
import { kindText, ownerYears, petLabel, petYears, speciesIcon } from '#lib/pets.ts';
import { bySurname, defaultParts, familyIds, treeIds, type Part, type PrintOptions, type Scope } from '#lib/print.ts';
import { layoutForest, layoutTree, type DescendantNode, type Layout } from '#lib/tree-layout.ts';
import type { SessionUser } from './auth';
import { getDb } from './db';
import { factsOf } from './facts';
import { listMemories, withAuthorRelations } from './memories';
import { ancestorTree, descendantTree, getSummaries, parentFamilies, partnerFamilies, wholeForest, type FamilyView } from './people';
import { petsOf } from './pets';
import { kinContext, relationsTo, type KinContext } from './relations';
import { lifeOf, type Moment } from './timeline';

/** A person as listed in the directory. */
export interface PrintRow extends PersonSummary {
	birth_iso: string | null;
	death_iso: string | null;
	birth_place: string | null;
	death_place: string | null;
	occupation: string | null;
	nickname: string;
	notes: string | null;
	/** "Your grandmother", "You", or ''. */
	relation: string;
}

export interface Kinsman {
	person: PersonSummary;
	/** "Mother", "Adopted son", "Wife, married 4 Jun 1960"… */
	word: string;
}

export interface PrintMemory {
	id: number;
	kind: 'story' | 'photo' | 'video';
	title: string;
	html: string;
	caption: string;
	when: string;
	/** Where it happened ('' when nobody said). */
	where: string;
	/** Photos (each with its own caption) or a video; empty for a story. */
	media: { url: string; kind: 'image' | 'video'; caption: string }[];
	/** Pets the memory is also about, by name. */
	pets: string[];
	author: string;
	authorRelation: string;
}

export interface PrintProfile {
	id: number;
	attributes: Record<string, string>;
	moments: Moment[];
	parents: { people: Kinsman[]; note: string }[];
	partners: { partner: Kinsman | null; children: Kinsman[] }[];
	siblings: Kinsman[];
	/** Their pets: "Max 🌈", "Golden Retriever · 2009–2023 · 2009–2015". */
	pets: { name: string; icon: string; photo: string | null; meta: string }[];
	memories: PrintMemory[];
}

export interface PrintChart {
	title: string;
	note: string;
	layout: Layout;
}

export interface PrintDoc {
	focus: PersonSummary | null;
	title: string;
	subtitle: string;
	/** Everyone covered, in reading order (the person first, then outwards). */
	people: PrintRow[];
	charts: PrintChart[];
	/** Branches too small to chart in the whole-tree view. */
	skippedBranches: number;
	profiles: PrintProfile[];
	memoryCount: number;
	include: Part[];
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A note under a parents' group when they aren't (or are no longer) married. */
const PARENTS_NOTE: Record<CoupleStatus, string> = { married: '', unknown: '', partners: 'Partners, not married', engaged: 'Engaged', separated: 'Separated', divorced: 'Divorced', former: 'No longer together' };
const firstName = (p: PersonSummary) => nameParts(p).given.split(' ')[0] || fullName(p);

function rowsFor(ids: number[]): Map<number, Omit<PrintRow, 'relation'>> {
	const out = new Map<number, Omit<PrintRow, 'relation'>>();
	if (!ids.length) return out;
	const sums = getSummaries(ids);
	const db = getDb();
	// SQLite caps the number of ? per statement, so ask in batches
	for (let i = 0; i < ids.length; i += 500) {
		const batch = ids.slice(i, i + 500);
		const rows = db
			.prepare(`SELECT id, birth_iso, death_iso, birth_place, death_place, occupation, nickname, notes FROM persons WHERE id IN (${batch.map(() => '?').join(',')})`)
			.all(...batch) as { id: number; birth_iso: string | null; death_iso: string | null; birth_place: string | null; death_place: string | null; occupation: string | null; nickname: string | null; notes: string | null }[];
		for (const r of rows) {
			const s = sums.get(r.id);
			if (s) out.set(r.id, { ...s, ...r, nickname: r.nickname ?? '' });
		}
	}
	return out;
}

/** Who a scope covers, in reading order. */
export function selectPeople(scope: Scope, id: number | null, up: number, down: number, ctx: KinContext): number[] {
	if (scope === 'everyone' || id == null) {
		const all = getDb().prepare('SELECT id, given, surname FROM persons').all() as { id: number; given: string; surname: string }[];
		return all.sort(bySurname).map((p) => p.id);
	}
	switch (scope) {
		case 'person':
			return [id];
		case 'family':
			return familyIds(ctx.kin, id);
		case 'ancestors':
			return treeIds(ancestorTree(id, up), null);
		case 'descendants':
			return treeIds(null, descendantTree(id, down));
		default:
			return treeIds(ancestorTree(id, up), descendantTree(id, down));
	}
}


/** Parents with their brothers and sisters below, and the person's own partners and children. */
function familyChart(id: number): Layout {
	const own = descendantTree(id, 1);
	if (!own) return layoutTree(null, { person: getSummaries([id]).get(id)!, spouses: [], children: [] });
	const anc = ancestorTree(id, 1);
	const parent = anc?.parents.find((p) => !p.link) ?? anc?.parents[0];
	const top = parent ? descendantTree(parent.person.id, 1) : null;
	const me = top?.children.find((c) => c.person.id === id);
	if (!top || !me) return layoutTree(anc, own);
	me.spouses = own.spouses;
	me.children = own.children;
	// partners of the parent who aren't the person's own parents (and their children) would only crowd the page
	const mine = new Set(me.parents ?? []);
	if (mine.size > 1) {
		top.spouses = top.spouses.filter((s) => mine.has(s.id));
		top.children = top.children.filter((c) => !c.parents || c.parents.every((p) => mine.has(p)) || c.person.id === id);
	}
	return layoutTree(null, top);
}

function chartsFor(scope: Scope, id: number | null, up: number, down: number, name: string): { charts: PrintChart[]; skipped: number } {
	if (scope === 'everyone' || id == null) {
		const roots = wholeForest().roots;
		const branches = roots
			.map((root: DescendantNode) => layoutForest([root]))
			.filter((l) => l.boxes.filter((b) => b.role !== 'ghost').length >= 3)
			.sort((a, b) => b.boxes.length - a.boxes.length);
		const kept = branches.slice(0, 40);
		return {
			charts: kept.map((l) => ({ title: `${l.groups[0]?.label ?? 'Family'} family`, note: `${l.groups[0]?.count ?? l.boxes.length} people`, layout: l })),
			skipped: roots.length - kept.length
		};
	}
	const gens = (n: number) => `${n} generation${n === 1 ? '' : 's'}`;
	switch (scope) {
		case 'person':
			return { charts: [{ title: `${name}’s close family`, note: 'Parents, partners and children', layout: layoutTree(ancestorTree(id, 1), descendantTree(id, 1)!) }], skipped: 0 };
		case 'family':
			return { charts: [{ title: `${name}’s family`, note: 'Parents, brothers and sisters, partners and children', layout: familyChart(id) }], skipped: 0 };
		case 'ancestors':
			return { charts: [{ title: `Ancestors of ${name}`, note: gens(up) + ' back', layout: layoutTree(ancestorTree(id, up), descendantTree(id, 0)!) }], skipped: 0 };
		case 'descendants':
			return { charts: [{ title: `Descendants of ${name}`, note: gens(down) + ' down', layout: layoutTree(null, descendantTree(id, down)!) }], skipped: 0 };
		default:
			return {
				charts: [{ title: `The family of ${name}`, note: `${gens(up)} up, ${gens(down)} down`, layout: layoutTree(ancestorTree(id, up), descendantTree(id, down)!) }],
				skipped: 0
			};
	}
}

/** Mirrors the profile page's family panel, so the printed wording matches the screen. */
function profileOf(id: number, user: SessionUser, ctx: KinContext, withMemories: boolean, me: PersonSummary): PrintProfile {
	const pf = parentFamilies(id);
	const linkIn = (f: FamilyView, child: number, slot: 0 | 1): Link => f.rels[child]?.[slot] ?? 'birth';
	const parents = pf.map((f) => ({
		people: ([f.partner1, f.partner2] as (PersonSummary | null)[])
			.map((p, i) => (p ? { person: p, word: cap(parentWord(linkIn(f, id, i as 0 | 1), p.sex)) } : null))
			.filter((x): x is Kinsman => !!x),
		note: f.partner1 && f.partner2 && PARENTS_NOTE[f.status] ? `${firstName(f.partner1)} and ${firstName(f.partner2)}: ${PARENTS_NOTE[f.status].toLowerCase()}` : ''
	}));
	const partners = partnerFamilies(id).map((f) => {
		const other = f.partner1_id === id ? f.partner2 : f.partner1;
		const slot = f.partner1_id === id ? 0 : 1;
		return {
			partner: other
				? { person: other, word: cap(partnerWord(f.status, other.sex)) + (hasMarriage(f.status) && f.marriage_date ? `, married ${formatDate(f.marriage_date)}` : '') }
				: null,
			children: f.children.map((c) => ({ person: c, word: cap(childWord(linkIn(f, c.id, slot as 0 | 1), c.sex)) }))
		};
	});
	const sibIds = [...new Set(pf.flatMap((f) => f.children.map((c) => c.id)).filter((c) => c !== id))];
	const sibPeople = getSummaries(sibIds);
	const siblings = sibIds
		.map((sid) => {
			const r = relate(ctx.kin, id, sid, ctx.sexOf);
			return { person: sibPeople.get(sid)!, word: cap(r && r.kind !== 'distant' ? r.term.replace('{own} ', '') : 'sibling') };
		})
		.filter((x) => x.person)
		.sort((a, b) => (a.person.birth_year ?? 9999) - (b.person.birth_year ?? 9999));
	const memories = withMemories
		? withAuthorRelations(listMemories(user, { personId: id, limit: 200 }), me).map((m) => ({
				id: m.id,
				kind: m.kind,
				title: m.title,
				html: m.html,
				caption: m.caption,
				when: whenText({ mode: m.happenedMode, happened: m.happened, time: m.happenedTime }),
				where: m.place.name,
				media: m.media.map((x) => ({ url: x.url, kind: x.kind, caption: x.caption })),
				pets: m.pets.map(petLabel),
				author: m.author.name,
				authorRelation: m.authorRelation
			}))
		: [];
	const first = (me ? nameParts(me).given.split(' ')[0] : '') || 'them';
	const pets = petsOf(id).map((pet) => {
		// "1998–2005" stays on one line
		const together = ownerYears(pet).replace('–', '\u2060–\u2060');
		return {
			name: petLabel(pet),
			icon: speciesIcon(pet.species),
			photo: pet.photo,
			meta: [kindText(pet), petYears(pet), together && together !== petYears(pet) ? `with ${first} ${together}` : ''].filter(Boolean).join(' · ')
		};
	});
	return { id, attributes: factsOf(id).attributes, moments: lifeOf(id).moments, parents, partners, siblings, pets, memories };
}

/** More profile pages than this are never built in one go. */
export const PROFILE_LIMIT = 500;

export function buildDocument(user: SessionUser, opts: Omit<PrintOptions, 'include'> & { include: Part[] | null }): PrintDoc {
	const ctx = kinContext();
	const id = opts.person;
	const ids = selectPeople(opts.scope, id, opts.up, opts.down, ctx);
	const include = opts.include ?? defaultParts(opts.scope, ids.length);
	const rows = rowsFor(ids);
	const rel = relationsTo(user.personId, ids, ctx);
	if (user.personId != null && rows.has(user.personId)) rel[user.personId] = 'You';
	const people = ids.map((x) => rows.get(x)).filter((r): r is Omit<PrintRow, 'relation'> => !!r).map((r) => ({ ...r, relation: rel[r.id] ?? '' }));

	const focus = id != null ? (getSummaries([id]).get(id) ?? null) : null;
	const name = focus ? fullName(focus) : '';
	const gens = (n: number) => `${n} generation${n === 1 ? '' : 's'}`;
	const count = `${people.length} ${people.length === 1 ? 'person' : 'people'}`;
	const head: Record<Scope, [string, string]> = {
		person: [name, 'Family tree profile'],
		family: [`${name} and family`, `Parents, partners, children and siblings · ${count}`],
		ancestors: [`Ancestors of ${name}`, `${gens(opts.up)} back · ${count}`],
		descendants: [`Descendants of ${name}`, `${gens(opts.down)} down · ${count}`],
		tree: [`The family of ${name}`, `Ancestors and descendants: ${gens(opts.up)} up, ${opts.down} down · ${count}`],
		everyone: ['Our family tree', `Everyone in the tree · ${count}`]
	};
	const [title, subtitle] = focus || opts.scope === 'everyone' ? head[opts.scope] : head.everyone;

	const { charts, skipped } = include.includes('chart') ? chartsFor(focus ? opts.scope : 'everyone', id, opts.up, opts.down, name) : { charts: [], skipped: 0 };
	// a one-person chart says nothing a profile page doesn't
	const usefulCharts = charts.filter((c) => c.layout.boxes.length > 1);

	const withMemories = include.includes('memories');
	const profiles = include.includes('profiles')
		? people.slice(0, PROFILE_LIMIT).map((p) => profileOf(p.id, user, ctx, withMemories, p))
		: [];
	const memoryCount = profiles.reduce((n, p) => n + p.memories.length, 0);
	return { focus, title, subtitle, people, charts: usefulCharts, skippedBranches: skipped, profiles, memoryCount, include };
}
