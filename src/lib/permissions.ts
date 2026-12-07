import { ageOn } from './dates';

export type Role = 'viewer' | 'editor' | 'admin';
export type Status = 'pending' | 'active' | 'disabled';

export const ADULT_AGE = 18;

export interface AccessInput {
	role: Role;
	status: Status;
	/** Date of birth the user registered with (YYYY-MM-DD). */
	dob: string;
	/** Date of birth recorded in the tree for the person this user is linked to, if any. */
	linkedPersonDob?: string | null;
}

export interface Access {
	canRead: boolean;
	canEdit: boolean;
	canAdmin: boolean;
	/** May share memories (stories, photos, videos). Any approved adult, whatever their role. */
	canPost: boolean;
	isMinor: boolean;
}

/**
 * The single source of truth for what a user may do.
 *
 * - Only `active` users can read anything.
 * - Anyone under 18 is read-only, no matter what role is stored. The age is
 *   re-computed on every request, so a stored role is never trusted for a minor,
 *   and a viewer who turns 18 can be promoted without any data migration.
 * - If the user is linked to a person in the tree, the *younger* of the two
 *   birth dates is used, so someone cannot gain edit rights by registering with
 *   a false date of birth.
 */
export function accessFor(input: AccessInput, today: Date = new Date()): Access {
	const ages = [ageOn(input.dob, today)];
	if (input.linkedPersonDob) ages.push(ageOn(input.linkedPersonDob, today));
	const isMinor = Math.min(...ages) < ADULT_AGE;

	const canRead = input.status === 'active';
	const canEdit = canRead && !isMinor && (input.role === 'editor' || input.role === 'admin');
	const canAdmin = canRead && !isMinor && input.role === 'admin';
	const canPost = canRead && !isMinor;
	return { canRead, canEdit, canAdmin, canPost, isMinor };
}
