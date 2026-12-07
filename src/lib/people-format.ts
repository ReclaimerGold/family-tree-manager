import { ageOn } from './dates.ts';

// Client-safe formatting helpers (the server module imports the database).
// ---------- names ----------
// Imported names are often messy: "Erik, Johan", "Anna  Marie", ALL-CAPS surnames (an old GEDCOM habit).
// Stored values are left alone; these helpers only tidy what is shown.

const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'du', 'la', 'le', 'ten', 'ter', 'zu', 'y']);

/** "HALVORSEN" → "Halvorsen", "O'BRIEN" → "O'Brien", "MCDONALD" → "McDonald", "VAN DER BERG" → "van der Berg". */
export function tidySurname(s: string): string {
	const t = s.replace(/\s+/g, ' ').trim();
	if (!/\p{Lu}/u.test(t) || t !== t.toUpperCase()) return t; // only rewrite names that are entirely upper case
	const words = t.toLowerCase().split(' ');
	return words
		.map((w, i) => {
			if (i < words.length - 1 && PARTICLES.has(w)) return w;
			return w
				.replace(/(^|[\s\-'’(])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase())
				.replace(/^(\(?)Mc(\p{L})/u, (_, p: string, c: string) => `${p}Mc${c.toUpperCase()}`);
		})
		.join(' ');
}

/** "Erik, Johan" → "Erik Johan"; collapses stray spaces. */
export const tidyGiven = (s: string) => s.replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim();

const suffixKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const nameParts = (p: { given: string; surname: string; suffix?: string }) => {
	const given = tidyGiven(p.given ?? '');
	let suffix = (p.suffix ?? '').trim();
	// "Samuel Owen Jr." with suffix "JR." – the suffix is already in the given names
	if (suffix && suffixKey(given.split(' ').pop() ?? '') === suffixKey(suffix)) suffix = '';
	return { given, surname: tidySurname(p.surname ?? ''), suffix };
};

export const fullName = (p: { given: string; surname: string; suffix?: string }) => {
	const n = nameParts(p);
	return [n.given, n.surname, n.suffix].filter(Boolean).join(' ') || 'Unknown';
};

export function lifespan(p: { birth_year: number | null; death_year: number | null; deceased: number }) {
	if (p.birth_year == null && p.death_year == null) return p.deceased ? 'deceased' : '';
	if (p.death_year == null && !p.deceased) return `b. ${p.birth_year}`;
	if (p.birth_year == null) return `d. ${p.death_year ?? '?'}`;
	return `${p.birth_year}–${p.death_year ?? '?'}`;
}

export interface PersonSummary {
	id: number;
	given: string;
	surname: string;
	suffix: string;
	sex: 'M' | 'F' | 'U';
	birth_date: string | null;
	birth_year: number | null;
	death_date: string | null;
	death_year: number | null;
	deceased: number;
	/** Address of their profile picture, when they have one. */
	photo?: string | null;
}

/** What a person tile needs: the summary plus a few extra facts. */
export interface PersonTile extends PersonSummary {
	birth_iso: string | null;
	death_iso: string | null;
	birth_place: string | null;
	occupation: string | null;
	memories?: number;
}

export function initials(p: { given: string; surname: string }) {
	const first = (s: string) => s.match(/\p{L}|\p{N}/u)?.[0] ?? '';
	return (first(p.given) + first(p.surname)).toUpperCase() || '?';
}

const isLiving = (p: Pick<PersonSummary, 'death_year' | 'deceased'>) => !p.deceased && p.death_year == null;

/** "Age 41", "Died aged 87", or an approximate age when only a year is known. Empty when unknown. */
export function ageText(p: PersonTile, today = new Date()): string {
	const approx = (from: number | null, to: number) => (from == null ? null : to - from);
	if (isLiving(p)) {
		if (p.birth_iso) return `Age ${ageOn(p.birth_iso, today)}`;
		const a = approx(p.birth_year, today.getUTCFullYear());
		return a != null && a >= 0 && a < 120 ? `Age ~${a}` : '';
	}
	if (p.birth_iso && p.death_iso) return `Died aged ${ageOn(p.birth_iso, new Date(p.death_iso + 'T00:00:00Z'))}`;
	const a = approx(p.birth_year, p.death_year ?? NaN);
	return a != null && a >= 0 && a < 125 ? `Died aged ~${a}` : '';
}

export const SORTS = {
	name: 'Last name',
	first: 'First name',
	oldest: 'Oldest first',
	youngest: 'Youngest first',
	added: 'Recently added'
} as const;
export type SortKey = keyof typeof SORTS;

export const SHOWS = { all: 'Everyone', living: 'Living', deceased: 'Deceased', minors: 'Under 18', dates: 'Dates to check' } as const;
/** Filters only editors see (they're for fixing things). */
export const EDITOR_SHOWS = new Set<string>(['dates']);
export type ShowKey = keyof typeof SHOWS;
