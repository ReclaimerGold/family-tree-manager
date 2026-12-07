/**
 * Details kept about a person beyond names and dates, all stored as rows of the events table so they travel in and
 * out of GEDCOM files:
 *  - attributes: one undated value each (hair colour, religion…), edited as plain fields;
 *  - life events: any number of dated happenings (residences, military service, burial…), edited as a list.
 */

export interface LifeEvent {
	id: number | null;
	type: string;
	label: string;
	value: string;
	date: string;
	place: string;
	note: string;
}
export interface PersonFacts {
	/** attribute key → value */
	attributes: Record<string, string>;
	events: LifeEvent[];
}

export interface AttrDef {
	key: string;
	/** GEDCOM tag the row is stored (and exported) under. */
	type: string;
	label: string;
	group: 'appearance' | 'background' | 'death';
	/** Labels other programs use for the same thing (lower case); empty means any row of this type matches. */
	aliases: string[];
	suggestions?: string[];
	placeholder?: string;
	kind?: 'height' | 'long';
}

export const ATTRIBUTES: AttrDef[] = [
	{ key: 'hair', type: 'DSCR', label: 'Hair color', group: 'appearance', aliases: ['hair color', 'hair colour', 'hair'],
		suggestions: ['Black', 'Dark brown', 'Brown', 'Light brown', 'Blond', 'Strawberry blond', 'Red', 'Auburn', 'Gray', 'White', 'Bald'] },
	{ key: 'eyes', type: 'DSCR', label: 'Eye color', group: 'appearance', aliases: ['eye color', 'eye colour', 'eyes'],
		suggestions: ['Brown', 'Dark brown', 'Hazel', 'Green', 'Blue', 'Gray', 'Amber'] },
	{ key: 'height', type: '_HEIG', label: 'Height', group: 'appearance', aliases: [], kind: 'height' },
	{ key: 'features', type: 'DSCR', label: 'Distinguishing features', group: 'appearance',
		aliases: ['distinguishing features', 'features', 'description', 'physical description', 'distinguishing marks'],
		placeholder: 'Freckles, a dimple, a scar on the left hand…' },
	{ key: 'title', type: 'TITL', label: 'Title', group: 'background', aliases: [], placeholder: 'Dr., Rev., Sgt., Sister…' },
	{ key: 'religion', type: 'RELI', label: 'Religion', group: 'background', aliases: [],
		suggestions: ['Catholic', 'Lutheran', 'Methodist', 'Baptist', 'Presbyterian', 'Episcopalian', 'Orthodox', 'Jewish', 'Muslim', 'None'] },
	{ key: 'heritage', type: 'NATI', label: 'Nationality / heritage', group: 'background', aliases: [], placeholder: 'e.g. American; German and Norwegian roots' },
	{ key: 'languages', type: 'FACT', label: 'Languages', group: 'background', aliases: ['languages', 'language', 'languages spoken'], placeholder: 'English, German…' },
	{ key: 'interests', type: 'FACT', label: 'Interests & hobbies', group: 'background',
		aliases: ['interests & hobbies', 'interests and hobbies', 'interests', 'hobbies', 'hobby'], placeholder: 'Fishing, quilting, polka…', kind: 'long' },
	{ key: 'cause', type: 'CAUS', label: 'Cause of death', group: 'death', aliases: [] }
];

const norm = (s: string) => s.trim().toLowerCase();

/** Which attribute an events-table row holds, if it is one (dated rows are always events). */
export function attributeOf(e: { type: string; label: string; date?: string | null }): AttrDef | null {
	if (e.date) return null;
	for (const a of ATTRIBUTES) if (e.type === a.type && (!a.aliases.length || a.aliases.includes(norm(e.label)))) return a;
	return null;
}

/** Kinds of life event offered in the editor, in the order shown. EVEN is "something else", with its own name. */
export const EVENT_CHOICES: { type: string; label: string }[] = [
	{ type: 'RESI', label: 'Residence' },
	{ type: 'EDUC', label: 'Education' },
	{ type: 'GRAD', label: 'Graduation' },
	{ type: 'OCCU', label: 'Job' },
	{ type: '_MILT', label: 'Military service' },
	{ type: 'RETI', label: 'Retirement' },
	{ type: 'EMIG', label: 'Emigration' },
	{ type: 'IMMI', label: 'Immigration' },
	{ type: 'NATU', label: 'Naturalization' },
	{ type: 'CENS', label: 'Census' },
	{ type: 'BAPM', label: 'Baptism' },
	{ type: 'CHR', label: 'Christening' },
	{ type: 'CONF', label: 'Confirmation' },
	{ type: 'FCOM', label: 'First communion' },
	{ type: 'BARM', label: 'Bar mitzvah' },
	{ type: 'BASM', label: 'Bat mitzvah' },
	{ type: 'ORDN', label: 'Ordination' },
	{ type: '_FUN', label: 'Funeral' },
	{ type: 'BURI', label: 'Burial' },
	{ type: 'CREM', label: 'Cremation' },
	{ type: 'WILL', label: 'Will' },
	{ type: 'PROB', label: 'Probate' },
	{ type: 'EVEN', label: 'Something else…' }
];
/** Hints for the "details" box of some events. */
export const EVENT_DETAIL_HINT: Record<string, string> = {
	EDUC: 'School, degree or subject',
	GRAD: 'School and degree',
	OCCU: 'Job title and employer',
	_MILT: 'Branch, rank, unit or war',
	RESI: 'Address or what the home was like',
	IMMI: 'Ship, port or where from',
	EMIG: 'Where to',
	BURI: 'Cemetery and plot',
	CENS: 'Household or record details'
};

/** Rows never shown in the editor: birth and death come from the person's own fields. */
export const HIDDEN_EVENT_TYPES = new Set(['BIRT', 'DEAT']);

// ---------- height ----------
/** "5 ft 11 in" or "180 cm" → centimetres. */
export function heightCm(text: string): number | null {
	const t = text.trim().toLowerCase();
	let m = /^(\d+(?:\.\d+)?)\s*cm$/.exec(t);
	if (m) return Math.round(+m[1]);
	m = /^(\d+)\s*(?:ft|feet|foot|'|′)\s*(?:(\d+(?:\.\d+)?)\s*(?:in|inches|"|″)?)?$/.exec(t);
	if (m) return Math.round((+m[1] * 12 + (m[2] ? +m[2] : 0)) * 2.54);
	return null;
}
/** Shows both units: "5 ft 11 in (180 cm)", "180 cm (5 ft 11 in)". */
export function heightText(text: string): string {
	const cm = heightCm(text);
	if (cm == null) return text;
	const inches = Math.round(cm / 2.54);
	const imperial = `${Math.floor(inches / 12)} ft ${inches % 12} in`;
	return /cm/i.test(text) ? `${cm} cm (${imperial})` : `${imperial} (${cm} cm)`;
}
