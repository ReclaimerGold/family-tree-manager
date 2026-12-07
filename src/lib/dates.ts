const MONTHS = [
	'JAN',
	'FEB',
	'MAR',
	'APR',
	'MAY',
	'JUN',
	'JUL',
	'AUG',
	'SEP',
	'OCT',
	'NOV',
	'DEC'
];

export interface ParsedDate {
	/** Normalised text (GEDCOM style when we understood it, otherwise what was typed). */
	text: string;
	/** YYYY-MM-DD, only when day, month and year are all known and unqualified. */
	iso: string | null;
	/** Best-guess year, used for sorting and display. */
	year: number | null;
}

const EMPTY: ParsedDate = { text: '', iso: null, year: null };

function monthIndex(token: string): number {
	const t = token.slice(0, 3).toUpperCase();
	return MONTHS.indexOf(t);
}

function validDay(y: number, m: number, d: number): boolean {
	const dt = new Date(Date.UTC(y, m, d));
	return dt.getUTCFullYear() === y && dt.getUTCMonth() === m && dt.getUTCDate() === d;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/**
 * Understands the dates people actually have in family trees:
 * "12 JAN 1900", "Jan 12, 1900", "1900-01-12", "JAN 1900", "1900",
 * qualified ("ABT 1850", "BEF 1900") and ranges ("BET 1900 AND 1910").
 * Anything unrecognised is kept verbatim with no iso/year.
 */
export function parseDate(input: string | null | undefined): ParsedDate {
	const raw = (input ?? '').trim().replace(/\s+/g, ' ');
	if (!raw) return EMPTY;

	const upper = raw.toUpperCase();

	// ISO 8601
	let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(upper);
	if (m) {
		const [y, mo, d] = [+m[1], +m[2] - 1, +m[3]];
		if (validDay(y, mo, d)) {
			return { text: `${d} ${MONTHS[mo]} ${y}`, iso: `${pad(y, 4)}-${pad(mo + 1)}-${pad(d)}`, year: y };
		}
		return { text: raw, iso: null, year: null };
	}

	// Ranges / qualifiers: keep the text, take the first year found.
	const qualified =
		/^(ABT|ABOUT|CIRCA|C\.|CAL|EST|BEF|BEFORE|AFT|AFTER|BET|BETWEEN|FROM|TO|INT)\b/.test(upper) ||
		upper.startsWith('~');
	if (qualified) {
		const y = /\b(\d{3,4})\b/.exec(upper);
		return { text: upper, iso: null, year: y ? +y[1] : null };
	}

	// D MON YYYY  |  MON D, YYYY  |  MON YYYY  |  YYYY
	m = /^(\d{1,2}) ([A-Z]{3,9})\.? (\d{3,4})$/.exec(upper);
	if (m && monthIndex(m[2]) >= 0) {
		const [d, mo, y] = [+m[1], monthIndex(m[2]), +m[3]];
		if (validDay(y, mo, d)) {
			return { text: `${d} ${MONTHS[mo]} ${y}`, iso: `${pad(y, 4)}-${pad(mo + 1)}-${pad(d)}`, year: y };
		}
		return { text: raw, iso: null, year: null };
	}
	m = /^([A-Z]{3,9})\.? (\d{1,2}),? (\d{3,4})$/.exec(upper);
	if (m && monthIndex(m[1]) >= 0) {
		const [mo, d, y] = [monthIndex(m[1]), +m[2], +m[3]];
		if (validDay(y, mo, d)) {
			return { text: `${d} ${MONTHS[mo]} ${y}`, iso: `${pad(y, 4)}-${pad(mo + 1)}-${pad(d)}`, year: y };
		}
		return { text: raw, iso: null, year: null };
	}
	m = /^([A-Z]{3,9})\.? (\d{3,4})$/.exec(upper);
	if (m && monthIndex(m[1]) >= 0) {
		return { text: `${MONTHS[monthIndex(m[1])]} ${+m[2]}`, iso: null, year: +m[2] };
	}
	m = /^(\d{3,4})$/.exec(upper);
	if (m) return { text: m[1], iso: null, year: +m[1] };

	// Numeric day/month/year: only certain when one number can't be a month ("25/12/2019", "12/25/2019"); otherwise
	// ("04-06-2019": April or June?) keep what was typed, but the year is still known.
	m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(upper);
	if (m) {
		const [a, b, y] = [+m[1], +m[2], +m[3]];
		const dm = a > 12 && b <= 12 ? [a, b - 1] : b > 12 && a <= 12 ? [b, a - 1] : null;
		if (dm && validDay(y, dm[1], dm[0])) return { text: `${dm[0]} ${MONTHS[dm[1]]} ${y}`, iso: `${pad(y, 4)}-${pad(dm[1] + 1)}-${pad(dm[0])}`, year: y };
		return { text: raw, iso: null, year: y };
	}

	return { text: raw, iso: null, year: null };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const QUALIFIERS: Record<string, string> = {
	ABT: 'about', ABOUT: 'about', CIRCA: 'about', 'C.': 'about', CAL: 'about', EST: 'about', '~': 'about',
	BEF: 'before', BEFORE: 'before', AFT: 'after', AFTER: 'after', BET: 'between', BETWEEN: 'between', AND: 'and', FROM: 'from', TO: 'to', INT: ''
};

/** A stored (GEDCOM-style) date as people write it: "14 JUL 1995" → "14 Jul 1995", "ABT 1850" → "about 1850". */
export function formatDate(text: string | null | undefined): string {
	const t = (text ?? '').trim();
	if (!t) return '';
	return t
		.split(/\s+/)
		.map((tok) => {
			const u = tok.toUpperCase();
			if (u in QUALIFIERS) return QUALIFIERS[u];
			const bare = u.replace(/\.$/, '');
			const i = MONTHS.indexOf(bare) >= 0 ? MONTHS.indexOf(bare) : FULL_MONTHS.indexOf(bare);
			return i >= 0 ? MONTH_NAMES[i] : tok;
		})
		.filter(Boolean)
		.join(' ');
}

/** Whole years between an ISO date of birth and `today`. */
export function ageOn(dobIso: string, today: Date = new Date()): number {
	const [y, m, d] = dobIso.split('-').map(Number);
	let age = today.getUTCFullYear() - y;
	const beforeBirthday =
		today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
	if (beforeBirthday) age -= 1;
	return age;
}

export function isValidIsoDate(s: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
	return !!m && validDay(+m[1], +m[2] - 1, +m[3]);
}

// ---------- structured dates (the date picker) ----------
// Every date typed into the site is stored in one standard (GEDCOM) form: "14 JUL 1995", "JUL 1995", "1995",
// "ABT 1850", "BEF 1900", "AFT 1900", "BET 1850 AND 1860", "FROM 1900 TO 1910".

export type Qualifier = '' | 'ABT' | 'BEF' | 'AFT' | 'BET' | 'FROM';
export interface DatePiece {
	d: string;
	m: string; // '' or JAN..DEC
	y: string;
}
export interface DateParts {
	q: Qualifier;
	a: DatePiece;
	b: DatePiece;
}
export const QUALIFIER_LABELS: Record<Qualifier, string> = { '': 'On', ABT: 'About', BEF: 'Before', AFT: 'After', BET: 'Between', FROM: 'From' };
export { MONTHS, MONTH_NAMES };
const EMPTY_PIECE: DatePiece = { d: '', m: '', y: '' };

const QMAP: Record<string, Qualifier> = {
	ABT: 'ABT', ABOUT: 'ABT', CIRCA: 'ABT', 'C.': 'ABT', CA: 'ABT', 'CA.': 'ABT', CAL: 'ABT', EST: 'ABT', '~': 'ABT',
	BEF: 'BEF', BEFORE: 'BEF', AFT: 'AFT', AFTER: 'AFT', BET: 'BET', BETWEEN: 'BET', FROM: 'FROM'
};

function readPiece(s: string): DatePiece | null {
	const t = s.trim();
	if (!t) return null;
	const n = parseDate(t); // understands "Jan 12, 1900", "1900-01-12", unambiguous numeric dates…
	const m = /^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})$/.exec(n.text.toUpperCase());
	if (!m) return null;
	if (m[1] && !m[2]) return null;
	if (m[2] && MONTHS.indexOf(m[2]) < 0) return null;
	return { d: m[1] ? String(+m[1]) : '', m: m[2] ?? '', y: String(+m[3]) };
}

