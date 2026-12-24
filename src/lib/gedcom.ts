import { parseDate } from './dates';
import { linkFromText, type Link } from './links.ts';
import { STATUS_GED, statusFromText, type CoupleStatus } from './couples.ts';

export interface GedEvent {
	date: string;
	iso: string | null;
	year: number | null;
	place: string;
}

/** Any dated or described event or fact: baptism, burial, residence, military service, religion… */
export interface GedFact {
	/** GEDCOM tag, e.g. BAPM, RESI, EVEN. */
	type: string;
	/** Human label, e.g. "Baptism", or the TYPE given for a custom event. */
	label: string;
	/** The fact itself where there is one ("Farmer", "Catholic", "United States Navy"). */
	value: string;
	date: string;
	iso: string | null;
	year: number | null;
	place: string;
	/** Notes, cause of death, age at the time… joined into one text. */
	note: string;
}

/** A photo or document the exporting program linked to. Only the reference travels in a .ged file, never the file. */
export interface GedMedia {
	file: string;
	title: string;
}

export interface GedPerson {
	xref: string;
	given: string;
	surname: string;
	suffix: string;
	sex: 'M' | 'F' | 'U';
	birth: GedEvent;
	death: GedEvent;
	deceased: boolean;
	occupation: string;
	notes: string;
	nickname: string;
	events: GedFact[];
	media: GedMedia[];
	/** Xrefs of families where this person is a spouse / child. */
	fams: string[];
	famc: string[];
}

export interface GedFamily {
	xref: string;
	partner1: string | null;
	partner2: string | null;
	children: string[];
	marriage: GedEvent;
	divorced: boolean;
	/** What the couple are to each other: from `_STAT`, else divorced when there's a DIV, else married. */
	status: CoupleStatus;
	events: GedFact[];
	media: GedMedia[];
	/** Children who are not this couple's birth children: child xref → [link to partner1, link to partner2]. */
	links: Record<string, [Link, Link]>;
}

export interface GedResult {
	persons: GedPerson[];
	families: GedFamily[];
	warnings: string[];
	source: string;
}

interface Node {
	tag: string;
	xref: string | null;
	value: string;
	children: Node[];
}

/** Decode raw bytes: UTF-8 (with/without BOM), UTF-16, falling back to Windows-1252 (covers ANSI; ANSEL is approximated). */
export function decodeGedcom(buf: Uint8Array): string {
	if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
		return new TextDecoder('utf-16le').decode(buf.subarray(2));
	}
	if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
		return new TextDecoder('utf-16be').decode(buf.subarray(2));
	}
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
	} catch {
		return new TextDecoder('windows-1252').decode(buf);
	}
}

const LINE = /^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/;

function buildTree(text: string, warnings: string[]): Node[] {
	const roots: Node[] = [];
	const stack: { level: number; node: Node }[] = [];
	const lines = text.split(/\r\n|\r|\n/);

	lines.forEach((line, i) => {
		if (!line.trim()) return;
		const m = LINE.exec(line);
		if (!m) {
			if (warnings.length < 50) warnings.push(`Line ${i + 1}: could not parse "${line.slice(0, 60)}"`);
			return;
		}
		const level = Number(m[1]);
		const tag = m[3].toUpperCase();
		const value = m[4] ?? '';

		// CONC / CONT continue the previous line's value.
		if ((tag === 'CONC' || tag === 'CONT') && stack.length) {
			const parent = stack[stack.length - 1].node;
			parent.value += (tag === 'CONT' ? '\n' : '') + value;
			return;
		}

		const node: Node = { tag, xref: m[2] ?? null, value, children: [] };
		while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
		if (level === 0 || stack.length === 0) {
			roots.push(node);
			stack.length = 0;
		} else {
			stack[stack.length - 1].node.children.push(node);
		}
		stack.push({ level, node });
	});
	return roots;
}

const child = (n: Node, tag: string) => n.children.find((c) => c.tag === tag);
const children = (n: Node, tag: string) => n.children.filter((c) => c.tag === tag);

function event(n: Node | undefined): GedEvent {
	if (!n) return { date: '', iso: null, year: null, place: '' };
	const d = parseDate(child(n, 'DATE')?.value);
	return { date: d.text, iso: d.iso, year: d.year, place: child(n, 'PLAC')?.value.trim() ?? '' };
}

