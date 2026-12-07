/**
 * Merging a second GEDCOM file into the tree.
 *
 * Two files of the same family overlap: the same people appear in both, and each file knows things the other
 * doesn't (Ingrid's parents are in one file, her husband's family in the other). A merge:
 *   1. matches people in the file to people already in the tree, first by name + birth date, then through family
 *      (an unmatched person whose parent or partner was matched, and who has the right first name);
 *   2. adds everyone else as new people;
 *   3. fills in blanks on matched people (never overwriting what is already there — differences are reported);
 *   4. adds the relationships and life events the tree doesn't have yet.
 *
 * The same code produces the preview: it runs in a transaction that is rolled back.
 */
import type { GedFamily, GedPerson, GedResult } from '#lib/gedcom.ts';
import { fullName } from '#lib/people-format.ts';
import { getDb } from './db';
import { addFacts, insertPerson, startImport } from './importer';
import { mergeDuplicateCouples } from './people';
import { strongest, type Link } from '#lib/links.ts';
import { STATUS_GED, type CoupleStatus } from '#lib/couples.ts';

interface DbPerson {
	id: number;
	given: string;
	surname: string;
	sex: 'M' | 'F' | 'U';
	birth_date: string | null;
	birth_iso: string | null;
	birth_year: number | null;
	birth_place: string | null;
	death_date: string | null;
	death_iso: string | null;
	death_year: number | null;
	death_place: string | null;
	deceased: number;
	occupation: string | null;
	notes: string | null;
	nickname: string;
}

export interface MatchRow {
	xref: string;
	personId: number;
	fileName: string;
	fileLife: string;
	treeName: string;
	treeLife: string;
	how: 'name and birth date' | 'name and birth year' | 'family';
}

export interface MergeReport {
	matched: MatchRow[];
	added: { xref: string; name: string; life: string }[];
	links: string[];
	filled: string[];
	conflicts: string[];
	events: number;
	photos: number;
	familiesAdded: number;
	familiesUpdated: number;
	source: string;
	warnings: string[];
}

// ---------- matching ----------

const fold = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[()]/g, ' ')
		.replace(/[^\p{L}\p{N} ]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
/** Given-name words. Words in brackets are alternatives ("Euphemia (Adelaide)") and are kept. */
const givenTokens = (s: string) => fold(s).split(' ').filter(Boolean);
const mainGiven = (s: string) => givenTokens(s.replace(/\(.*?\)/g, ' '));
const surnameKey = (s: string) => fold(s.replace(/\(.*?\)/g, ' ')).replace(/ /g, '');

function sameGiven(a: string, b: string) {
	const x = mainGiven(a);
	const y = mainGiven(b);
	if (!x.length || !y.length) return !x.length && !y.length; // "Unknown" with no first name matches only the same
	if (x[0] !== y[0]) return false;
	// "Henry" vs "Henry John" is fine; "Henry John" vs "Henry Paul" is not
	const [short, long] = x.length <= y.length ? [x, y] : [y, x];
	return short.every((t) => long.includes(t));
}

function editDistance(a: string, b: string) {
	if (a === b) return 0;
	let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		prev = cur;
	}
	return prev[b.length];
}
const nearly = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1));

/**
 * Looser first-name test for people already tied to a matched relative: allows spelling variants
 * (Nickolas/Nicholas, Lorenz/Lornz, Katherine/Katharina) and bracketed alternatives (Adeliade ~ "Euphemia (Adelaide)").
 */
function similarGiven(a: string, b: string) {
	if (sameGiven(a, b)) return true;
	const x = givenTokens(a);
	const y = givenTokens(b);
	return x.some((t) => y.some((u) => nearly(t, u)));
}

/** Same person, judged from names alone, for someone tied to a matched relative. */
function similarName(g: GedPerson, d: DbPerson) {
	// Without a first name ("Unknown"), the surname has to agree instead.
	if (!mainGiven(g.given).length || !mainGiven(d.given).length) return sameGiven(g.given, d.given) && nearly(surnameKey(g.surname), surnameKey(d.surname));
	return similarGiven(g.given, d.given);
}

