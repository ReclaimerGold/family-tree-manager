import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { scoped } from './css.ts';
import { loadMaps, useMapsAuthError } from './google-maps.ts';
import { NO_PLACE, addressLine, googleMapsUrl, hasPin, type Place } from './places.ts';
import { useMapsKey } from './user.ts';
import styles from './PlaceField.module.css';

const c = scoped(styles);

type Hit = { kind: 'google'; id: string; main: string; sub: string; prediction: google.maps.places.PlacePrediction } | { kind: 'words'; main: string };

export function PinIcon({ size = 15 }: { size?: number }) {
	return (
		<svg className={c('pinicon')} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
			<path d="M8 14.5s4.5-4.2 4.5-8a4.5 4.5 0 0 0-9 0c0 3.8 4.5 8 4.5 8z" />
			<circle cx="8" cy="6.5" r="1.6" />
		</svg>
	);
}

/**
 * Where a memory happened. With a Google Maps key: search Google's places as you type (or keep your own words
 * without a pin), then rename it to what the family calls it. Without a key: just a name.
 * The value travels in hidden place_* fields.
 */
export default function PlaceField({ value, onchange }: { value: Place; onchange: (p: Place) => void }) {
	const key = useMapsKey();
	const authError = useMapsAuthError();
	const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
	const [q, setQ] = useState('');
	const [hits, setHits] = useState<Hit[]>([]);
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const input = useRef<HTMLInputElement>(null);
	const nameInput = useRef<HTMLInputElement>(null);
	// one session per search (typing, then picking), as Google bills it
	const session = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
	const asked = useRef(0);
	const maps = !!key && !authError;

	// ask Google a moment after typing stops; a newer question wins over a slower older answer
	useEffect(() => {
		const text = q.trim();
		if (!maps || text.length < 2) {
			setHits(text ? [{ kind: 'words', main: text }] : []);
			return;
		}
		const n = ++asked.current;
		const t = setTimeout(async () => {
			try {
				await loadMaps(key);
				const { AutocompleteSuggestion, AutocompleteSessionToken } = (await google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
				session.current ??= new AutocompleteSessionToken();
				const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: text, sessionToken: session.current });
				if (n !== asked.current) return;
				const found: Hit[] = suggestions
					.map((s) => s.placePrediction)
					.filter((p): p is google.maps.places.PlacePrediction => !!p)
					.slice(0, 5)
					.map((p) => ({ kind: 'google', id: p.placeId, main: p.mainText?.text ?? p.text.text, sub: p.secondaryText?.text ?? '', prediction: p }));
				setHits([...found, { kind: 'words', main: text }]);
				setError('');
			} catch (e) {
				if (n !== asked.current) return;
				setHits([{ kind: 'words', main: text }]);
				setError(e instanceof Error && /reach|turned down/.test(e.message) ? e.message : 'Google Maps search isn’t working right now. You can still type the place in your own words.');
			}
		}, 220);
		return () => clearTimeout(t);
	}, [q, maps, key]);

	// new results: back to the first one
	const [seen, setSeen] = useState(hits);
	if (seen !== hits) {
		setSeen(hits);
		setActive(0);
	}

	async function choose(h: Hit) {
		setOpen(false);
		if (h.kind === 'words') {
			onchange({ ...NO_PLACE, name: h.main.slice(0, 200) });
			setQ('');
			return;
		}
		setBusy(true);
		try {
			const place = h.prediction.toPlace();
			await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
			session.current = null;
			const loc = place.location;
			onchange({
				name: (place.displayName || h.main).slice(0, 200),
				address: (place.formattedAddress || h.sub).slice(0, 300),
				placeId: place.id,
				lat: loc ? loc.lat() : null,
				lng: loc ? loc.lng() : null
			});
			setQ('');
			setError('');
			// straight to the name, to call it what the family calls it
			requestAnimationFrame(() => nameInput.current?.focus());
		} catch {
			setError('That place couldn’t be looked up. Please try again, or keep your own words.');
		} finally {
			setBusy(false);
		}
	}

	function onkeydown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			if (!hits.length) return;
			e.preventDefault();
			setOpen(true);
			setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length);
		} else if (e.key === 'Enter') {
			// never submits the memory from here
			e.preventDefault();
			if (open && hits[active]) choose(hits[active]);
		} else if (e.key === 'Escape' && open) {
			e.preventDefault();
			setOpen(false);
		}
	}

	const hidden = (
		<>
			<input type="hidden" name="place_name" value={value.name} />
			<input type="hidden" name="place_address" value={value.address} />
			<input type="hidden" name="place_id" value={value.placeId} />
			<input type="hidden" name="place_lat" value={value.lat ?? ''} />
			<input type="hidden" name="place_lng" value={value.lng ?? ''} />
		</>
	);

	// no maps: a name, in the sharer's words
	if (!key)
		return (
			<>
				{hidden}
				<input
					className={c('words')}
					type="text"
					value={value.name}
					onChange={(e) => onchange({ ...NO_PLACE, name: e.target.value })}
					maxLength={200}
					placeholder="e.g. Grandma’s farm, Lancaster"
					aria-label="Where, in your words"
				/>
			</>
		);

	if (value.name || value.lat != null)
		return (
			<div className={c('chosen')}>
				{hidden}
				<PinIcon size={18} />
				<div className={c('cbody')}>
					<input
						ref={nameInput}
						className={c('cname')}
						type="text"
						value={value.name}
						onChange={(e) => {
							// words without a pin, all rubbed out: back to searching
							if (!e.target.value && !hasPin(value)) {
								onchange(NO_PLACE);
								requestAnimationFrame(() => input.current?.focus());
							} else onchange({ ...value, name: e.target.value });
						}}
						maxLength={200}
						placeholder="What the family calls it"
						aria-label="Name of the place"
						title="Rename it to what the family calls it"
					/>
					<div className={c('csub')}>
						{addressLine(value) && <span>{addressLine(value)}</span>}
						{hasPin(value) ? (
							<a href={googleMapsUrl(value)} target="_blank" rel="noopener noreferrer">
								On Google Maps ↗
							</a>
						) : (
							<span className={c('muted')}>No pin on the map</span>
						)}
					</div>
				</div>
				<button
					type="button"
					className={c('clear')}
					aria-label="Remove the place"
					onClick={() => {
						onchange(NO_PLACE);
						requestAnimationFrame(() => input.current?.focus());
					}}
				>
					<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
						<path d="M3 3l6 6M9 3l-6 6" />
					</svg>
				</button>
			</div>
		);

	return (
		<div className={c('field')}>
			{hidden}
			<div className={c('search')}>
				<PinIcon />
				<input
					ref={input}
					type="text"
					value={q}
					onChange={(e) => {
						setQ(e.target.value);
						setOpen(true);
					}}
					onFocus={() => setOpen(true)}
					onBlur={() => setTimeout(() => setOpen(false), 150)}
					onKeyDown={onkeydown}
					maxLength={200}
					placeholder="Search for a place, an address, a town…"
					aria-label="Where it happened"
					role="combobox"
					aria-expanded={open && hits.length > 0}
					aria-controls={`places-${uid}`}
					aria-activedescendant={open && hits[active] ? `place-${uid}-${active}` : undefined}
					aria-autocomplete="list"
					autoComplete="off"
					disabled={busy}
				/>
				{busy && <span className={c('spin')} aria-label="Looking it up" />}
			</div>
			{open && hits.length > 0 && (
				<ul id={`places-${uid}`} role="listbox" className={c('hits')}>
					{hits.map((h, i) => (
						<li key={h.kind === 'google' ? h.id : 'words'} role="option" id={`place-${uid}-${i}`} aria-selected={i === active}>
							<button type="button" tabIndex={-1} className={c({ on: i === active, own: h.kind === 'words' })} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h)}>
								{h.kind === 'google' ? (
									<>
										<PinIcon />
										<span className={c('htext')}>
											<strong>{h.main}</strong>
											{h.sub && <small>{h.sub}</small>}
										</span>
									</>
								) : (
									<span className={c('htext')}>
										<span>
											Use “<strong>{h.main}</strong>” as it is
										</span>
										<small>Without a pin on the map</small>
									</span>
								)}
							</button>
						</li>
					))}
					{hits.some((h) => h.kind === 'google') && <li className={c('powered')} aria-hidden="true">Places from Google Maps</li>}
				</ul>
			)}
			{(error || authError) && <div className={c('note')}>{authError ? `${authError} You can still type the place in your own words.` : error}</div>}
		</div>
	);
}