function parseName(n: Node | undefined): { given: string; surname: string; suffix: string } {
	if (!n) return { given: '', surname: '', suffix: '' };
	const givn = child(n, 'GIVN')?.value.trim();
	const surn = child(n, 'SURN')?.value.trim();
	const nsfx = child(n, 'NSFX')?.value.trim();

	// "John Michael /Smith/ Jr"
	const m = /^([^/]*)\/([^/]*)\/?(.*)$/.exec(n.value);
	const given = givn ?? (m ? m[1] : n.value).trim();
	const surname = surn ?? (m ? m[2] : '').trim();
	const suffix = nsfx ?? (m ? m[3] : '').trim();
	return { given, surname, suffix };
}

const stripPtr = (s: string) => s.trim();

export const EVENT_LABELS: Record<string, string> = {
	BIRT: 'Birth', DEAT: 'Death', BAPM: 'Baptism', CHR: 'Christening', BURI: 'Burial', CREM: 'Cremation', ADOP: 'Adoption',
	BARM: 'Bar mitzvah', BASM: 'Bat mitzvah', BLES: 'Blessing', CHRA: 'Adult christening', CONF: 'Confirmation', FCOM: 'First communion',
	ORDN: 'Ordination', NATU: 'Naturalization', EMIG: 'Emigration', IMMI: 'Immigration', CENS: 'Census', PROB: 'Probate', WILL: 'Will',
	GRAD: 'Graduation', RETI: 'Retirement', RESI: 'Residence', EDUC: 'Education', OCCU: 'Occupation', RELI: 'Religion', NATI: 'Nationality',
	TITL: 'Title', DSCR: 'Description', PROP: 'Property', NCHI: 'Number of children', NMR: 'Number of marriages', CAST: 'Caste',
	MARR: 'Marriage', MARB: 'Marriage banns', MARC: 'Marriage contract', MARL: 'Marriage licence', MARS: 'Marriage settlement',
	ENGA: 'Engagement', DIV: 'Divorce', DIVF: 'Divorce filed', ANUL: 'Annulment',
	EVEN: 'Event', FACT: 'Fact', _MILT: 'Military service', _MILI: 'Military service', _MIL: 'Military service', MILI: 'Military service',
	CAUS: 'Cause of death', _DEG: 'Degree', _ELEC: 'Elected', _EMPLOY: 'Employment', _MDCL: 'Medical', _HEIG: 'Height', _WEIG: 'Weight', _FUN: 'Funeral'
};
// Never imported: identifiers and contact details (SSN, addresses, phone numbers, emails) are too sensitive to spread
// around a family website, and record-keeping tags carry nothing to show.
const SKIP = new Set(['NAME', 'SEX', 'FAMC', 'FAMS', 'NOTE', 'OBJE', 'CHAN', 'SOUR', 'RIN', 'REFN', 'RFN', 'AFN', 'SUBM', 'ASSO', 'ALIA', 'ANCI', 'DESI',
	'SSN', 'IDNO', 'ADDR', 'PHON', 'EMAIL', 'FAX', 'WWW', '_UID', '_UPD', '_PRIM', '_FSFTID', 'HUSB', 'WIFE', 'CHIL', 'CREA', '_FREL', '_MREL', 'SLGC', 'SLGS', 'BAPL', 'ENDL']);

const defaultLabel = (tag: string) => tag.replace(/^_/, '').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const resolveNote = (v: string, notes: Map<string, string>) => {
	const t = v.trim();
	return /^@[^@]+@$/.test(t) ? (notes.get(t) ?? '') : t;
};

function facts(r: Node, notes: Map<string, string>): GedFact[] {
	const out: GedFact[] = [];
	for (const n of r.children) {
		if (SKIP.has(n.tag)) continue;
		const known = n.tag in EVENT_LABELS;
		const dated = !!(child(n, 'DATE') || child(n, 'PLAC'));
		if (!known && !dated) continue; // unknown tags without a date or place are bookkeeping, not events
		const ev = event(n);
		const type = child(n, 'TYPE')?.value.trim() ?? '';
		const value = n.value.trim() === 'Y' ? '' : n.value.trim();
		const extra = [
			child(n, 'CAUS') && `Cause: ${child(n, 'CAUS')!.value.trim()}`,
			child(n, 'AGE') && `Age: ${child(n, 'AGE')!.value.trim()}`,
			...children(n, 'NOTE').map((x) => resolveNote(x.value, notes))
		].filter(Boolean);
		const label = type || EVENT_LABELS[n.tag] || defaultLabel(n.tag);
		if (!value && !ev.date && !ev.place && !extra.length && !known) continue;
		out.push({ type: n.tag, label, value, date: ev.date, iso: ev.iso, year: ev.year, place: ev.place, note: extra.join('\n') });
		// cause of death is also kept as its own detail, so it can be shown and edited
		const caus = n.tag === 'DEAT' ? child(n, 'CAUS')?.value.trim() : '';
		if (caus) out.push({ type: 'CAUS', label: 'Cause of death', value: caus, date: '', iso: null, year: null, place: '', note: '' });
	}
	return out;
}