type Birth = 'exact' | 'year' | 'unknown' | 'conflict';
function compareBirth(g: GedPerson, d: DbPerson): Birth {
	if (g.birth.iso && d.birth_iso) return g.birth.iso === d.birth_iso ? 'exact' : g.birth.year === d.birth_year ? 'year' : 'conflict';
	if (g.birth.year != null && d.birth_year != null) {
		if (Math.abs(g.birth.year - d.birth_year) > 1) return 'conflict';
		// "1792" in both files is as precise as either file gets
		return fold(g.birth.date) === fold(d.birth_date ?? '') ? 'exact' : 'year';
	}
	return 'unknown';
}

function compatible(g: GedPerson, d: DbPerson) {
	if (g.sex !== 'U' && d.sex !== 'U' && g.sex !== d.sex) return false;
	if (g.death.year != null && d.death_year != null && Math.abs(g.death.year - d.death_year) > 1) return false;
	return compareBirth(g, d) !== 'conflict';
}

/**
 * For someone tied to a matched relative: tolerate a one-year slip in the birth date when everything else agrees
 * (same day and month, or the same birthplace or date of death) — "30 NOV 1856" vs "30 NOV 1857" is a typo.
 */
function compatibleNearby(g: GedPerson, d: DbPerson) {
	if (compatible(g, d)) return true;
	if (g.sex !== 'U' && d.sex !== 'U' && g.sex !== d.sex) return false;
	if (g.death.year != null && d.death_year != null && Math.abs(g.death.year - d.death_year) > 1) return false;
	if (g.birth.year == null || d.birth_year == null || Math.abs(g.birth.year - d.birth_year) > 1) return false;
	const sameDay = !!g.birth.iso && !!d.birth_iso && g.birth.iso.slice(4) === d.birth_iso.slice(4);
	const samePlace = !!g.birth.place && fold(g.birth.place) === fold(d.birth_place ?? '');
	const sameDeath = !!g.death.iso && g.death.iso === d.death_iso;
	return sameDay || samePlace || sameDeath;
}

const lifeOf = (birth: string | null | undefined, death: string | null | undefined) =>
	[birth ? `b. ${birth}` : '', death ? `d. ${death}` : ''].filter(Boolean).join(', ');

