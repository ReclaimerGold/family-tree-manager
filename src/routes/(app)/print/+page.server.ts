import { requireReader } from '#lib/server/guards.ts';
import { defaultFocus, getPerson } from '#lib/server/people.ts';
import { buildDocument } from '#lib/server/print.ts';
import { readOptions, type PrintOptions } from '#lib/print.ts';
import type { PageServerLoad } from './$types';

/** The print builder. Everything it shows is decided by the address (see #lib/print.ts). */
export const load: PageServerLoad = ({ url, locals }) => {
	const user = requireReader(locals.user);
	const asked = readOptions(url.searchParams);
	// the person defaults to the viewer, then to the head of the oldest family
	const person = [asked.person, user.personId, defaultFocus()].find((id) => id != null && getPerson(id)) ?? null;
	const doc = buildDocument(user, { ...asked, person });
	const options: PrintOptions = { ...asked, person, include: doc.include };
	return {
		options,
		doc,
		preparedBy: `${user.given.replace(/,/g, '')} ${user.surname}`.trim(),
		generated: new Date().toISOString()
	};
};
