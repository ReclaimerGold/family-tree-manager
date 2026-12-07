import { describe, expect, it } from 'vitest';
import { cleanWhen, isoOf, timeText, whenText } from './memory-when.ts';

const today = new Date('2026-12-06T12:00:00Z');

describe('memory dates', () => {
	it('keeps words exactly as written', () => {
		expect(cleanWhen('text', '  Summer at the lake, early 80s ', '', today)).toEqual({ mode: 'text', happened: 'Summer at the lake, early 80s', time: '' });
		expect(whenText({ mode: 'text', happened: 'Christmas 1999', time: '' })).toBe('Christmas 1999');
	});

	it('accepts approximate dates and tidies them', () => {
		expect(cleanWhen('date', 'about 1985', '', today)).toEqual({ mode: 'date', happened: 'ABT 1985', time: '' });
		expect(cleanWhen('date', 'BET 1980 AND 1985', '', today)).toMatchObject({ happened: 'BET 1980 AND 1985' });
		expect(whenText({ mode: 'date', happened: 'ABT 1985', time: '' })).toBe('about 1985');
	});

	it('rejects unreadable and future dates', () => {
		expect(typeof cleanWhen('date', '30 FEB 1950', '', today)).toBe('string');
		expect(typeof cleanWhen('date', '2031', '', today)).toBe('string');
		expect(typeof cleanWhen('exact', 'Summer 1985', '', today)).toBe('string');
	});

	it('needs a full day for an exact date, with an optional time', () => {
		expect(typeof cleanWhen('exact', 'JUL 1995', '', today)).toBe('string');
		expect(cleanWhen('exact', '14 JUL 1995', '14:30', today)).toEqual({ mode: 'exact', happened: '14 JUL 1995', time: '14:30' });
		expect(cleanWhen('exact', '14 JUL 1995', '', today)).toEqual({ mode: 'exact', happened: '14 JUL 1995', time: '' });
		expect(typeof cleanWhen('exact', '14 JUL 1995', '25:00', today)).toBe('string');
		expect(whenText({ mode: 'exact', happened: '14 JUL 1995', time: '14:30' })).toBe('14 Jul 1995, 2:30 pm');
		expect(whenText({ mode: 'exact', happened: '14 JUL 1995', time: '00:05' })).toBe('14 Jul 1995, 12:05 am');
	});

	it('empty means nobody said', () => {
		expect(cleanWhen('exact', '  ', '09:00', today)).toEqual({ mode: 'text', happened: '', time: '' });
		expect(whenText({ mode: 'date', happened: '', time: '' })).toBe('');
	});

	it('converts for the date input', () => {
		expect(isoOf('14 JUL 1995')).toBe('1995-07-14');
		expect(isoOf('ABT 1995')).toBe('');
		expect(isoOf('JUL 1995')).toBe('');
		expect(timeText('12:00')).toBe('12:00 pm');
	});
});