function mediaOf(r: Node, objects: Map<string, Node>): GedMedia[] {
	return children(r, 'OBJE')
		.map((o) => (/^@[^@]+@$/.test(o.value.trim()) ? objects.get(o.value.trim()) : o))
		.filter((o): o is Node => !!o)
		.flatMap((o) => {
			const files = children(o, 'FILE');
			const title = child(o, 'TITL')?.value.trim() ?? '';
			return files.map((f) => ({ file: f.value.trim(), title: child(f, 'TITL')?.value.trim() || title }));
		})
		.filter((m) => m.file);
}

export function parseGedcom(text: string): GedResult {
	const warnings: string[] = [];
	const roots = buildTree(text, warnings);

	const notes = new Map<string, string>();
	const objects = new Map<string, Node>();
	for (const r of roots) {
		if (r.tag === 'NOTE' && r.xref) notes.set(r.xref, r.value);
		if (r.tag === 'OBJE' && r.xref) objects.set(r.xref, r);
	}

	const head = roots.find((r) => r.tag === 'HEAD');
	const headSour = head && child(head, 'SOUR');
	const source = (headSour && (child(headSour, 'NAME')?.value || headSour.value)) || '';

	const persons: GedPerson[] = [];
	const families: GedFamily[] = [];

	for (const r of roots) {
		if (r.tag === 'INDI' && r.xref) {
			const name = parseName(child(r, 'NAME'));
			const sexRaw = child(r, 'SEX')?.value.trim().toUpperCase();
			const death = child(r, 'DEAT');
			const noteTexts = children(r, 'NOTE').map((n) => {
				const v = n.value.trim();
				return /^@[^@]+@$/.test(v) ? (notes.get(v) ?? '') : v;
			});
			persons.push({
				xref: r.xref,
				...name,
				sex: sexRaw === 'M' || sexRaw === 'F' ? sexRaw : 'U',
				birth: event(child(r, 'BIRT')),
				death: event(death),
				deceased: !!death,
				occupation: child(r, 'OCCU')?.value.trim() ?? '',
				notes: noteTexts.filter(Boolean).join('\n\n'),
				nickname: child(child(r, 'NAME') ?? { tag: '', xref: null, value: '', children: [] }, 'NICK')?.value.trim() ?? '',
				events: facts(r, notes),
				media: mediaOf(r, objects),
				fams: children(r, 'FAMS').map((n) => stripPtr(n.value)),
				famc: children(r, 'FAMC').map((n) => stripPtr(n.value))
			});
		} else if (r.tag === 'FAM' && r.xref) {
			const husb = child(r, 'HUSB')?.value.trim() || null;
			const wife = child(r, 'WIFE')?.value.trim() || null;
			const divorced = !!child(r, 'DIV');
			const stat = statusFromText(child(r, '_STAT')?.value ?? '');
			families.push({
				xref: r.xref,
				partner1: husb,
				partner2: wife,
				children: children(r, 'CHIL').map((n) => n.value.trim()),
				marriage: event(child(r, 'MARR')),
				divorced: divorced || stat === 'divorced',
				status: stat ?? (divorced ? 'divorced' : 'married'),
				events: facts(r, notes),
				media: mediaOf(r, objects),
				links: {}
			});
		}
	}
	readLinks(roots, families);

	if (!persons.length) warnings.push('No individuals (INDI records) were found in this file.');
	return { persons, families, warnings, source };
}

/**
 * Adoption, fostering and step links, wherever the exporting program put them:
 *  - FAM › CHIL › _FREL / _MREL (Ancestry, Family Tree Maker, RootsMagic): one link per parent;
 *  - INDI › FAMC › PEDI (GEDCOM 5.5.1): both parents;
 *  - INDI › ADOP › FAMC › ADOP HUSB|WIFE|BOTH: which parents adopted.
 */
