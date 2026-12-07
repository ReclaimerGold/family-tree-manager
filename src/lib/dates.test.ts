import { describe, expect, it } from 'vitest';
import { ambiguousChoices, composeDate, dateParts, dateProblem, formatDate, parseDate } from './dates';

describe('formatDate', () => {
	it('writes stored dates the way people read them', () => {
		expect(formatDate('14 JUL 1995')).toBe('14 Jul 1995');
		expect(formatDate('ABT 1850')).toBe('about 1850');
		expect(formatDate('BET 1850 AND 1860')).toBe('between 1850 and 1860');
		expect(formatDate('BEF MAR 1900')).toBe('before Mar 1900');
		expect(formatDate('04-06-2019')).toBe('04-06-2019');
		expect(formatDate(null)).toBe('');
	});
});

describe('numeric dates', () => {
	it('reads them when the day and month can’t be mixed up', () => {
		expect(parseDate('25/12/2019')).toEqual({ text: '25 DEC 2019', iso: '2019-12-25', year: 2019 });
		expect(parseDate('12/25/2019')).toEqual({ text: '25 DEC 2019', iso: '2019-12-25', year: 2019 });
	});
	it('keeps ambiguous ones as typed but still knows the year', () => {
		expect(parseDate('04-06-2019')).toEqual({ text: '04-06-2019', iso: null, year: 2019 });
	});
});

describe('the date picker', () => {
	const today = new Date('2026-12-06T12:00:00Z');
	it('reads stored dates into parts and writes them back in one standard form', () => {
		for (const [input, out] of [
			['14 JUL 1995', '14 JUL 1995'],
			['Jul 14, 1995', '14 JUL 1995'],
			['1995-07-14', '14 JUL 1995'],
			['about 1850', 'ABT 1850'],
			['CAL 1850', 'ABT 1850'],
			['bef mar 1900', 'BEF MAR 1900'],
			['BET 1698 AND 1727', 'BET 1698 AND 1727'],
			['FROM 1900 TO 1910', 'FROM 1900 TO 1910'],
			['FROM 1900', 'FROM 1900'],
			['1792', '1792']
		])
			expect(composeDate(dateParts(input)!)).toBe(out);
	});
	it('refuses what it can’t read', () => {
		for (const bad of ['6 FEB', '16 OCT 17', '04-06-2019', 'sometime', '12 1900']) expect(dateParts(bad)).toBeNull();
	});
	it('explains problems in words', () => {
		expect(dateProblem('6 FEB', today)).toBe('“6 FEB” has no year');
		expect(dateProblem('04-06-2019', today)).toMatch(/two ways/);
		expect(dateProblem('30 FEB 1900', today)).toBe('There’s no 30 Feb in 1900');
		expect(dateProblem('16 OCT 17', today)).toBe('“16 OCT 17”: the year needs all four digits');
		expect(dateProblem('2030', today)).toMatch(/future/);
		expect(dateProblem('BET 1900 AND 1890', today)).toMatch(/after the first/);
		expect(dateProblem('ABT 1850', today)).toBeNull();
		expect(dateProblem('', today)).toBeNull();
	});
	it('offers both readings of an ambiguous date', () => {
		expect(ambiguousChoices('04-06-2019')).toEqual(['4 JUN 2019', '6 APR 2019']);
		expect(ambiguousChoices('12/12/2019')).toEqual(['12 DEC 2019']);
	});
});
