/**
 * Loads Google's Maps JavaScript API once, on the first page that needs it (the composer's place search,
 * the places map). Nothing is fetched from Google until then, and never when no key is set.
 */
import { useEffect, useState } from 'react';

const CALLBACK = '__familyMapsReady';
let loading: Promise<typeof google.maps> | null = null;
let authFailed = false;
const AUTH_EVENT = 'family-maps-auth-failure';

declare global {
	interface Window {
		[CALLBACK]?: () => void;
		gm_authFailure?: () => void;
	}
}

export function loadMaps(key: string): Promise<typeof google.maps> {
	if (typeof window === 'undefined') return Promise.reject(new Error('Maps load in the browser only.'));
	if (authFailed) return Promise.reject(new Error(AUTH_MESSAGE));
	if (typeof window.google?.maps?.importLibrary === 'function') return Promise.resolve(window.google.maps);
	loading ??= new Promise((resolve, reject) => {
		// Google calls this when the key is wrong or not allowed on this address
		window.gm_authFailure = () => {
			authFailed = true;
			window.dispatchEvent(new Event(AUTH_EVENT));
		};
		window[CALLBACK] = () => resolve(window.google.maps);
		const s = document.createElement('script');
		s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, v: 'weekly', loading: 'async', callback: CALLBACK })}`;
		s.async = true;
		s.onerror = () => {
			loading = null;
			s.remove();
			reject(new Error('Google Maps couldn’t be reached. Check your connection and try again.'));
		};
		document.head.append(s);
	});
	return loading;
}

const AUTH_MESSAGE = 'Google Maps turned down this site’s key. An administrator can check it in Google Cloud.';

/** The error to show when Google refuses the key (after loading, so it can change while a page is open). */
export function useMapsAuthError(): string {
	const [failed, setFailed] = useState(authFailed);
	useEffect(() => {
		const on = () => setFailed(true);
		window.addEventListener(AUTH_EVENT, on);
		return () => window.removeEventListener(AUTH_EVENT, on);
	}, []);
	return failed ? AUTH_MESSAGE : '';
}
