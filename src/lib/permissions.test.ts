import { describe, expect, it } from 'vitest';
import { accessFor } from './permissions';
import { ageOn, parseDate } from './dates';

const today = new Date(Date.UTC(2026, 11, 5));

describe('accessFor', () => {
	it('lets an active adult editor edit', () => {
		expect(accessFor({ role: 'editor', status: 'active', dob: '1980-01-01' }, today)).toEqual({
			canRead: true,
			canEdit: true,
			canAdmin: false,
			canPost: true,
			isMinor: false
		});
	});

	it('never lets a minor edit or administer, whatever the stored role', () => {
		for (const role of ['viewer', 'editor', 'admin'] as const) {
			const a = accessFor({ role, status: 'active', dob: '2010-06-01' }, today);
			expect(a).toMatchObject({ canRead: true, canEdit: false, canAdmin: false, canPost: false, isMinor: true });
		}
	});

	it('treats the 18th birthday precisely', () => {
		expect(accessFor({ role: 'editor', status: 'active', dob: '2008-12-06' }, today).canEdit).toBe(false);
		expect(accessFor({ role: 'editor', status: 'active', dob: '2008-12-05' }, today).canEdit).toBe(true);
	});

	it('uses the younger of registered and in-tree birth dates', () => {
		const a = accessFor({ role: 'editor', status: 'active', dob: '1990-01-01', linkedPersonDob: '2015-01-01' }, today);
		expect(a.canEdit).toBe(false);
	});

	it('pending and disabled users can read nothing', () => {
		expect(accessFor({ role: 'admin', status: 'pending', dob: '1980-01-01' }, today).canRead).toBe(false);
		expect(accessFor({ role: 'admin', status: 'disabled', dob: '1980-01-01' }, today).canEdit).toBe(false);
	});

	it('viewers (e.g. approved unmatched adults) are read-only', () => {
		expect(accessFor({ role: 'viewer', status: 'active', dob: '1980-01-01' }, today)).toMatchObject({ canRead: true, canEdit: false });
	});

	it('lets any approved adult share memories, but not minors or pending users', () => {
		expect(accessFor({ role: 'viewer', status: 'active', dob: '1980-01-01' }, today).canPost).toBe(true);
		expect(accessFor({ role: 'viewer', status: 'active', dob: '2012-01-01' }, today).canPost).toBe(false);
		expect(accessFor({ role: 'editor', status: 'pending', dob: '1980-01-01' }, today).canPost).toBe(false);
	});
});

describe('dates', () => {
	it('computes age', () => {
		expect(ageOn('2000-12-06', today)).toBe(25);
		expect(ageOn('2000-12-05', today)).toBe(26);
	});

	it('parses common formats', () => {
		expect(parseDate('Jan 5, 1900').iso).toBe('1900-01-05');
		expect(parseDate('5 january 1900')).toMatchObject({ iso: '1900-01-05', text: '5 JAN 1900' });
		expect(parseDate('1900-01-05').iso).toBe('1900-01-05');
		expect(parseDate('BET 1900 AND 1910')).toMatchObject({ iso: null, year: 1900 });
		expect(parseDate('31 FEB 1900').iso).toBeNull();
		expect(parseDate('garbage')).toMatchObject({ text: 'garbage', iso: null, year: null });
		expect(parseDate('')).toMatchObject({ text: '', iso: null });
	});
});
