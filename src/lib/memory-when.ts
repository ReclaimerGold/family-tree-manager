/**
 * When a memory happened, entered one of three ways:
 *   'date'  : an approximate or partial date from the date picker ("ABT 1985", "JUN 1972", "BET 1980 AND 1985")
 *   'exact' : a full day ("14 JUL 1995") with an optional 24-hour time ("14:30")
 *   'text'  : the sharer's own words ("Summer at the lake, early 80s")
 * Empty `happened` means nobody said; the time it was shared is never used in its place.
 */
import { dateParts, dateProblem, formatDate, normalizeDate, parseDate } from './dates.ts';

export type WhenMode = 'date' | 'exact' | 'text';
export const WHEN_MODES: WhenMode[] = ['date', 'exact', 'text'];
export const asWhenMode = (v: unknown): WhenMode => (WHEN_MODES.includes(v as WhenMode) ? (v as WhenMode) : 'text');

export interface When {
	mode: WhenMode;
	happened: string;
	time: string;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "14:30" → "2:30 pm". */
export function timeText(t: string): string {
	const m = TIME.exec(t);
	if (!m) return '';
	const h = +m[1];
	return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/** How a memory's date reads on the page ('' when nobody said). */
export function whenText(w: When): string {
	if (!w.happened) return '';
	if (w.mode === 'text') return w.happened;
	const d = formatDate(w.happened);
	return w.mode === 'exact' && w.time ? `${d}, ${timeText(w.time)}` : d;
}

/** "14 JUL 1995" → "1995-07-14" for a date input ('' if it isn't one full day). */
export function isoOf(happened: string): string {
	const p = dateParts(happened);
	if (!p || p.q || !p.a.d || !p.a.m) return '';
	return parseDate(happened).iso ?? '';
}

/**
 * Checks and tidies what the form sent. Returns the problem in words, or the clean value.
 * Dates must be readable and not in the future; an exact date needs day, month and year.
 */
export function cleanWhen(mode: WhenMode, happened: string, time: string, today = new Date()): When | string {
	const h = happened.trim();
	if (!h) return { mode: 'text', happened: '', time: '' };
	if (mode === 'text') return { mode, happened: h.slice(0, 100), time: '' };
	const problem = dateProblem(h, today);
	if (problem) return problem;
	const norm = normalizeDate(h);
	if (mode === 'exact') {
		const p = dateParts(norm);
		if (!p || p.q || !p.a.d || !p.a.m) return 'An exact date needs the day, month and year';
		const t = time.trim();
		if (t && !TIME.test(t)) return 'That time isn’t one we can read';
		return { mode, happened: norm, time: t };
	}
	return { mode, happened: norm, time: '' };
}
