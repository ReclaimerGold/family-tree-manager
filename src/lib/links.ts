/**
 * How a child is related to one parent. Each child–parent link has its own type, so a stepfather who adopted his
 * wife's daughter is "adopted" while the mother stays "birth" (the GEDCOM model too: FAMC PEDI, _FREL/_MREL, ADOP).
 *
 * Birth and adopted links make people family for every relationship (an adopted child's children are
 * grandchildren). Foster, step and guardian links only name the direct relationship.
 */
import type { Sex } from './kinship.ts';

export type Link = 'birth' | 'adopted' | 'foster' | 'step' | 'guardian';
export const LINKS: Link[] = ['birth', 'adopted', 'foster', 'step', 'guardian'];

/** Lineal links carry family relationships beyond parent and child. */
export const isLineal = (l: Link) => l === 'birth' || l === 'adopted';

export const asLink = (v: unknown): Link => (LINKS.includes(v as Link) ? (v as Link) : 'birth');

/** One-letter codes for the compact family list sent to the browser. */
export const CODE: Record<Link, string> = { birth: 'b', adopted: 'a', foster: 'f', step: 's', guardian: 'g' };
export const FROM_CODE: Record<string, Link> = { b: 'birth', a: 'adopted', f: 'foster', s: 'step', g: 'guardian' };

/** Choices in forms, worded from the child's side. */
export const LINK_CHOICES: { value: Link; label: string }[] = [
	{ value: 'birth', label: 'Biological' },
	{ value: 'adopted', label: 'Adopted' },
	{ value: 'foster', label: 'Foster' },
	{ value: 'step', label: 'Step' },
	{ value: 'guardian', label: 'Guardian / ward' }
];

const g = (sex: Sex, m: string, f: string, n: string) => (sex === 'M' ? m : sex === 'F' ? f : n);

/** The parent as seen from the child: "adoptive mother", "stepfather", "guardian". */
export function parentWord(l: Link, sex: Sex): string {
	switch (l) {
		case 'adopted':
			return 'adoptive ' + g(sex, 'father', 'mother', 'parent');
		case 'foster':
			return 'foster ' + g(sex, 'father', 'mother', 'parent');
		case 'step':
			return g(sex, 'stepfather', 'stepmother', 'step-parent');
		case 'guardian':
			return 'guardian';
		default:
			return g(sex, 'father', 'mother', 'parent');
	}
}

/** The child as seen from the parent: "adopted son", "foster daughter", "stepchild", "ward". */
export function childWord(l: Link, sex: Sex): string {
	switch (l) {
		case 'adopted':
			return 'adopted ' + g(sex, 'son', 'daughter', 'child');
		case 'foster':
			return 'foster ' + g(sex, 'son', 'daughter', 'child');
		case 'step':
			return g(sex, 'stepson', 'stepdaughter', 'stepchild');
		case 'guardian':
			return 'ward';
		default:
			return g(sex, 'son', 'daughter', 'child');
	}
}

/** Short tags for name chips: next to a parent ("adoptive") and next to a child ("adopted"). */
export const PARENT_TAG: Record<Link, string> = { birth: '', adopted: 'adoptive', foster: 'foster', step: 'step', guardian: 'guardian' };
export const CHILD_TAG: Record<Link, string> = { birth: '', adopted: 'adopted', foster: 'foster', step: 'step', guardian: 'ward' };

/** Reads the words different programs use: PEDI (adopted, birth, foster, sealing), _FREL/_MREL (Natural, Adopted, Step…). */
export function linkFromText(text: string): Link | null {
	const t = text.trim().toLowerCase();
	if (!t) return null;
	if (t.startsWith('adopt')) return 'adopted';
	if (t.startsWith('foster')) return 'foster';
	if (t.startsWith('step')) return 'step';
	if (t.startsWith('guardian') || t === 'ward') return 'guardian';
	return 'birth'; // natural, birth, biological, sealing, unknown, private, related…
}

/** The most notable of a child's links to one family's parents: adopted beats step beats birth. */
export function strongest(links: Link[]): Link {
	for (const l of ['adopted', 'foster', 'guardian', 'step'] as Link[]) if (links.includes(l)) return l;
	return 'birth';
}
