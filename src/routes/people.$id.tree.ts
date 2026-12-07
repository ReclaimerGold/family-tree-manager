import { redirect } from '#lib/server/http.ts';
import type { Route } from './+types/people.$id.tree';

// The map lives on the home page now; keep old links working.
export function loader({ params }: Route.LoaderArgs) {
	redirect(308, `/?at=${encodeURIComponent(params.id)}`);
}
