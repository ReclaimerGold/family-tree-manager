import { describe, expect, it } from 'vitest';
import { bloodTerm, buildKin, immediateFamily, pathEdges, phrase, relate, type Fam, type Sex } from './kinship';
import { fullName, initials, lifespan, tidyGiven, tidySurname } from './people-format';

/*
 *            1 ═ 2                      20 ═ 21
 *        ┌───┴───┐                       │
 *        3 ═ 4   5 ═ 6                  22 (married to 7)
 *        │       │
 *        7 ═ 22  8 ═ 9      10 = child of 5 with 11 (half-sibling of 8)
 *        │       │
 *       12      13
 *                │
 *               14
 */
const fams: Fam[] = [
	[[1, 2], [3, 5]],
	[[3, 4], [7]],
	[[5, 6], [8]],
	[[5, 11], [10]],
	[[7, 22], [12]],
	[[8, 9], [13]],
	[[13], [14]],
	[[20, 21], [22]]
];
const kin = buildKin(fams);
const SEX: Record<number, Sex> = { 1: 'M', 2: 'F', 3: 'M', 4: 'F', 5: 'M', 6: 'F', 7: 'F', 8: 'M', 9: 'F', 10: 'F', 12: 'M', 13: 'F', 14: 'M', 20: 'M', 21: 'F', 22: 'M' };
const sexOf = (id: number) => SEX[id] ?? 'U';
const say = (a: number, b: number) => {
	const r = relate(kin, a, b, sexOf);
	return r ? phrase(r) : null;
};

describe('relationship names', () => {
	it('names direct lines', () => {
		expect(say(7, 3)).toBe('Your father');
		expect(say(7, 1)).toBe('Your grandfather');
		expect(say(12, 2)).toBe('Your great-grandmother');
		expect(say(14, 1)).toBe('Your great-great-grandfather');
		expect(say(1, 14)).toBe('Your great-great-grandson');
		expect(say(1, 3)).toBe('Your son');
		expect(say(7, 7)).toBe('You');
	});

	it('names siblings, aunts, nephews and cousins', () => {
		expect(say(3, 5)).toBe('Your brother');
		expect(say(8, 10)).toBe('Your half-sister');
		expect(say(7, 5)).toBe('Your uncle');
		expect(say(5, 7)).toBe('Your niece');
		expect(say(7, 8)).toBe('Your first cousin');
		expect(say(7, 13)).toBe('Your first cousin once removed');
		expect(say(12, 13)).toBe('Your second cousin');
		expect(say(12, 14)).toBe('Your second cousin once removed');
		expect(say(14, 3)).toBe('Your great-great-uncle'); // 3 is the brother of 14's great-grandfather 5
	});

	it('names in-laws and step-relatives', () => {
		expect(say(7, 22)).toBe('Your husband');
		expect(say(22, 3)).toBe('Your father-in-law');
		expect(say(3, 22)).toBe('Your son-in-law');
		expect(say(20, 7)).toBe('Your daughter-in-law');
		expect(say(8, 4)).toBe('Wife of your uncle');
		expect(say(22, 8)).toBe('Your wife’s first cousin');
		expect(say(8, 11)).toBe('Your step-parent'); // father's other partner
	});

	it('returns the connecting path, ready to highlight', () => {
		const r = relate(kin, 12, 13, sexOf)!;
		expect(r.path).toEqual([12, 7, 3, 1, 5, 8, 13]);
		const r2 = relate(kin, 22, 3, sexOf)!;
		expect(r2.path).toEqual([22, 7, 3]);
		expect(pathEdges(kin, r2.path)).toEqual([[22, 7, 'partner'], [7, 3, 'child']]);
	});

	it('says nothing for people who are not connected', () => {
		const lone = buildKin([...fams, [[99], []]]);
		expect(relate(lone, 1, 99, sexOf)).toBeNull();
	});

	it('lists immediate family', () => {
		const f = immediateFamily(kin, 8);
		expect(f.parents.sort()).toEqual([5, 6]);
		expect(f.partners).toEqual([9]);
		expect(f.children).toEqual([13]);
		expect(f.siblings).toEqual([10]);
	});

	it('covers the long tail of terms', () => {
		expect(bloodTerm(5, 0, 'F')).toBe('3× great-grandmother');
		expect(bloodTerm(4, 1, 'M')).toBe('great-great-uncle');
		expect(bloodTerm(1, 3, 'U')).toBe('great-nephew or niece');
		expect(bloodTerm(4, 7, 'U')).toBe('third cousin three times removed');
	});
});

