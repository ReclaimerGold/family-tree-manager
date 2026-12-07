/**
 * What two partners are to each other. A couple can raise children together without being married, so the
 * relationship has its own status: kinship words follow it ("partner", "fiancée", "ex-husband") and in-law words are
 * only used for married couples ("your partner's mother", not "your mother-in-law").
 */
import type { Sex } from './kinship.ts';

export type CoupleStatus = 'married' | 'partners' | 'engaged' | 'separated' | 'divorced' | 'former' | 'unknown';
export const STATUSES: CoupleStatus[] = ['married', 'partners', 'engaged', 'separated', 'divorced', 'former', 'unknown'];

export const asStatus = (v: unknown): CoupleStatus => (STATUSES.includes(v as CoupleStatus) ? (v as CoupleStatus) : 'married');

/** One-letter codes for the compact family list sent to the browser (married is left out). */
export const STATUS_CODE: Record<CoupleStatus, string> = { married: 'm', partners: 'p', engaged: 'e', separated: 's', divorced: 'd', former: 'x', unknown: 'u' };
export const FROM_STATUS_CODE: Record<string, CoupleStatus> = Object.fromEntries(Object.entries(STATUS_CODE).map(([k, v]) => [v, k as CoupleStatus]));

export const STATUS_CHOICES: { value: CoupleStatus; label: string }[] = [
	{ value: 'married', label: 'Married' },
	{ value: 'partners', label: 'Partners (not married)' },
	{ value: 'engaged', label: 'Engaged' },
	{ value: 'separated', label: 'Separated' },
	{ value: 'divorced', label: 'Divorced' },
	{ value: 'former', label: 'Former partners' },
	{ value: 'unknown', label: 'Unknown' }
];

/** Statuses for which a marriage date and place make sense. */
export const hasMarriage = (s: CoupleStatus) => s === 'married' || s === 'separated' || s === 'divorced';
/** Married couples make in-laws (and step-parents of the other's children). */
export const makesInLaws = (s: CoupleStatus) => s === 'married' || s === 'separated';
/** The relationship is over. */
export const isEnded = (s: CoupleStatus) => s === 'divorced' || s === 'former';

const g = (sex: Sex, m: string, f: string, n: string) => (sex === 'M' ? m : sex === 'F' ? f : n);

/** One partner as seen from the other: "husband", "partner", "fiancée", "ex-wife". */
export function partnerWord(s: CoupleStatus, sex: Sex): string {
	switch (s) {
		case 'married':
			return g(sex, 'husband', 'wife', 'spouse');
		case 'engaged':
			return g(sex, 'fiancé', 'fiancée', 'fiancé(e)');
		case 'separated':
			return g(sex, 'husband', 'wife', 'spouse') + ' (separated)';
		case 'divorced':
			return g(sex, 'ex-husband', 'ex-wife', 'ex-spouse');
		case 'former':
			return 'ex-partner';
		default:
			return 'partner';
	}
}

/** Short tags for name chips (married couples get none). */
export const STATUS_TAG: Record<CoupleStatus, string> = { married: '', partners: 'partner', engaged: 'engaged', separated: 'separated', divorced: 'ex', former: 'ex', unknown: '' };

/** GEDCOM `_STAT` values (the custom tag Family Tree Maker, RootsMagic and others use on FAM records). */
export const STATUS_GED: Record<CoupleStatus, string> = {
	married: 'Married',
	partners: 'Partners',
	engaged: 'Engaged',
	separated: 'Separated',
	divorced: 'Divorced',
	former: 'Former partners',
	unknown: 'Unknown'
};

/** Reads `_STAT` words from different programs. */
export function statusFromText(text: string): CoupleStatus | null {
	const t = text.trim().toLowerCase();
	if (!t) return null;
	if (t.startsWith('former') || t.startsWith('ex') || t.includes('ended')) return 'former';
	if (t.startsWith('divorc') || t.startsWith('annul')) return 'divorced';
	if (t.startsWith('separat')) return 'separated';
	if (t.startsWith('engag')) return 'engaged';
	if (/never married|unmarried|not married|partner|common.?law|cohabit|friend|domestic|civil union/.test(t)) return 'partners';
	if (t.startsWith('married') || t === 'm') return 'married';
	return 'unknown'; // single, other, private, unknown…
}