export function matchPeople(parsed: GedResult, exclude: Set<string> = new Set()) {
	const db = getDb();
	const people = db.prepare('SELECT * FROM persons').all() as DbPerson[];
	const bySurname = new Map<string, DbPerson[]>();
	for (const d of people) bySurname.set(surnameKey(d.surname), [...(bySurname.get(surnameKey(d.surname)) ?? []), d]);
	const byId = new Map(people.map((d) => [d.id, d]));

	const match = new Map<string, { id: number; how: MatchRow['how'] }>();
	const taken = new Map<number, string>();

	// 1. name + birth
	const scored: { xref: string; id: number; score: number; how: MatchRow['how'] }[] = [];
	for (const g of parsed.persons) {
		if (exclude.has(g.xref) || !surnameKey(g.surname)) continue;
		const hits = (bySurname.get(surnameKey(g.surname)) ?? [])
			.filter((d) => sameGiven(g.given, d.given) && compatible(g, d))
			.map((d) => ({ d, birth: compareBirth(g, d) }))
			.filter((h) => h.birth === 'exact' || h.birth === 'year')
			.map((h) => ({ ...h, score: (h.birth === 'exact' ? 3 : 2) + (fold(g.given) === fold(h.d.given) ? 1 : 0) }))
			.sort((a, b) => b.score - a.score);
		if (!hits.length || (hits[1] && hits[1].score === hits[0].score)) continue; // none, or ambiguous
		scored.push({ xref: g.xref, id: hits[0].d.id, score: hits[0].score, how: hits[0].birth === 'exact' ? 'name and birth date' : 'name and birth year' });
	}
	scored.sort((a, b) => b.score - a.score);
	for (const s of scored) {
		if (taken.has(s.id)) continue;
		match.set(s.xref, { id: s.id, how: s.how });
		taken.set(s.id, s.xref);
	}

	// 2. through family: someone whose relative was matched, with the same first name, is the same person
	const gById = new Map(parsed.persons.map((p) => [p.xref, p]));
	const famByX = new Map(parsed.families.map((f) => [f.xref, f]));
	const kidsOfFam = (f: GedFamily) => [...new Set([...f.children, ...parsed.persons.filter((p) => p.famc.includes(f.xref)).map((p) => p.xref)])];
	const partnersOfFam = (f: GedFamily) => [f.partner1, f.partner2].filter((x): x is string => !!x);
	const dbParents = db.prepare('SELECT f.partner1_id AS a, f.partner2_id AS b FROM families f JOIN family_children c ON c.family_id = f.id WHERE c.person_id = ?');
	const dbChildren = db.prepare('SELECT c.person_id AS id FROM families f JOIN family_children c ON c.family_id = f.id WHERE f.partner1_id = ? OR f.partner2_id = ?');
	const dbPartners = db.prepare('SELECT CASE WHEN partner1_id = ? THEN partner2_id ELSE partner1_id END AS id FROM families WHERE partner1_id = ? OR partner2_id = ?');

	for (let round = 0; round < 100; round++) {
		let changed = false;
		for (const g of parsed.persons) {
			if (match.has(g.xref) || exclude.has(g.xref)) continue;
			const candidates = new Set<number>();
			// my parents in the file → their children in the tree
			for (const fx of g.famc) {
				const f = famByX.get(fx);
				for (const px of f ? partnersOfFam(f) : []) {
					const m = match.get(px);
					if (m) for (const r of dbChildren.all(m.id, m.id) as { id: number }[]) candidates.add(r.id);
				}
			}
			for (const fx of g.fams) {
				const f = famByX.get(fx);
				if (!f) continue;
				// my partner in the file → their partners in the tree
				for (const px of partnersOfFam(f)) {
					const m = px !== g.xref ? match.get(px) : undefined;
					if (m) for (const r of dbPartners.all(m.id, m.id, m.id) as { id: number | null }[]) if (r.id != null) candidates.add(r.id);
				}
				// my children in the file → their parents in the tree
				for (const cx of kidsOfFam(f)) {
					const m = match.get(cx);
					if (m) for (const r of dbParents.all(m.id) as { a: number | null; b: number | null }[]) for (const id of [r.a, r.b]) if (id != null) candidates.add(id);
				}
			}
			let hits = [...candidates]
				.map((id) => byId.get(id)!)
				.filter((d) => d && !taken.has(d.id) && similarName(g, d) && compatibleNearby(g, d));
			// "Mary" and "Mary 2" are both near "Mary": prefer the exact name, then the same name ignoring extras
			if (hits.length > 1) hits = hits.filter((d) => fold(d.given) === fold(g.given)).length ? hits.filter((d) => fold(d.given) === fold(g.given)) : hits.filter((d) => sameGiven(g.given, d.given));
			if (hits.length !== 1) continue;
			match.set(g.xref, { id: hits[0].id, how: 'family' });
			taken.set(hits[0].id, g.xref);
			changed = true;
		}
		if (!changed) break;
	}

	const rows: MatchRow[] = [...match].map(([xref, m]) => {
		const g = gById.get(xref)!;
		const d = byId.get(m.id)!;
		return {
			xref,
			personId: m.id,
			fileName: fullName(g),
			fileLife: lifeOf(g.birth.date, g.death.date),
			treeName: fullName(d),
			treeLife: lifeOf(d.birth_date, d.death_date),
			how: m.how
		};
	});
	return { match: new Map([...match].map(([x, m]) => [x, m.id])), rows, byId };
}

