import { useEffect, useRef, useState } from 'react';
import { scoped } from './css.ts';
import { loadMaps, useMapsAuthError } from './google-maps.ts';
import styles from './PlacesMap.module.css';

const c = scoped(styles);

export interface MapPin {
	key: string;
	name: string;
	lat: number;
	lng: number;
	count: number;
	/** A photo from there, for the pin. */
	cover: string | null;
}

// Warm paper and brown ink, like the family tree. (Styles like these apply to maps without a cloud map id.)
const LIGHT: google.maps.MapTypeStyle[] = [
	{ elementType: 'geometry', stylers: [{ color: '#f5f0ea' }] },
	{ elementType: 'labels.text.fill', stylers: [{ color: '#5c4f45' }] },
	{ elementType: 'labels.text.stroke', stylers: [{ color: '#fefdfc' }] },
	{ featureType: 'poi', stylers: [{ visibility: 'off' }] },
	{ featureType: 'poi.park', stylers: [{ visibility: 'on' }] },
	{ featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e4e6d4' }] },
	{ featureType: 'poi.park', elementType: 'labels', stylers: [{ visibility: 'off' }] },
	{ featureType: 'transit', stylers: [{ visibility: 'off' }] },
	{ featureType: 'road', elementType: 'geometry', stylers: [{ color: '#fefdfc' }] },
	{ featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#e6dccf' }] },
	{ featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
	{ featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#ede3d6' }] },
	{ featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#d9cabb' }] },
	{ featureType: 'water', elementType: 'geometry', stylers: [{ color: '#d3dde3' }] },
	{ featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#7d8c96' }] },
	{ featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#b9ad9f' }] },
	{ featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] }
];
const DARK: google.maps.MapTypeStyle[] = [
	{ elementType: 'geometry', stylers: [{ color: '#1a1816' }] },
	{ elementType: 'labels.text.fill', stylers: [{ color: '#b3a79b' }] },
	{ elementType: 'labels.text.stroke', stylers: [{ color: '#111111' }] },
	{ featureType: 'poi', stylers: [{ visibility: 'off' }] },
	{ featureType: 'poi.park', stylers: [{ visibility: 'on' }] },
	{ featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1f231b' }] },
	{ featureType: 'poi.park', elementType: 'labels', stylers: [{ visibility: 'off' }] },
	{ featureType: 'transit', stylers: [{ visibility: 'off' }] },
	{ featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2e2925' }] },
	{ featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#24201d' }] },
	{ featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
	{ featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3a332d' }] },
	{ featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1418' }] },
	{ featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5d6b74' }] },
	{ featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#5e524d' }] },
	{ featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] }
];

const PIN_SVG =
	'<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M8 14.5s4.5-4.2 4.5-8a4.5 4.5 0 0 0-9 0c0 3.8 4.5 8 4.5 8z"/><circle cx="8" cy="6.5" r="1.6"/></svg>';

/** A pin as plain HTML on the map, so it can look like the rest of the site. */
function pinOverlay(maps: typeof google.maps, pin: MapPin, onclick: () => void) {
	class Pin extends maps.OverlayView {
		el: HTMLButtonElement;
		pos: google.maps.LatLng;
		constructor() {
			super();
			this.pos = new maps.LatLng(pin.lat, pin.lng);
			const el = document.createElement('button');
			el.type = 'button';
			el.className = c('pin');
			el.title = `${pin.name} · ${pin.count === 1 ? '1 memory' : `${pin.count} memories`}`;
			el.setAttribute('aria-label', el.title);
			const face = document.createElement('span');
			face.className = c('face');
			if (pin.cover) {
				const img = document.createElement('img');
				img.src = pin.cover;
				img.alt = '';
				img.loading = 'lazy';
				face.append(img);
			} else face.innerHTML = PIN_SVG;
			el.append(face);
			if (pin.count > 1) {
				const n = document.createElement('span');
				n.className = c('count');
				n.textContent = String(pin.count);
				el.append(n);
			}
			el.addEventListener('click', (e) => {
				e.stopPropagation();
				onclick();
			});
			this.el = el;
		}
		onAdd() {
			this.getPanes()?.overlayMouseTarget.append(this.el);
		}
		draw() {
			const p = this.getProjection()?.fromLatLngToDivPixel(this.pos);
			if (!p) return;
			this.el.style.left = `${p.x}px`;
			this.el.style.top = `${p.y}px`;
		}
		onRemove() {
			this.el.remove();
		}
	}
	return new Pin();
}

/** Every place with a pin, on Google Maps. Clicking a pin picks that place; picking one moves the map to it. */
export default function PlacesMap({
	apiKey,
	pins,
	selected,
	onselect
}: {
	apiKey: string;
	pins: MapPin[];
	selected: string | null;
	onselect: (key: string) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const map = useRef<google.maps.Map | null>(null);
	const overlays = useRef(new Map<string, ReturnType<typeof pinOverlay>>());
	const [ready, setReady] = useState(false);
	const [error, setError] = useState('');
	const authError = useMapsAuthError();
	const pick = useRef(onselect);
	pick.current = onselect;

	useEffect(() => {
		let gone = false;
		loadMaps(apiKey)
			.then(async () => {
				const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
				if (gone || !box.current) return;
				const dark = window.matchMedia('(prefers-color-scheme: dark)');
				map.current = new Map(box.current, {
					center: { lat: 30, lng: 0 },
					zoom: 2,
					styles: dark.matches ? DARK : LIGHT,
					backgroundColor: dark.matches ? '#1a1816' : '#f5f0ea',
					mapTypeControl: false,
					streetViewControl: false,
					fullscreenControl: false,
					clickableIcons: false,
					gestureHandling: 'greedy'
				});
				dark.addEventListener('change', (e) => map.current?.setOptions({ styles: e.matches ? DARK : LIGHT }));
				setReady(true);
			})
			.catch((e) => !gone && setError(e instanceof Error ? e.message : 'The map couldn’t be loaded.'));
		return () => {
			gone = true;
		};
	}, [apiKey]);

	// the pins, and the whole lot in view whenever they change
	const pinIds = pins.map((p) => p.key).join('|');
	useEffect(() => {
		const m = map.current;
		if (!ready || !m) return;
		for (const o of overlays.current.values()) o.setMap(null);
		overlays.current.clear();
		const bounds = new google.maps.LatLngBounds();
		for (const pin of pins) {
			const o = pinOverlay(google.maps, pin, () => pick.current(pin.key));
			o.setMap(m);
			overlays.current.set(pin.key, o);
			bounds.extend({ lat: pin.lat, lng: pin.lng });
		}
		if (pins.length === 1) {
			m.setCenter(bounds.getCenter());
			m.setZoom(12);
		} else if (pins.length > 1 && !selected) m.fitBounds(bounds, 60);
	}, [ready, pinIds]);

	// the place picked: its pin stands out, and the map goes there
	useEffect(() => {
		const m = map.current;
		if (!ready || !m) return;
		for (const [key, o] of overlays.current) o.el.classList.toggle(styles.on, key === selected);
		const pin = selected ? pins.find((p) => p.key === selected) : null;
		if (pin) {
			m.panTo({ lat: pin.lat, lng: pin.lng });
			if ((m.getZoom() ?? 0) < 11) m.setZoom(13);
		}
	}, [ready, selected, pinIds]);

	const problem = authError || error;
	return (
		<div className={c('mapbox')}>
			<div ref={box} className={c('gmap')} />
			{problem ? (
				<div className={c('overlay')}>
					<p>{problem}</p>
				</div>
			) : (
				!ready && <div className={c('overlay')}>Loading the map…</div>
			)}
			{ready && !problem && pins.length === 0 && (
				<div className={c('overlay soft')}>
					<p>None of these places has a pin on the map yet. Pick a place from the search when you share or edit a memory.</p>
				</div>
			)}
		</div>
	);
}