/** Splits a stored date into the picker's parts; null when it isn't a date we can read. */
export function dateParts(text: string | null | undefined): DateParts | null {
	const t = (text ?? '').trim().replace(/\s+/g, ' ');
	if (!t) return { q: '', a: { ...EMPTY_PIECE }, b: { ...EMPTY_PIECE } };
	const u = t.toUpperCase().replace(/^~\s*/, '~ ');
	const [first, ...rest] = u.split(' ');
	const q = QMAP[first];
	if (!q) {
		const a = readPiece(t);
		return a ? { q: '', a, b: { ...EMPTY_PIECE } } : null;
	}
	const body = rest.join(' ');
	if (q === 'BET') {
		const [x, y] = body.split(/ (?:AND|-|TO) /);
		const a = readPiece(x ?? '');
		const b = readPiece(y ?? '');
		return a && b ? { q, a, b } : null;
	}
	if (q === 'FROM') {
		const [x, y] = body.split(/ TO /);
		const a = readPiece(x ?? '');
		const b = y ? readPiece(y) : { ...EMPTY_PIECE };
		return a && b ? { q, a, b } : null;
	}
	const a = readPiece(body);
	return a ? { q, a, b: { ...EMPTY_PIECE } } : null;
}

const piece = (p: DatePiece) => [p.d && String(+p.d), p.m, p.y && String(+p.y)].filter(Boolean).join(' ');

