import { describe, expect, it } from 'vitest';
import { decodeGedcom, parseGedcom, buildGedcom } from './gedcom';

const SAMPLE = `0 HEAD
1 SOUR Ancestry
2 NAME Ancestry.com Family Trees
1 CHAR UTF-8
0 @I1@ INDI
1 NAME John Michael /Smith/ Jr
1 SEX M
1 BIRT
2 DATE 12 JAN 1950
2 PLAC Omaha, Nebraska
1 OCCU Farmer
1 NOTE Line one
2 CONC  continued
2 CONT second line
1 FAMS @F1@
0 @I2@ INDI
1 NAME Mary /Jones/
2 GIVN Mary Ann
1 SEX F
1 BIRT
2 DATE ABT 1952
1 DEAT
2 DATE 3 MAR 2020
1 FAMS @F1@
0 @I3@ INDI
1 NAME Tim /Smith/
1 SEX M
1 BIRT
2 DATE 5 MAY 2015
1 FAMC @F1@
1 NOTE @N1@
0 @N1@ NOTE Shared note text
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 MARR
2 DATE 1 JUN 1975
2 PLAC Lincoln
0 TRLR
`;

describe('parseGedcom', () => {
	const r = parseGedcom(SAMPLE);

	it('parses people, names and events', () => {
		expect(r.persons).toHaveLength(3);
		const john = r.persons[0];
		expect(john).toMatchObject({ given: 'John Michael', surname: 'Smith', suffix: 'Jr', sex: 'M' });
		expect(john.birth).toMatchObject({ date: '12 JAN 1950', iso: '1950-01-12', year: 1950, place: 'Omaha, Nebraska' });
		expect(john.occupation).toBe('Farmer');
	});

	it('joins CONC/CONT continuation lines', () => {
		expect(r.persons[0].notes).toBe('Line one continued\nsecond line');
	});

	it('resolves note pointers', () => {
		expect(r.persons[2].notes).toBe('Shared note text');
	});

	it('prefers GIVN subtags, keeps qualified dates non-exact, flags deceased', () => {
		const mary = r.persons[1];
		expect(mary.given).toBe('Mary Ann');
		expect(mary.birth).toMatchObject({ iso: null, year: 1952 });
		expect(mary.deceased).toBe(true);
		expect(mary.death.iso).toBe('2020-03-03');
	});

	it('parses families', () => {
		expect(r.families).toEqual([
			expect.objectContaining({ xref: '@F1@', partner1: '@I1@', partner2: '@I2@', children: ['@I3@'] })
		]);
		expect(r.families[0].marriage).toMatchObject({ iso: '1975-06-01', place: 'Lincoln' });
		expect(r.source).toBe('Ancestry.com Family Trees');
	});

	it('handles CRLF, old Mac line endings and a BOM', () => {
		const crlf = decodeGedcom(new TextEncoder().encode('﻿' + SAMPLE.replace(/\n/g, '\r\n')));
		expect(parseGedcom(crlf).persons).toHaveLength(3);
		expect(parseGedcom(SAMPLE.replace(/\n/g, '\r')).persons).toHaveLength(3);
	});

	it('falls back to windows-1252 for non UTF-8 bytes', () => {
		const bytes = Uint8Array.from([...Buffer.from('0 @I1@ INDI\n1 NAME Ren', 'latin1'), 0xe9, ...Buffer.from(' /Dup', 'latin1'), 0xe9, ...Buffer.from('/\n', 'latin1')]);
		expect(parseGedcom(decodeGedcom(bytes)).persons[0].given).toBe('René');
	});

	it('warns on garbage and empty files instead of throwing', () => {
		const bad = parseGedcom('not a gedcom file');
		expect(bad.persons).toHaveLength(0);
		expect(bad.warnings.length).toBeGreaterThan(0);
	});
});

