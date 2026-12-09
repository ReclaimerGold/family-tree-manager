import { getDb } from './db';
import { importGedcom } from './importer';
import { purgeUntaggedMemories } from './memories';
import { deletePet } from './pets';

export const SAMPLE_NAME = 'Sample family';

/** Test accounts that match the sample tree, shown to admins as a hint. */
export const SAMPLE_LOGINS = [
	{ who: 'Michael Johnson', dob: '1985-05-15', note: 'adult: can edit' },
	{ who: 'Oliver Johnson', dob: '2012-08-12', note: 'under 18: read-only' },
	{ who: 'Anyone else', dob: 'any date', note: 'no match: waits for admin approval' }
];

// A made-up four-generation family: adults, minors, in-laws, a deceased branch, a single parent.
const people: [id: number, name: string, sex: 'M' | 'F', born: string, place: string, died?: string][] = [
	[1, 'Harold /Johnson/', 'M', '12 MAR 1930', 'Omaha, Nebraska', '3 NOV 1999'],
	[2, 'Margaret Ann /Ellis/', 'F', '8 JUN 1933', 'Lincoln, Nebraska', '21 JAN 2015'],
	[3, 'Walter /Carter/', 'M', '2 FEB 1931', 'Des Moines, Iowa', '17 SEP 2005'],
	[4, 'Dorothy /Hayes/', 'F', '30 OCT 1932', 'Ames, Iowa', '4 APR 2020'],
	[5, 'Robert James /Johnson/', 'M', '4 JUL 1958', 'Omaha, Nebraska'],
	[6, 'Linda /Carter/', 'F', '9 MAR 1960', 'Des Moines, Iowa'],
	[7, 'Susan /Johnson/', 'F', '25 DEC 1961', 'Omaha, Nebraska'],
	[8, 'Paul /Nguyen/', 'M', '14 AUG 1959', 'Seattle, Washington'],
	[9, 'Michael Robert /Johnson/', 'M', '15 MAY 1985', 'Omaha, Nebraska'],
	[10, 'Emily Grace /Johnson/', 'F', '2 FEB 1988', 'Omaha, Nebraska'],
	[11, 'Daniel /Nguyen/', 'M', '19 SEP 1990', 'Seattle, Washington'],
	[12, 'Sarah /Lee/', 'F', '7 NOV 1986', 'Denver, Colorado'],
	[13, 'Oliver /Johnson/', 'M', '12 AUG 2012', 'Denver, Colorado'],
	[14, 'Mia /Johnson/', 'F', '3 MAR 2016', 'Denver, Colorado'],
	[15, 'Noah /Johnson/', 'M', '21 JUN 2020', 'Omaha, Nebraska']
];

// [family id, partner1, partner2, marriage date, children]
const families: [id: number, p1: number, p2: number | null, married: string, kids: number[]][] = [
	[1, 1, 2, '1955', [5, 7]],
	[2, 3, 4, '1957', [6]],
	[3, 5, 6, '12 JUN 1983', [9, 10]],
	[4, 8, 7, '1988', [11]],
	[5, 9, 12, '4 SEP 2010', [13, 14]],
	[6, 10, null, '', [15]]
];

function sampleGedcom(): string {
	const out = ['0 HEAD', '1 SOUR SampleData', '2 NAME Sample family', '1 CHAR UTF-8'];
	const famsOf = new Map<number, number[]>();
	const famcOf = new Map<number, number>();
	for (const [id, p1, p2, , kids] of families) {
		for (const p of [p1, p2]) if (p) famsOf.set(p, [...(famsOf.get(p) ?? []), id]);
		for (const k of kids) famcOf.set(k, id);
	}
	for (const [id, name, sex, born, place, died] of people) {
		out.push(`0 @I${id}@ INDI`, `1 NAME ${name}`, `1 SEX ${sex}`, '1 BIRT', `2 DATE ${born}`, `2 PLAC ${place}`);
		if (died) out.push('1 DEAT', `2 DATE ${died}`);
		if (id === 1) out.push('1 OCCU Farmer', '1 NOTE Started the family farm outside Omaha.');
		if (id === 9) out.push('1 OCCU Software engineer');
		for (const f of famsOf.get(id) ?? []) out.push(`1 FAMS @F${f}@`);
		if (famcOf.has(id)) out.push(`1 FAMC @F${famcOf.get(id)}@`);
	}
	for (const [id, p1, p2, married, kids] of families) {
		out.push(`0 @F${id}@ FAM`, `1 HUSB @I${p1}@`);
		if (p2) out.push(`1 WIFE @I${p2}@`);
		for (const k of kids) out.push(`1 CHIL @I${k}@`);
		if (married) out.push('1 MARR', `2 DATE ${married}`);
	}
	out.push('0 TRLR');
	return out.join('\n') + '\n';
}

const importIds = () =>
	(getDb().prepare('SELECT id FROM imports WHERE filename = ?').all(SAMPLE_NAME) as { id: number }[]).map((r) => r.id);

export const hasSample = () => importIds().length > 0;
export const isTreeEmpty = () => (getDb().prepare('SELECT COUNT(*) AS n FROM persons').get() as { n: number }).n === 0;

/** Returns the id of Michael Johnson, a good starting point for the tree view. */
export function loadSample(userId: number | null): number | null {
	if (hasSample()) return null;
	importGedcom(new TextEncoder().encode(sampleGedcom()), SAMPLE_NAME, userId);
	const row = getDb()
		.prepare(`SELECT id FROM persons WHERE given = 'Michael Robert' AND surname = 'Johnson' ORDER BY id DESC LIMIT 1`)
		.get() as { id: number } | undefined;
	return row?.id ?? null;
}

/** Removes only what the sample import created, leaving any real data untouched. */
export function removeSample() {
	const db = getDb();
	const ids = importIds();
	if (!ids.length) return;
	const marks = ids.map(() => '?').join(',');
	// pets that belonged only to sample people go with them
	const petIds = db
		.prepare(`SELECT DISTINCT o.pet_id FROM pet_owners o JOIN persons p ON p.id = o.person_id WHERE p.import_id IN (${marks})`)
		.pluck()
		.all(...ids) as number[];
	db.transaction(() => {
		db.prepare(`DELETE FROM families WHERE import_id IN (${marks})`).run(...ids);
		db.prepare(`DELETE FROM persons WHERE import_id IN (${marks})`).run(...ids);
		db.prepare(`DELETE FROM imports WHERE id IN (${marks})`).run(...ids);
	})();
	for (const id of petIds) if (!db.prepare('SELECT 1 FROM pet_owners WHERE pet_id = ?').get(id)) deletePet(id);
	purgeUntaggedMemories();
}