/** The standard text for the picker's parts ('' when no year has been given). */
export function composeDate(p: DateParts): string {
	const a = piece(p.a);
	if (!p.a.y) return '';
	switch (p.q) {
		case 'ABT':
		case 'BEF':
		case 'AFT':
			return `${p.q} ${a}`;
		case 'BET':
			return p.b.y ? `BET ${a} AND ${piece(p.b)}` : a;
		case 'FROM':
			return p.b.y ? `FROM ${a} TO ${piece(p.b)}` : `FROM ${a}`;
		default:
			return a;
	}
}

/** Rewrites any date we can read into the standard form; anything else is returned as it was. */
export function normalizeDate(text: string | null | undefined): string {
	const p = dateParts(text);
	return p ? composeDate(p) : (text ?? '').trim();
}

function pieceProblem(p: DatePiece, which: '' | 'first' | 'second', today: Date): string | null {
	const pre = which ? `The ${which} date: ` : '';
	const fix = (s: string) => (pre ? pre + s : s[0].toUpperCase() + s.slice(1));
	if (!p.y) return p.d || p.m ? fix('add the year') : null;
	if (!/^\d{3,4}$/.test(p.y)) return fix('the year needs all four digits');
	const y = +p.y;
	const future = which ? `The ${which} date is in the future` : 'That date is in the future';
	if (y > today.getFullYear()) return future;
	if (p.d && !p.m) return fix('add the month too, or leave the day empty');
	if (p.d) {
		const mi = MONTHS.indexOf(p.m);
		if (!/^\d{1,2}$/.test(p.d) || !validDay(y, mi, +p.d)) return fix(`there’s no ${p.d} ${MONTH_NAMES[mi]} in ${y}`);
		if (new Date(Date.UTC(y, mi, +p.d)) > today) return future;
	}
	return null;
}

const pieceKey = (p: DatePiece) => `${p.y.padStart(4, '0')}-${String(MONTHS.indexOf(p.m) + 1).padStart(2, '0')}-${(p.d || '0').padStart(2, '0')}`;

/** What's wrong with picker parts (or null). */
export function partsProblem(p: DateParts, today = new Date()): string | null {
	const second = p.q === 'BET' || p.q === 'FROM';
	const pa = pieceProblem(p.a, second ? 'first' : '', today);
	if (pa) return pa;
	if (!second || !p.b.y) return p.q === 'BET' && p.a.y ? 'Add the second date, or choose “On”' : null;
	const pb = pieceProblem(p.b, 'second', today);
	if (pb) return pb;
	if (pieceKey(p.b) <= pieceKey(p.a)) return 'The second date should come after the first';
	return null;
}

/** What's wrong with a stored or typed date, in words (null when it's fine or empty). */
export function dateProblem(text: string | null | undefined, today = new Date()): string | null {
	const t = (text ?? '').trim();
	if (!t) return null;
	const p = dateParts(t);
	if (!p) {
		if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(t)) return `“${t}” could be read two ways (day/month or month/day)`;
		if (/[A-Z]{3,9}\.? \d{1,2}$/i.test(t)) return `“${t}”: the year needs all four digits`;
		if (!/\d{3,4}/.test(t)) return `“${t}” has no year`;
		return `“${t}” isn’t a date we can read`;
	}
	return partsProblem(p, today);
}

/** For "04-06-2019": the two dates it could mean, as standard text. */
export function ambiguousChoices(text: string): string[] {
	const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim());
	if (!m) return [];
	const [a, b, y] = [+m[1], +m[2], +m[3]];
	const out: string[] = [];
	for (const [d, mo] of [[a, b], [b, a]]) if (mo >= 1 && mo <= 12 && validDay(y, mo - 1, d)) out.push(`${d} ${MONTHS[mo - 1]} ${y}`);
	return [...new Set(out)];
}
