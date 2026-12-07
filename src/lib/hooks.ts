import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

/** useLayoutEffect in the browser, nothing on the server (no warning during server rendering). */
export const useIsoLayoutEffect = typeof window === 'undefined' ? () => {} : useLayoutEffect;

/** Svelte's bind:clientWidth / bind:clientHeight. */
export function useClientSize<T extends HTMLElement>(ref: RefObject<T | null>, initial = { width: 0, height: 0 }) {
	const [size, setSize] = useState(initial);
	useIsoLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const update = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, [ref]);
	return size;
}
export const useClientWidth = <T extends HTMLElement>(ref: RefObject<T | null>, initial = 0) => useClientSize(ref, { width: initial, height: 0 }).width;
export const useClientHeight = <T extends HTMLElement>(ref: RefObject<T | null>, initial = 0) => useClientSize(ref, { width: 0, height: initial }).height;

/** A value kept in localStorage (read after hydration, so the server and first render agree). */
export function useStoredState<T extends string>(key: string, initial: T): [T, (v: T) => void] {
	const [v, setV] = useState<T>(initial);
	useEffect(() => {
		try {
			const s = localStorage.getItem(key);
			if (s != null) setV(s as T);
		} catch {
			/* private mode */
		}
	}, [key]);
	return [
		v,
		(nv: T) => {
			setV(nv);
			try {
				localStorage.setItem(key, nv);
			} catch {
				/* private mode */
			}
		}
	];
}
