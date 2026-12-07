import { error, redirect } from '@sveltejs/kit';
import type { SessionUser } from './auth';

export function requireReader(user: SessionUser | null): SessionUser {
	if (!user) redirect(303, '/login');
	if (!user.access.canRead) redirect(303, '/pending');
	return user;
}

export function requireEditor(user: SessionUser | null): SessionUser {
	const u = requireReader(user);
	if (!u.access.canEdit) error(403, u.access.isMinor ? 'Members under 18 have read-only access.' : 'You have read-only access.');
	return u;
}

export function requireAdmin(user: SessionUser | null): SessionUser {
	const u = requireReader(user);
	if (!u.access.canAdmin) error(403, 'Administrators only.');
	return u;
}