function readLinks(roots: Node[], families: GedFamily[]) {
	const fam = new Map(families.map((f) => [f.xref, f]));
	const set = (f: GedFamily | undefined, kid: string, slot: 0 | 1 | 'both', l: Link | null) => {
		if (!f || !l) return;
		const cur: [Link, Link] = f.links[kid] ?? ['birth', 'birth'];
		if (slot === 'both' || slot === 0) cur[0] = l;
		if (slot === 'both' || slot === 1) cur[1] = l;
		if (cur[0] === 'birth' && cur[1] === 'birth') delete f.links[kid];
		else f.links[kid] = cur;
	};
	for (const r of roots) {
		if (r.tag === 'INDI' && r.xref) {
			for (const fc of children(r, 'FAMC')) {
				const pedi = child(fc, 'PEDI')?.value;
				if (pedi) set(fam.get(stripPtr(fc.value)), r.xref, 'both', linkFromText(pedi));
			}
			for (const ad of children(r, 'ADOP')) {
				const fc = child(ad, 'FAMC');
				if (!fc) continue;
				const who = child(fc, 'ADOP')?.value.trim().toUpperCase();
				set(fam.get(stripPtr(fc.value)), r.xref, who === 'HUSB' ? 0 : who === 'WIFE' ? 1 : 'both', 'adopted');
			}
		}
	}
	// Per-parent links are the most specific, so they are read last.
	for (const r of roots) {
		if (r.tag !== 'FAM' || !r.xref) continue;
		const f = fam.get(r.xref);
		for (const c of children(r, 'CHIL')) {
			const kid = c.value.trim();
			const fr = child(c, '_FREL')?.value;
			const mr = child(c, '_MREL')?.value;
			if (fr) set(f, kid, 0, linkFromText(fr));
			if (mr) set(f, kid, 1, linkFromText(mr));
		}
	}
}

// ---------- export ----------

const gedName = (p: { given: string; surname: string; suffix: string }) =>
	`${p.given} /${p.surname}/${p.suffix ? ' ' + p.suffix : ''}`.trim();

function gedLine(level: number, tag: string, value: string, out: string[]) {
	const parts = (value ?? '').split(/\r\n|\r|\n/);
	out.push(`${level} ${tag} ${parts[0]}`.trimEnd());
	for (let i = 1; i < parts.length; i++) out.push(`${level + 1} CONT ${parts[i]}`.trimEnd());
}

export interface ExportPerson {
	id: number;
	given: string;
	surname: string;
	suffix: string;
	sex: string;
	birth_date: string | null;
	birth_place: string | null;
	death_date: string | null;
	death_place: string | null;
	deceased: number;
	occupation: string | null;
	notes: string | null;
	nickname?: string;
}
export interface ExportEvent {
	person_id: number | null;
	family_id: number | null;
	type: string;
	label: string;
	value: string;
	date: string;
	place: string;
	note: string;
}
export interface ExportPhoto {
	person_id: number | null;
	family_id: number | null;
	file: string;
	title: string;
}
export interface ExportFamily {
	id: number;
	partner1_id: number | null;
	partner2_id: number | null;
	marriage_date: string | null;
	marriage_place: string | null;
	divorced: number;
	status?: CoupleStatus;
}