// ---------- applying ----------

class Rollback extends Error {}

/**
 * Merge a parsed file into the tree. With `dryRun` nothing is saved, and the report says what would happen.
 * `exclude` lists people (by their xref in the file) that must be added as new people rather than matched.
 */
export function mergeGedcom(
	parsed: GedResult,
	opts: { filename: string; userId: number | null; dryRun?: boolean; exclude?: Set<string> }
): MergeReport {
	const db = getDb();
	let report: MergeReport | null = null;
	try {
		db.transaction(() => {
			report = apply(parsed, opts);
			if (opts.dryRun) throw new Rollback();
		})();
	} catch (e) {
		if (!(e instanceof Rollback)) throw e;
	}
	return report!;
}

function apply(parsed: GedResult, opts: { filename: string; userId: number | null; exclude?: Set<string> }): MergeReport {
	const db = getDb();
	const { match, rows, byId } = matchPeople(parsed, opts.exclude);
	const importId = startImport(opts.filename, opts.userId, parsed.persons.length, parsed.families.length);
	const report: MergeReport = {
		matched: rows,
		added: [],
		links: [],
		filled: [],
		conflicts: [],
		events: 0,
		photos: 0,
		familiesAdded: 0,
		familiesUpdated: 0,
		source: parsed.source,
		warnings: [...parsed.warnings]
	};

	// --- people
	const idOf = new Map<string, number>();
	const nameOf = (id: number) => fullName(db.prepare('SELECT given, surname, suffix FROM persons WHERE id = ?').get(id) as { given: string; surname: string; suffix: string });
	for (const g of parsed.persons) {
		const existing = match.get(g.xref);
		if (existing == null) {
			const id = insertPerson(g, importId);
			idOf.set(g.xref, id);
			report.added.push({ xref: g.xref, name: fullName(g), life: lifeOf(g.birth.date, g.death.date) });
		} else {
			idOf.set(g.xref, existing);
			fillIn(byId.get(existing)!, g, report);
		}
		const n = addFacts({ person: idOf.get(g.xref)! }, g.events, g.media, importId);
		report.events += n.events;
		report.photos += n.photos;
	}

	// --- families
	const findCouple = db.prepare(
		'SELECT * FROM families WHERE (partner1_id = ? AND partner2_id = ?) OR (partner1_id = ? AND partner2_id = ?) ORDER BY id LIMIT 1'
	);
	const familiesOf = db.prepare('SELECT * FROM families WHERE partner1_id = ? OR partner2_id = ? ORDER BY id');
	const childIds = db.prepare('SELECT person_id AS id FROM family_children WHERE family_id = ?');
	const parentFamilies = db.prepare(
		'SELECT f.* FROM families f JOIN family_children c ON c.family_id = f.id WHERE c.person_id = ?'
	);
	const addChild = db.prepare('INSERT OR IGNORE INTO family_children (family_id, person_id, rel1, rel2) VALUES (?, ?, ?, ?)');
	const birthFamilyOf = db.prepare(
		`SELECT 1 FROM family_children c JOIN families f ON f.id = c.family_id
		  WHERE c.person_id = ? AND (f.partner1_id IS NULL OR c.rel1 = 'birth') AND (f.partner2_id IS NULL OR c.rel2 = 'birth') LIMIT 1`
	);
	/**
	 * A child can have birth parents and adoptive or step-parents, but only one set of birth parents: a second set
	 * of birth parents is reported instead of added.
	 */
	const blocked = (k: number, link: Link) => link === 'birth' && !!birthFamilyOf.get(k);
	const preexisting = (id: number) => byId.has(id);
	const conflictText = (k: number, partners: number[]) => {
		const names = (parentFamilies.all(k) as FamRow[])
			.map((p) => [p.partner1_id, p.partner2_id].filter((x): x is number => x != null).map(nameOf).join(' & '))
			.join('; ');
		return `${nameOf(k)} already has parents in the tree (${names}). The file says ${partners.map(nameOf).join(' & ') || 'unknown'}; the tree was left as it is.`;
	};

	type FamRow = { id: number; partner1_id: number | null; partner2_id: number | null; marriage_date: string | null; marriage_place: string | null; divorced: number; status: string };
	for (const f of parsed.families) {
		const partners = [f.partner1, f.partner2].map((x) => (x ? (idOf.get(x) ?? null) : null)).filter((x): x is number => x != null);
		const kids = [...new Set([...f.children, ...parsed.persons.filter((p) => p.famc.includes(f.xref)).map((p) => p.xref)])]
			.map((x) => idOf.get(x))
			.filter((x): x is number => x != null);
		if (!partners.length && !kids.length) continue;

		// Is this family already in the tree?
		let fam: FamRow | undefined;
		if (partners.length === 2) fam = findCouple.get(partners[0], partners[1], partners[1], partners[0]) as FamRow | undefined;
		if (!fam && partners.length) {
			// the same parent with (some of) the same children, recorded without the other partner
			// (either partner may be the one the tree already has)
			search: for (const [i, me] of partners.entries()) {
				const partner = partners[1 - i] ?? null;
				for (const cand of familiesOf.all(me, me) as FamRow[]) {
					const theirs = (childIds.all(cand.id) as { id: number }[]).map((r) => r.id);
					const other = cand.partner1_id === me ? cand.partner2_id : cand.partner1_id;
					if (!((other == null || partner == null) && kids.some((k) => theirs.includes(k)))) continue;
					fam = cand;
					if (other == null && partner != null) {
						const slot = cand.partner1_id === me ? 'partner2_id' : 'partner1_id';
						db.prepare(`UPDATE families SET ${slot} = ? WHERE id = ?`).run(partner, cand.id);
						report.links.push(`${nameOf(partner)} is now recorded as ${nameOf(me)}’s partner`);
					}
					break search;
				}
			}
		}

		// A one-parent family whose children all already have parents in the tree would say nothing new.
		// The file's link for each child to each of this family's people (HUSB / WIFE), by tree id.
		const fileLinks = new Map<number, Map<number, Link>>();
		for (const [kx, [l1, l2]] of Object.entries(f.links)) {
			const kid = idOf.get(kx);
			if (kid == null) continue;
			const m = new Map<number, Link>();
			const p1 = f.partner1 ? idOf.get(f.partner1) : undefined;
			const p2 = f.partner2 ? idOf.get(f.partner2) : undefined;
			if (p1 != null) m.set(p1, l1);
			if (p2 != null) m.set(p2, l2);
			fileLinks.set(kid, m);
		}
		const kidLink = (k: number) => strongest([...(fileLinks.get(k)?.values() ?? [])]);

		if (!fam && partners.length < 2 && kids.every((k) => blocked(k, kidLink(k)))) {
			for (const k of kids) report.conflicts.push(conflictText(k, partners));
			continue;
		}

		let famId: number;
		if (fam) {
			famId = fam.id;
			const sets: string[] = [];
			const args: (string | number)[] = [];
			if (!fam.marriage_date && f.marriage.date) sets.push('marriage_date = ?'), args.push(f.marriage.date);
			if (!fam.marriage_place && f.marriage.place) sets.push('marriage_place = ?'), args.push(f.marriage.place);
			// "married" is what every couple was before statuses existed, so a file that says more wins over it — unless
			// we have a marriage date, in which case only a divorce changes it.
			const status: CoupleStatus | null =
				fam.status !== 'married' ? null
				: f.divorced ? 'divorced'
				: !fam.marriage_date && !f.marriage.date && f.status !== 'married' && f.status !== 'unknown' ? f.status
				: null;
			if (status) sets.push('status = ?', 'divorced = ?'), args.push(status, status === 'divorced' ? 1 : 0);
			if (sets.length) {
				db.prepare(`UPDATE families SET ${sets.join(', ')} WHERE id = ?`).run(...args, famId);
				report.familiesUpdated++;
				if (partners.every(preexisting)) {
					const marr = [f.marriage.date, f.marriage.place].filter(Boolean).join(', ');
					const what = [marr && `marriage ${marr}`, status && STATUS_GED[status].toLowerCase()].filter(Boolean);
					report.filled.push(`${partners.map(nameOf).join(' & ')}: ${what.join(', ')}`);
				}
			}
		} else {
			famId = Number(
				db
					.prepare('INSERT INTO families (partner1_id, partner2_id, marriage_date, marriage_place, divorced, status, import_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
					.run(partners[0] ?? null, partners[1] ?? null, f.marriage.date || null, f.marriage.place || null, f.divorced ? 1 : 0, f.status, importId).lastInsertRowid
			);
			report.familiesAdded++;
			if (partners.length === 2 && partners.every(preexisting)) report.links.push(`${nameOf(partners[0])} & ${nameOf(partners[1])} are now recorded as partners`);
		}

		const already = new Set((childIds.all(famId) as { id: number }[]).map((r) => r.id));
		for (const k of kids) {
			if (already.has(k)) {
				// Fill in an adoption or step link the tree doesn't have (the tree's default is "birth").
				const lf = fileLinks.get(k);
				if (!lf) continue;
				const row = db.prepare('SELECT f.partner1_id AS a, f.partner2_id AS b, c.rel1, c.rel2 FROM families f JOIN family_children c ON c.family_id = f.id WHERE f.id = ? AND c.person_id = ?').get(famId, k) as { a: number | null; b: number | null; rel1: Link; rel2: Link };
				const n1 = row.rel1 === 'birth' && row.a != null ? (lf.get(row.a) ?? 'birth') : row.rel1;
				const n2 = row.rel2 === 'birth' && row.b != null ? (lf.get(row.b) ?? 'birth') : row.rel2;
				if (n1 !== row.rel1 || n2 !== row.rel2) {
					db.prepare('UPDATE family_children SET rel1 = ?, rel2 = ? WHERE family_id = ? AND person_id = ?').run(n1, n2, famId, k);
					const BY: Record<Link, string> = { birth: 'birth child of', adopted: 'adopted by', step: 'stepchild of', foster: 'foster child of', guardian: 'ward of' };
					const who = ([[row.a, n1, row.rel1], [row.b, n2, row.rel2]] as [number | null, Link, Link][])
						.filter(([id, n, o]) => id != null && n !== o)
						.map(([id, n]) => `${BY[n]} ${nameOf(id!)}`);
					report.filled.push(`${nameOf(k)}: ${who.join(', ')}`);
				}
				continue;
			}
			// Don't give someone a second set of parents: report it instead.
			const link = kidLink(k);
			if (blocked(k, link)) {
				report.conflicts.push(conflictText(k, partners));
				continue;
			}
			const row = db.prepare('SELECT partner1_id AS a, partner2_id AS b FROM families WHERE id = ?').get(famId) as { a: number | null; b: number | null };
			const lf = fileLinks.get(k);
			addChild.run(famId, k, (row.a != null && lf?.get(row.a)) || 'birth', (row.b != null && lf?.get(row.b)) || 'birth');
			if (preexisting(k) || partners.some(preexisting)) {
				const word = link === 'adopted' ? 'adopted child' : link === 'step' ? 'stepchild' : link === 'foster' ? 'foster child' : link === 'guardian' ? 'ward' : 'child';
				report.links.push(`${nameOf(k)} → ${word} of ${partners.map(nameOf).join(' & ') || 'an unknown parent'}`);
			}
		}
		const n = addFacts({ family: famId }, f.events, f.media, importId);
		report.events += n.events;
		report.photos += n.photos;
	}

	db.prepare('UPDATE imports SET people = ?, families = ? WHERE id = ?').run(report.added.length, report.familiesAdded, importId);
	mergeDuplicateCouples();
	return report;
}

/** Fill blanks on a matched person from the file. Existing values always win; differences are reported. */
function fillIn(d: DbPerson, g: GedPerson, report: MergeReport) {
	const db = getDb();
	const name = fullName(d);
	const sets: string[] = [];
	const args: (string | number | null)[] = [];
	const filled: string[] = [];
	const set = (col: string, v: string | number | null, what?: string) => {
		sets.push(`${col} = ?`);
		args.push(v);
		if (what) filled.push(what);
	};

	if (!d.birth_date && g.birth.date) {
		set('birth_date', g.birth.date, `born ${g.birth.date}`);
		set('birth_iso', g.birth.iso);
		set('birth_year', g.birth.year);
	} else if (d.birth_date && g.birth.date && !d.birth_iso && g.birth.iso && g.birth.year === d.birth_year) {
		// "1871" in the tree, "15 JUL 1871" in the file: the file is more precise
		set('birth_date', g.birth.date, `birth date ${g.birth.date} (was ${d.birth_date})`);
		set('birth_iso', g.birth.iso);
	} else if (d.birth_date && g.birth.date && d.birth_iso && g.birth.iso && d.birth_iso !== g.birth.iso) {
		report.conflicts.push(`${name}: born ${d.birth_date} in the tree, ${g.birth.date} in the file. Kept ${d.birth_date}.`);
	}
	if (!d.birth_place && g.birth.place) set('birth_place', g.birth.place, `birthplace ${g.birth.place}`);
	if (!d.death_date && g.death.date) {
		set('death_date', g.death.date, `died ${g.death.date}`);
		set('death_iso', g.death.iso);
		set('death_year', g.death.year);
	} else if (d.death_date && g.death.date && d.death_iso && g.death.iso && d.death_iso !== g.death.iso) {
		report.conflicts.push(`${name}: died ${d.death_date} in the tree, ${g.death.date} in the file. Kept ${d.death_date}.`);
	}
	if (!d.death_place && g.death.place) set('death_place', g.death.place, `place of death ${g.death.place}`);
	if (!d.deceased && g.deceased) set('deceased', 1, d.death_date || g.death.date ? undefined : 'marked as deceased');
	if (d.sex === 'U' && g.sex !== 'U') set('sex', g.sex, `sex ${g.sex === 'M' ? 'male' : 'female'}`);
	if (!d.occupation && g.occupation) set('occupation', g.occupation, `occupation ${g.occupation}`);
	if (!d.nickname && g.nickname) set('nickname', g.nickname, `nickname “${g.nickname}”`);
	// Notes often differ only in line wrapping between programs; compare without whitespace.
	const squash = (x: string) => x.replace(/\s+/g, '').toLowerCase();
	if (g.notes && !squash(d.notes ?? '').includes(squash(g.notes))) {
		set('notes', d.notes ? `${d.notes}\n\n${g.notes}` : g.notes, 'notes');
	}
	if (sets.length) {
		db.prepare(`UPDATE persons SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...args, d.id);
		if (filled.length) report.filled.push(`${name}: ${filled.join(', ')}`);
	}
}

// ---------- uploads waiting for confirmation ----------

const pending = new Map<string, { parsed: GedResult; filename: string; userId: number; expires: number }>();

export function holdUpload(parsed: GedResult, filename: string, userId: number): string {
	const now = Date.now();
	for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
	const token = crypto.randomUUID();
	pending.set(token, { parsed, filename, userId, expires: now + 60 * 60_000 });
	return token;
}

export function takeUpload(token: string, userId: number) {
	const p = pending.get(token);
	if (!p || p.userId !== userId || p.expires < Date.now()) return null;
	return p;
}

export function dropUpload(token: string) {
	pending.delete(token);
}
