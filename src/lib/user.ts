import { useRouteLoaderData } from 'react-router';
import type { loader } from '../root.tsx';

/** The signed-in member as every page sees it (SvelteKit's page.data.user), or null. */
export function useUser() {
	return useRouteLoaderData<typeof loader>('root')?.user ?? null;
}
export type PageUser = NonNullable<ReturnType<typeof useUser>>;

/** The Google Maps browser key, or '' when maps aren't set up (places are then just names). */
export function useMapsKey(): string {
	return useRouteLoaderData<typeof loader>('root')?.mapsKey ?? '';
}
