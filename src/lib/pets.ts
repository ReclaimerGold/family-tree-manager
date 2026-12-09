/** Pets: the kinds of animal, and how a pet's name, years and owners read. Shared by the server and the pages. */

export const SPECIES = [
	{ value: 'dog', label: 'Dog', icon: '🐕' },
	{ value: 'cat', label: 'Cat', icon: '🐈' },
	{ value: 'horse', label: 'Horse', icon: '🐎' },
	{ value: 'bird', label: 'Bird', icon: '🐦' },
	{ value: 'rabbit', label: 'Rabbit', icon: '🐇' },
	{ value: 'fish', label: 'Fish', icon: '🐟' },
	{ value: 'reptile', label: 'Reptile', icon: '🦎' },
	{ value: 'small', label: 'Small pet (hamster, guinea pig…)', icon: '🐹' },
	{ value: 'farm', label: 'Farm animal', icon: '🐄' },
	{ value: 'other', label: 'Other', icon: '🐾' }
] as const;
export type Species = (typeof SPECIES)[number]['value'];
export const asSpecies = (v: unknown): Species => (SPECIES.some((s) => s.value === v) ? (v as Species) : 'other');
export const speciesIcon = (s: string) => SPECIES.find((x) => x.value === s)?.icon ?? '🐾';

/** "Dog", "Golden Retriever", or what was typed for "Other" ("Pot-bellied pig"). */
export function kindText(p: { species: string; species_other?: string; breed?: string }): string {
	if (p.breed) return p.breed;
	if (p.species === 'other') return p.species_other || 'Pet';
	if (p.species === 'small') return 'Small pet';
	return SPECIES.find((x) => x.value === p.species)?.label ?? 'Pet';
}

/** What a list, a tag or a map bubble needs to show a pet. */
export interface PetSummary {
	id: number;
	name: string;
	species: Species;
	species_other: string;
	breed: string;
	sex: 'M' | 'F' | 'U';
	birth_year: number | null;
	home_year: number | null;
	death_year: number | null;
	deceased: number;
	photo: string | null;
}

export const isGone = (p: Pick<PetSummary, 'deceased' | 'death_year'>) => !!p.deceased || p.death_year != null;

/** "2009–2023", "b. 2019", "since 2020", "d. 2015": from birth (or coming home) to passing. */
export function petYears(p: Pick<PetSummary, 'birth_year' | 'home_year' | 'death_year' | 'deceased'>): string {
	const from = p.birth_year ?? p.home_year;
	const gone = isGone(p);
	if (from == null && p.death_year == null) return '';
	if (!gone) return p.birth_year != null ? `b. ${p.birth_year}` : `since ${from}`;
	if (from == null) return `d. ${p.death_year}`;
	return `${from}–${p.death_year ?? '?'}`;
}

/** "Max 🌈": a pet that has crossed the Rainbow Bridge carries a small rainbow wherever its name is shown. */
export const petLabel = (p: Pick<PetSummary, 'name' | 'deceased' | 'death_year'>) => (isGone(p) ? `${p.name} 🌈` : p.name);

/**
 * "Crossed the Rainbow Bridge on 14 Jul 2023", "… in 2023", "… about 2023", or just "Crossed the Rainbow Bridge".
 * `deathDate` is the date as shown (formatDate), when there is one.
 */
export function rainbowText(p: Pick<PetSummary, 'deceased' | 'death_year'>, deathDate = ''): string {
	if (!isGone(p)) return '';
	const when = deathDate || (p.death_year != null ? String(p.death_year) : '');
	if (!when) return 'Crossed the Rainbow Bridge';
	// "about 2023", "between 2020 and 2022": the words already say how
	const word = /^\d{1,2} /.test(when) ? 'on ' : /^[a-z]/.test(when) ? '' : 'in ';
	return `Crossed the Rainbow Bridge ${word}${when}`;
}

export interface PetOwner {
	personId: number;
	/** Both optional: "from 1990", "until 2004", "1990–2004", or nothing (just an owner). */
	from: number | null;
	to: number | null;
}

/** "1990–1998", "from 1998", "until 2004" or "". */
export function ownerYears(o: { from: number | null; to: number | null }): string {
	if (o.from != null && o.to != null) return o.from === o.to ? String(o.from) : `${o.from}–${o.to}`;
	if (o.from != null) return `from ${o.from}`;
	if (o.to != null) return `until ${o.to}`;
	return '';
}

/** A year typed in a form: a real year, not in the future, or null. Returns a message for anything else. */
export function readYear(v: unknown, today = new Date()): number | null | string {
	const s = typeof v === 'string' ? v.trim() : '';
	if (!s) return null;
	if (!/^\d{4}$/.test(s)) return 'Years are four digits, like 1998';
	const y = Number(s);
	if (y < 1700) return 'That year is too long ago';
	if (y > today.getFullYear()) return 'That year is in the future';
	return y;
}

/** Up to this many photos in one memory. */
export const MAX_PHOTOS = 20;

/** Up to this many people can share one pet. */
export const MAX_OWNERS = 12;
