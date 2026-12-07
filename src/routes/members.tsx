import { Outlet } from 'react-router';
import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import type { Route } from './+types/members';

/** Every page under here is for approved members only; this runs before any of their loaders. */
export const middleware: Route.MiddlewareFunction[] = [
	({ context }) => {
		requireReader(getUser(context));
	}
];

export default function Members() {
	return <Outlet />;
}