describe('buildGedcom', () => {
	it('round-trips through the parser', () => {
		const out = buildGedcom(
			[
				{ id: 1, given: 'Ann', surname: 'Lee', suffix: '', sex: 'F', birth_date: '1 JAN 1900', birth_place: 'X', death_date: null, death_place: null, deceased: 0, occupation: null, notes: 'a\nb' },
				{ id: 2, given: 'Bo', surname: 'Lee', suffix: '', sex: 'M', birth_date: null, birth_place: null, death_date: null, death_place: null, deceased: 1, occupation: null, notes: null }
			],
			[{ id: 1, partner1_id: null, partner2_id: 1, marriage_date: null, marriage_place: null, divorced: 0 }],
			[{ family_id: 1, person_id: 2 }]
		);
		const r = parseGedcom(out);
		expect(r.persons.map((p) => p.given)).toEqual(['Ann', 'Bo']);
		expect(r.persons[0].notes).toBe('a\nb');
		expect(r.persons[1].deceased).toBe(true);
		expect(r.families[0]).toMatchObject({ partner2: '@I1@', children: ['@I2@'] });
	});
});

describe('events, facts and photo references', () => {
	const ged = `0 HEAD
0 @I1@ INDI
1 NAME Peter Alan /HALVORSEN/
2 NICK Tim
1 SEX M
1 BIRT
2 DATE 21 APR 1957
2 NOTE Born at home
1 BAPM
2 DATE 5 MAY 1957
2 PLAC St. Mary's, Watertown
1 EVEN United States Navy
2 TYPE Military
2 DATE FROM 1975 TO 1977
2 NOTE Honorable discharge
2 CONT Served on USS Example
1 RELI Catholic
1 SSN 123-45-6789
1 ADDR 1 Main St
1 _UID 37FAD1EE
1 OBJE
2 FORM jpg
2 FILE C:\\Users\\Timothy\\Pictures\\Ingrid Passport.jpg
1 OBJE @O1@
1 FAMS @F1@
0 @O1@ OBJE
1 FILE wedding.bmp
2 TITL Our wedding
0 @F1@ FAM
1 HUSB @I1@
1 MARR
2 DATE 9 APR 1988
1 RESI
2 PLAC Sioux Falls, SD
0 TRLR`;
	const r = parseGedcom(ged);
	const p = r.persons[0];

	it('keeps every life event with its date, place and notes', () => {
		const types = p.events.map((e) => e.type);
		expect(types).toEqual(['BIRT', 'BAPM', 'EVEN', 'RELI']);
		expect(p.events[1]).toMatchObject({ label: 'Baptism', date: '5 MAY 1957', year: 1957, place: "St. Mary's, Watertown" });
		expect(p.events[2]).toMatchObject({ label: 'Military', value: 'United States Navy', note: 'Honorable discharge\nServed on USS Example' });
		expect(p.events[3]).toMatchObject({ label: 'Religion', value: 'Catholic' });
		expect(p.events[0].note).toBe('Born at home');
		expect(p.nickname).toBe('Tim');
		expect(r.families[0].events.map((e) => e.label)).toEqual(['Marriage', 'Residence']);
	});

	it('never imports identity numbers, addresses or bookkeeping tags', () => {
		const all = JSON.stringify(r);
		expect(all).not.toContain('123-45-6789');
		expect(all).not.toContain('Main St');
		expect(all).not.toContain('37FAD1EE');
	});

	it('remembers which photos the old program linked to', () => {
		expect(p.media).toEqual([
			{ file: 'C:\\Users\\Timothy\\Pictures\\Ingrid Passport.jpg', title: '' },
			{ file: 'wedding.bmp', title: 'Our wedding' }
		]);
	});
});

describe('round trip of life events', () => {
	it('exports events, nicknames and photo references so they import again', () => {
		const out = buildGedcom(
			[{ id: 1, given: 'Ingrid', surname: 'Nordby', suffix: '', sex: 'F', birth_date: '1935', birth_place: null, death_date: null, death_place: null, deceased: 0, occupation: null, notes: null, nickname: 'Gigi' }],
			[],
			[],
			[
				{ person_id: 1, family_id: null, type: 'RESI', label: 'Residence', value: '', date: '1940', place: 'Fargo', note: '' },
				{ person_id: 1, family_id: null, type: 'EVEN', label: 'Confirmation', value: '', date: '1949', place: '', note: 'Lutheran' },
				{ person_id: 1, family_id: null, type: 'BIRT', label: 'Birth', value: '', date: '1935', place: '', note: '' }
			],
			[{ person_id: 1, family_id: null, file: 'C:\\photos\\ingrid.jpg', title: 'Ingrid, 1950' }]
		);
		const p = parseGedcom(out).persons[0];
		expect(p.nickname).toBe('Gigi');
		expect(p.events.map((e) => e.label)).toEqual(expect.arrayContaining(['Residence', 'Confirmation']));
		expect(p.events.filter((e) => e.type === 'BIRT')).toHaveLength(out.split('1 BIRT').length - 1);
		expect(p.media).toEqual([{ file: 'C:\\photos\\ingrid.jpg', title: 'Ingrid, 1950' }]);
	});
});