describe('adoption, step-parents, fostering and guardianship', () => {
	/*
	 *  30 ═ 31 ─ birth son 32, adopted son 33 (whose son is 34)
	 *  31 ═ 35 ─ 32 lives with them: 35 is 32's stepfather; 35's daughter 36 (with 37) is 32's stepsister
	 *  31 ═ 40 ─ 41, adopted by 40 (a step-parent adoption: 41 is 31's birth daughter)
	 *  30 fosters 38; 39 is 32's guardian; 42 is 35's father (not 32's grandfather)
	 */
	const k = buildKin([
		[[30, 31], [32, 33], ['bb', 'aa']],
		[[33], [34]],
		[[31, 35], [32], ['bs']],
		[[35, 37], [36]],
		[[31, 40], [41], ['ba']],
		[[30], [38], ['f']],
		[[39], [32], ['g']],
		[[42], [35]]
	]);
	const S: Record<number, Sex> = { 30: 'M', 31: 'F', 32: 'M', 33: 'M', 34: 'F', 35: 'M', 36: 'F', 37: 'F', 38: 'M', 39: 'F', 40: 'M', 41: 'F', 42: 'M' };
	const t = (a: number, b: number) => {
		const r = relate(k, a, b, (id) => S[id] ?? 'U');
		return r ? phrase(r) : null;
	};

	it('names adoptive parents and adopted children, and relatives by adoption', () => {
		expect(t(32, 30)).toBe('Your father');
		expect(t(33, 30)).toBe('Your adoptive father');
		expect(t(30, 33)).toBe('Your adopted son');
		expect(t(34, 30)).toBe('Your grandfather (by adoption)');
		expect(t(32, 33)).toBe('Your brother (by adoption)');
		expect(t(41, 40)).toBe('Your adoptive father');
		expect(t(41, 31)).toBe('Your mother');
	});

	it('names step-parents, stepchildren and step-siblings', () => {
		expect(t(32, 35)).toBe('Your stepfather');
		expect(t(35, 32)).toBe('Your stepson');
		expect(t(32, 36)).toBe('Your stepsister');
		expect(t(36, 32)).toBe('Your stepbrother');
		// a step-parent's family is not your blood family
		expect(t(32, 42)).not.toMatch(/grand/);
		expect(t(32, 31)).toBe('Your mother'); // linked to her in two families, birth both times
	});

	it('names foster and guardian links', () => {
		expect(t(30, 38)).toBe('Your foster son');
		expect(t(38, 30)).toBe('Your foster father');
		expect(t(32, 38)).toBe('Your foster brother');
		expect(t(32, 39)).toBe('Your guardian');
		expect(t(39, 32)).toBe('Your ward');
	});

	it('keeps half-siblings apart from step-siblings', () => {
		expect(t(32, 41)).toBe('Your half-sister'); // same mother, different father
	});
});

describe('name display', () => {
	it('tidies imported names without changing what is stored', () => {
		expect(tidyGiven('Erik, Johan')).toBe('Erik Johan');
		expect(tidyGiven('Anna  Marie ')).toBe('Anna Marie');
		expect(tidySurname('HALVORSEN')).toBe('Halvorsen');
		expect(tidySurname("O'BRIEN")).toBe("O'Brien");
		expect(tidySurname('MCDONALD')).toBe('McDonald');
		expect(tidySurname('VAN DER BERG')).toBe('van der Berg');
		expect(tidySurname('SMITH-JONES')).toBe('Smith-Jones');
		expect(tidySurname('(KLEIN)')).toBe('(Klein)');
		expect(tidySurname('MacLeod')).toBe('MacLeod'); // mixed case is left as typed
		expect(fullName({ given: 'Erik, Johan', surname: 'HALVORSEN', suffix: '' })).toBe('Erik Johan Halvorsen');
		expect(initials({ given: 'Mary', surname: '(KLEIN)' })).toBe('MK');
	});

	it('writes lifespans for the living and the dead', () => {
		const base = { birth_year: null, death_year: null, deceased: 0 };
		expect(lifespan({ ...base, birth_year: 1957 })).toBe('b. 1957');
		expect(lifespan({ ...base, birth_year: 1901, death_year: 1987, deceased: 1 })).toBe('1901–1987');
		expect(lifespan({ ...base, birth_year: 1901, deceased: 1 })).toBe('1901–?');
		expect(lifespan({ ...base, death_year: 1880, deceased: 1 })).toBe('d. 1880');
		expect(lifespan(base)).toBe('');
	});
});

describe('couples who are not married', () => {
	/*
	 *  50 ═(partners)═ 51 ─ 52 is 51's son and 50's stepson; 53 is 51's mother
	 *  54 ═(divorced)═ 55; 56 is 55's sister
	 *  57 ═(engaged)═ 58
	 *  59 ═(married)═ 60; 61 is 60's mother
	 */
	const k = buildKin([
		[[50, 51], [52], ['sb'], 'p'],
		[[53], [51]],
		[[54, 55], [], null, 'd'],
		[[62], [55, 56]],
		[[57, 58], [], null, 'e'],
		[[59, 60], []],
		[[61], [60]]
	]);
	const S: Record<number, Sex> = { 50: 'M', 51: 'M', 52: 'M', 53: 'F', 54: 'F', 55: 'M', 56: 'F', 57: 'M', 58: 'F', 59: 'F', 60: 'M', 61: 'F' };
	const t = (a: number, b: number) => {
		const r = relate(k, a, b, (id) => S[id] ?? 'U');
		return r ? phrase(r) : null;
	};

	it('names the partner for what they are', () => {
		expect(t(50, 51)).toBe('Your partner');
		expect(t(54, 55)).toBe('Your ex-husband');
		expect(t(55, 54)).toBe('Your ex-wife');
		expect(t(57, 58)).toBe('Your fiancée');
		expect(t(59, 60)).toBe('Your husband');
	});

	it('keeps step links between unmarried partners and their children', () => {
		expect(t(50, 52)).toBe('Your stepson');
		expect(t(52, 50)).toBe('Your stepfather');
		expect(t(51, 52)).toBe('Your son');
	});

	it('only uses in-law words for married couples', () => {
		expect(t(50, 53)).toBe('Your partner’s mother');
		expect(t(53, 50)).toBe('Your son’s partner');
		expect(t(54, 56)).toBe('Your ex-husband’s sister');
		expect(t(56, 54)).toBe('Your brother’s ex-wife');
		expect(t(59, 61)).toBe('Your mother-in-law');
	});
});
