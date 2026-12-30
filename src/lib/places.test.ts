import { describe, expect, it } from 'vitest';
import { NO_PLACE, addressLine, cleanPlace, googleMapsUrl, placeKey } from './places';

describe('places', () => {
	it('needs a name, and both coordinates for a pin', () => {
		expect(cleanPlace({})).toEqual(NO_PLACE);
		expect(cleanPlace({ name: '   ' })).toEqual(NO_PLACE);
		expect(cleanPlace({ name: 'The lake house', lat: '44.1', placeId: 'abc' })).toEqual({ ...NO_PLACE, name: 'The lake house' });
		expect(cleanPlace({ name: 'Nowhere', lat: '91', lng: '0' }).lat).toBeNull();
		expect(cleanPlace({ name: 'Edge', lat: '-90', lng: '180' })).toMatchObject({ lat: -90, lng: 180 });
		// a pin with no name takes the start of its address
		expect(cleanPlace({ address: 'Lancaster, PA, USA', lat: 40, lng: -76 }).name).toBe('Lancaster');
	});

	it('groups memories at the same spot', () => {
		const a = cleanPlace({ name: 'Farm', lat: 40.0379001, lng: -76.3055 });
		const b = cleanPlace({ name: 'Grandma’s farm', lat: 40.0379002, lng: -76.3055 });
		expect(placeKey(a)).toBe(placeKey(b));
		expect(placeKey(cleanPlace({ name: 'Café  Rouge!' }))).toBe(placeKey(cleanPlace({ name: 'cafe rouge' })));
	});

	it('shows the address without the name repeated, and links to Google Maps', () => {
		const p = cleanPlace({ name: 'Central Park', address: 'Central Park, New York, NY, USA', placeId: 'ChIJ4zGFAZpYwokRGUGph3Mf37k', lat: 40.78, lng: -73.97 });
		expect(addressLine(p)).toBe('New York, NY, USA');
		expect(googleMapsUrl(p)).toBe('https://www.google.com/maps/search/?api=1&query=40.78%2C-73.97&query_place_id=ChIJ4zGFAZpYwokRGUGph3Mf37k');
		expect(googleMapsUrl(cleanPlace({ name: 'Grandma’s kitchen' }))).toContain('query=Grandma%E2%80%99s+kitchen');
	});
});