describe('adoption and step links', () => {
	const GED = `0 HEAD
0 @I1@ INDI
1 NAME Ann /Lee/
1 FAMS @F1@
0 @I2@ INDI
1 NAME Bob /Lee/
1 FAMS @F1@
0 @I3@ INDI
1 NAME Cal /Lee/
1 FAMC @F1@
2 PEDI adopted
0 @I4@ INDI
1 NAME Dee /Lee/
1 FAMC @F1@
0 @I5@ INDI
1 NAME Eve /Lee/
1 FAMC @F1@
1 ADOP
2 DATE 1990
2 FAMC @F1@
3 ADOP HUSB
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
1 CHIL @I3@
1 CHIL @I4@
2 _FREL Step
2 _MREL Natural
1 CHIL @I5@
0 TRLR
`;
	it('reads PEDI, _FREL/_MREL and ADOP, per parent', () => {
		const f = parseGedcom(GED).families[0];
		expect(f.links['@I3@']).toEqual(['adopted', 'adopted']);
		expect(f.links['@I4@']).toEqual(['step', 'birth']);
		expect(f.links['@I5@']).toEqual(['adopted', 'birth']); // adopted by the husband only
	});

	it('writes them back out so they survive a round trip', () => {
		const out = buildGedcom(
			[1, 2, 3].map((id) => ({ id, given: 'P' + id, surname: 'Lee', suffix: '', sex: 'U', birth_date: null, birth_place: null, death_date: null, death_place: null, deceased: 0, occupation: null, notes: null })),
			[{ id: 1, partner1_id: 1, partner2_id: 2, marriage_date: null, marriage_place: null, divorced: 0 }],
			[{ family_id: 1, person_id: 3, rel1: 'step', rel2: 'birth' }]
		);
		expect(out).toContain('2 _FREL Step');
		expect(parseGedcom(out).families[0].links['@I3@']).toEqual(['step', 'birth']);
	});
});

describe('couple status', () => {
	const people = [1, 2].map((id) => ({ id, given: 'P' + id, surname: 'Lee', suffix: '', sex: 'U', birth_date: null, birth_place: null, death_date: null, death_place: null, deceased: 0, occupation: null, notes: null }));
	const fam = { id: 1, partner1_id: 1, partner2_id: 2, marriage_date: null, marriage_place: null, divorced: 0 };

	it('reads _STAT from other programs, and DIV as divorced', () => {
		const ged = (extra: string) => `0 HEAD\n0 @I1@ INDI\n0 @I2@ INDI\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n${extra}0 TRLR\n`;
		expect(parseGedcom(ged('1 _STAT Never Married\n')).families[0].status).toBe('partners');
		expect(parseGedcom(ged('1 _STAT Partners\n')).families[0].status).toBe('partners');
		expect(parseGedcom(ged('1 _STAT Engaged\n')).families[0].status).toBe('engaged');
		expect(parseGedcom(ged('1 DIV Y\n')).families[0].status).toBe('divorced');
		expect(parseGedcom(ged('1 MARR\n2 DATE 1990\n')).families[0].status).toBe('married');
	});

	it('writes it out only when the couple are not married', () => {
		const out = buildGedcom(people, [{ ...fam, status: 'partners' }], []);
		expect(out).toContain('1 _STAT Partners');
		expect(parseGedcom(out).families[0].status).toBe('partners');
		expect(buildGedcom(people, [{ ...fam, status: 'married' }], [])).not.toContain('_STAT');
		const div = buildGedcom(people, [{ ...fam, divorced: 1, status: 'divorced' }], []);
		expect(parseGedcom(div).families[0]).toMatchObject({ status: 'divorced', divorced: true });
	});
});
