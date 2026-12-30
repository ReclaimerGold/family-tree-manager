/**
 * Where a memory happened. Picked from Google Maps (a name, an address, a point and Google's place id)
 * or, when maps aren't set up or nothing fits ("Grandma's kitchen"), just a name in the sharer's words.
 * Empty `name` means nobody said.
 */
export interface Place {
	name: string;
	address: string;
	/** Google's place id ('' for a name without a pin). */
	placeId: string;
	lat: number | null;
	lng: number | null;
}

export const NO_PLACE: Place = { name: '', address: '', placeId: '', lat: null, lng: null };

const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const coord = (v: unknown, limit: number) => {
	if (v === '' || v == null) return null;
	const n = Number(v);
	return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e6) / 1e6 : null;
};

/** A place from form fields (or anything else), tidied: a pin needs both coordinates, and everything needs a name. */
export function cleanPlace(raw: { name?: unknown; address?: unknown; placeId?: unknown; lat?: unknown; lng?: unknown }): Place {
	const address = clip(raw.address, 300);
	const name = clip(raw.name, 200) || address.split(',')[0].trim();
	if (!name) return NO_PLACE;
	const lat = coord(raw.lat, 90);
	const lng = coord(raw.lng, 180);
	const pinned = lat != null && lng != null;
	return {
		name,
		address,
		placeId: pinned ? clip(raw.placeId, 300).replace(/[^\w-]/g, '') : '',
		lat: pinned ? lat : null,
		lng: pinned ? lng : null
	};
}

export const hasPin = (p: Place): p is Place & { lat: number; lng: number } => p.lat != null && p.lng != null;

/**
 * Memories at the same spot share a key: the point (to about a metre) when there is one, else the name.
 * Used to group the places page and to link a memory to its place.
 */
export function placeKey(p: Place): string {
	if (hasPin(p)) return `@${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
	return `n:${p.name.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
}

/** The place on Google Maps, in a new tab. */
export function googleMapsUrl(p: Place): string {
	const sp = new URLSearchParams({ api: '1' });
	if (hasPin(p)) {
		sp.set('query', `${p.lat},${p.lng}`);
		if (p.placeId) sp.set('query_place_id', p.placeId);
	} else sp.set('query', [p.name, p.address].filter(Boolean).join(', '));
	return `https://www.google.com/maps/search/?${sp}`;
}

/** The address without the name repeated at its start ("Central Park, New York, NY" under "Central Park"). */
export function addressLine(p: Place): string {
	const a = p.address;
	if (!a) return '';
	if (a.toLowerCase() === p.name.toLowerCase()) return '';
	const lead = `${p.name}, `;
	return a.toLowerCase().startsWith(lead.toLowerCase()) ? a.slice(lead.length) : a;
}