export function buildGedcom(
	persons: ExportPerson[],
	families: ExportFamily[],
	childLinks: { family_id: number; person_id: number; rel1?: Link; rel2?: Link }[],
	events: ExportEvent[] = [],
	photos: ExportPhoto[] = []
): string {
	const byOwner = <T extends { person_id: number | null; family_id: number | null }>(list: T[]) => {
		const m = new Map<string, T[]>();
		for (const x of list) {
			const k = x.person_id != null ? `I${x.person_id}` : `F${x.family_id}`;
			m.set(k, [...(m.get(k) ?? []), x]);
		}
		return m;
	};
	const eventsOf = byOwner(events);
	const photosOf = byOwner(photos);
	// Birth, death and marriage are written from the main fields; everything else from the events table.
	const MAIN = new Set(['BIRT', 'DEAT', 'MARR', 'DIV', 'CAUS']);
	const writeExtras = (key: string, main: { occupation?: string | null }) => {
		for (const e of eventsOf.get(key) ?? []) {
			if (MAIN.has(e.type)) continue;
			if (e.type === 'OCCU' && e.value === main.occupation && !e.date && !e.place) continue;
			const tag = /^_?[A-Z0-9]{3,15}$/.test(e.type) ? e.type : 'EVEN';
			gedLine(1, tag, e.value, out);
			// the name goes in TYPE whenever it says more than the tag does ("Hair color" for a DSCR)
			if (tag === 'EVEN' || tag === 'FACT' || (e.label && e.label !== (EVENT_LABELS[tag] ?? defaultLabel(tag)))) gedLine(2, 'TYPE', e.label, out);
			if (e.date) gedLine(2, 'DATE', e.date, out);
			if (e.place) gedLine(2, 'PLAC', e.place, out);
			if (e.note) gedLine(2, 'NOTE', e.note, out);
		}
		for (const ph of photosOf.get(key) ?? []) {
			out.push('1 OBJE');
			gedLine(2, 'FILE', ph.file, out);
			if (ph.title) gedLine(3, 'TITL', ph.title, out);
		}
	};

	const out: string[] = ['0 HEAD', '1 SOUR FamilyTree', '2 NAME Family Tree Manager', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8'];

	const famsOf = new Map<number, number[]>();
	const famcOf = new Map<number, number[]>();
	for (const f of families) {
		for (const id of [f.partner1_id, f.partner2_id]) {
			if (id != null) famsOf.set(id, [...(famsOf.get(id) ?? []), f.id]);
		}
	}
	const kidsOf = new Map<number, number[]>();
	const linkOf = new Map(childLinks.map((c) => [`${c.family_id}:${c.person_id}`, [c.rel1 ?? 'birth', c.rel2 ?? 'birth'] as [Link, Link]]));
	const REL_WORD: Record<Link, string> = { birth: 'Natural', adopted: 'Adopted', foster: 'Foster', step: 'Step', guardian: 'Guardian' };
	for (const c of childLinks) {
		famcOf.set(c.person_id, [...(famcOf.get(c.person_id) ?? []), c.family_id]);
		kidsOf.set(c.family_id, [...(kidsOf.get(c.family_id) ?? []), c.person_id]);
	}

	for (const p of persons) {
		out.push(`0 @I${p.id}@ INDI`);
		gedLine(1, 'NAME', gedName(p), out);
		if (p.nickname) gedLine(2, 'NICK', p.nickname, out);
		if (p.sex === 'M' || p.sex === 'F') out.push(`1 SEX ${p.sex}`);
		if (p.birth_date || p.birth_place) {
			out.push('1 BIRT');
			if (p.birth_date) gedLine(2, 'DATE', p.birth_date, out);
			if (p.birth_place) gedLine(2, 'PLAC', p.birth_place, out);
		}
		const cause = (eventsOf.get(`I${p.id}`) ?? []).find((e) => e.type === 'CAUS')?.value;
		if (p.death_date || p.death_place || p.deceased || cause) {
			out.push(p.death_date || p.death_place || cause ? '1 DEAT' : '1 DEAT Y');
			if (p.death_date) gedLine(2, 'DATE', p.death_date, out);
			if (p.death_place) gedLine(2, 'PLAC', p.death_place, out);
			if (cause) gedLine(2, 'CAUS', cause, out);
		}
		if (p.occupation) gedLine(1, 'OCCU', p.occupation, out);
		if (p.notes) gedLine(1, 'NOTE', p.notes, out);
		writeExtras(`I${p.id}`, p);
		for (const f of famsOf.get(p.id) ?? []) out.push(`1 FAMS @F${f}@`);
		for (const f of famcOf.get(p.id) ?? []) {
			out.push(`1 FAMC @F${f}@`);
			const [a, b] = linkOf.get(`${f}:${p.id}`) ?? ['birth', 'birth'];
			if (a === b && (a === 'adopted' || a === 'foster')) out.push(`2 PEDI ${a}`);
		}
	}

	for (const f of families) {
		out.push(`0 @F${f.id}@ FAM`);
		if (f.partner1_id != null) out.push(`1 HUSB @I${f.partner1_id}@`);
		if (f.partner2_id != null) out.push(`1 WIFE @I${f.partner2_id}@`);
		for (const id of kidsOf.get(f.id) ?? []) {
			out.push(`1 CHIL @I${id}@`);
			const [a, b] = linkOf.get(`${f.id}:${id}`) ?? ['birth', 'birth'];
			if (a !== 'birth' || b !== 'birth') {
				if (f.partner1_id != null) out.push(`2 _FREL ${REL_WORD[a]}`);
				if (f.partner2_id != null) out.push(`2 _MREL ${REL_WORD[b]}`);
			}
		}
		if (f.marriage_date || f.marriage_place) {
			out.push('1 MARR');
			if (f.marriage_date) gedLine(2, 'DATE', f.marriage_date, out);
			if (f.marriage_place) gedLine(2, 'PLAC', f.marriage_place, out);
		}
		if (f.divorced) out.push('1 DIV Y');
		if (f.status && f.status !== 'married') out.push(`1 _STAT ${STATUS_GED[f.status]}`);
		writeExtras(`F${f.id}`, {});
	}
	out.push('0 TRLR');
	return out.join('\n') + '\n';
}
