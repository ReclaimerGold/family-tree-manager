/**
 * A person's profile picture on their page. Tapping it shows it larger; people allowed to change it can upload a
 * new one, drag and zoom it into the circle, or remove it. The square crop is made in the browser and uploaded
 * like any other photo (the server re-encodes it and strips location data).
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useFetcher } from 'react-router';
import { scoped } from './css.ts';
import { fullName, initials } from './people-format.ts';
import styles from './ProfilePhoto.module.css';

const c = scoped(styles);
const STAGE = 280; // crop area, CSS px
const OUT = 800; // saved picture, px square
const MAX_ZOOM = 4;

interface View {
	zoom: number;
	x: number;
	y: number;
}
type Size = { w: number; h: number };
const baseOf = (nat: Size) => (nat.w && nat.h ? STAGE / Math.min(nat.w, nat.h) : 1);

/** Keep the picture covering the whole crop area. */
function clamp(v: View, nat: Size): View {
	const s = baseOf(nat) * v.zoom;
	return { zoom: v.zoom, x: Math.min(0, Math.max(STAGE - nat.w * s, v.x)), y: Math.min(0, Math.max(STAGE - nat.h * s, v.y)) };
}
/** Zoom around a point in the crop area (the middle by default), keeping that spot still. */
function zoomed(v: View, nat: Size, z: number, cx = STAGE / 2, cy = STAGE / 2): View {
	z = Math.min(MAX_ZOOM, Math.max(1, z));
	const base = baseOf(nat);
	const old = base * v.zoom;
	const next = base * z;
	return clamp({ zoom: z, x: cx - ((cx - v.x) / old) * next, y: cy - ((cy - v.y) / old) * next }, nat);
}

export default function ProfilePhoto({
	person,
	canChange = false,
	dead = false,
	pet = null
}: {
	person: { id: number; given: string; surname: string; suffix?: string; sex: 'M' | 'F' | 'U'; photo?: string | null };
	canChange?: boolean;
	dead?: boolean;
	/** A pet's picture instead: its name, the icon shown when there's no picture, and where to post. */
	pet?: { name: string; icon: ReactNode; action: string } | null;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const img = useRef<HTMLImageElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const [src, setSrc] = useState<string | null>(null); // the picture being cropped
	const [nat, setNat] = useState<Size>({ w: 0, h: 0 });
	const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [dragging, setDragging] = useState(false);
	const fetcher = useFetcher<{ photoError?: string; photoSaved?: boolean }>();
	const sent = useRef(false);

	const name = pet ? pet.name : fullName(person);
	const ini = pet ? pet.icon : initials(person);
	const scale = baseOf(nat) * view.zoom;
	const dw = nat.w * scale;
	const dh = nat.h * scale;

	function open() {
		setError('');
		dialog.current?.showModal();
	}
	function close() {
		dialog.current?.close();
	}
	function onclose() {
		clearPick();
		setError('');
	}
	function clearPick() {
		if (src) URL.revokeObjectURL(src);
		setSrc(null);
		setNat({ w: 0, h: 0 });
		if (fileInput.current) fileInput.current.value = '';
	}

	function choose(file: File | undefined) {
		if (!file) return;
		setError('');
		if (file.type && !file.type.startsWith('image/')) {
			setError('Please choose a picture (JPEG, PNG or WebP).');
			return;
		}
		if (file.size > 30 * 1024 * 1024) {
			setError('That picture is too large (the limit is 30 MB).');
			return;
		}
		clearPick();
		setSrc(URL.createObjectURL(file));
		setView((v) => ({ ...v, zoom: 1 }));
	}

	function loaded() {
		const el = img.current;
		if (!el) return;
		const n = { w: el.naturalWidth, h: el.naturalHeight };
		const s = STAGE / Math.min(n.w, n.h);
		setNat(n);
		setView({ zoom: 1, x: (STAGE - n.w * s) / 2, y: (STAGE - n.h * s) / 2 });
	}
	function failed() {
		clearPick();
		setError('That picture couldn’t be opened. iPhone photos may need saving as a JPEG first.');
	}

	const zoomTo = (z: number, cx?: number, cy?: number) => setView((v) => zoomed(v, nat, z, cx, cy));

	// dragging with a mouse or one finger, pinching with two
	const pointers = useRef(new Map<number, { x: number; y: number }>());
	const pinch = useRef(0);
	function spread() {
		const [a, b] = [...pointers.current.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	}
	function down(e: PointerEvent<HTMLDivElement>) {
		e.currentTarget.setPointerCapture(e.pointerId);
		pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		setDragging(true);
		if (pointers.current.size === 2) pinch.current = spread();
	}
	function move(e: PointerEvent<HTMLDivElement>) {
		const ps = pointers.current;
		const last = ps.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		ps.set(e.pointerId, now);
		if (ps.size === 1) {
			setView((v) => clamp({ ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y }, nat));
		} else if (ps.size === 2 && pinch.current) {
			const d = spread();
			const r = e.currentTarget.getBoundingClientRect();
			const [a, b] = [...ps.values()];
			const ratio = d / pinch.current;
			setView((v) => zoomed(v, nat, v.zoom * ratio, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top));
			pinch.current = d;
		}
	}
	function up(e: PointerEvent<HTMLDivElement>) {
		pointers.current.delete(e.pointerId);
		if (pointers.current.size < 2) pinch.current = 0;
		if (!pointers.current.size) setDragging(false);
	}
	// A wheel listener that can stop the page scrolling (React's own wheel listeners are passive).
	useEffect(() => {
		const el = stage.current;
		if (!el) return;
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			const r = el.getBoundingClientRect();
			const f = Math.exp(-e.deltaY / 400);
			setView((v) => zoomed(v, nat, v.zoom * f, e.clientX - r.left, e.clientY - r.top));
		};
		el.addEventListener('wheel', wheel, { passive: false });
		return () => el.removeEventListener('wheel', wheel);
	}, [src, nat]);
	function keys(e: KeyboardEvent<HTMLDivElement>) {
		const step = e.shiftKey ? 30 : 8;
		const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
		const m = moves[e.key];
		if (m) {
			e.preventDefault();
			setView((v) => clamp({ ...v, x: v.x + m[0], y: v.y + m[1] }, nat));
		} else if (e.key === '+' || e.key === '=') setView((v) => zoomed(v, nat, v.zoom * 1.15));
		else if (e.key === '-') setView((v) => zoomed(v, nat, v.zoom / 1.15));
	}

	// The page's action answers the post; the page's data reloads by itself afterwards.
	function post(fields: Record<string, string>) {
		const fd = new FormData();
		fd.set('intent', 'setPhoto');
		for (const [k, v] of Object.entries(fields)) fd.set(k, v);
		sent.current = true;
		fetcher.submit(fd, { method: 'post', action: pet?.action ?? `/people/${person.id}` });
	}
	useEffect(() => {
		if (!sent.current || fetcher.state !== 'idle') return;
		sent.current = false;
		setBusy(false);
		if (fetcher.data?.photoError) setError(fetcher.data.photoError);
		else close();
	}, [fetcher.state, fetcher.data]);

	async function save() {
		const el = img.current;
		if (!el || !nat.w) return;
		setBusy(true);
		setError('');
		try {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = OUT;
			const ctx = canvas.getContext('2d')!;
			const k = OUT / STAGE;
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(el, view.x * k, view.y * k, dw * k, dh * k);
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
			if (!blob) throw new Error('The picture couldn’t be prepared. Please try another.');
			const res = await fetch('/api/media?kind=image', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } });
			const body = (await res.json().catch(() => ({}))) as { id?: number; error?: string; message?: string };
			if (!res.ok || !body.id) throw new Error(body.error ?? body.message ?? 'The upload failed. Please try again.');
			post({ media_id: String(body.id) });
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Something went wrong.');
			setBusy(false);
		}
	}

	function remove() {
		setBusy(true);
		setError('');
		post({ remove: '1' });
	}

	const sexClass = pet ? 'petpp' : `sex-${person.sex}`;
	return (
		<>
			{canChange || person.photo ? (
				<button
					type="button"
					className={c('pp', sexClass, { dead, has: !!person.photo })}
					onClick={open}
					aria-label={canChange ? (person.photo ? `Change ${name}’s profile picture` : `Add a profile picture of ${name}`) : `View ${name}’s profile picture`}
					title={canChange ? (person.photo ? 'Change profile picture' : 'Add a profile picture') : undefined}
				>
					{person.photo ? <img src={person.photo} alt="" /> : <span className={c('ini', { peticon: !!pet })}>{ini}</span>}
					{canChange && (
						<span className={c('cam')} aria-hidden="true">
							<svg viewBox="0 0 20 20" width="15" height="15">
								<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h1.8l1.2-1.6h5l1.2 1.6h1.8A1.5 1.5 0 0 1 17 6.5v8A1.5 1.5 0 0 1 15.5 16h-11A1.5 1.5 0 0 1 3 14.5z" />
								<circle cx="10" cy="10.2" r="3" />
							</svg>
						</span>
					)}
				</button>
			) : (
				<div className={c('pp', sexClass, { dead })} aria-hidden="true">
					<span className={c('ini', { peticon: !!pet })}>{ini}</span>
				</div>
			)}

			<dialog ref={dialog} className={c('ppdlg')} onClose={onclose} aria-labelledby={`pp-title-${person.id}`}>
				<div className={c('box')}>
					<header>
						<h2 id={`pp-title-${person.id}`}>{src ? 'Position the picture' : canChange ? 'Profile picture' : name}</h2>
						<button type="button" className={c('x')} onClick={close} aria-label="Close">
							✕
						</button>
					</header>

					{src ? (
						<>
							{/* a custom pan-and-zoom surface: pointer, wheel and arrow keys all move the picture */}
							<div
								ref={stage}
								className={c('stage', { dragging })}
								style={{ width: `${STAGE}px`, height: `${STAGE}px` }}
								role="application"
								aria-label="Drag to move the picture, use the arrow keys, or + and - to zoom"
								tabIndex={0}
								onPointerDown={down}
								onPointerMove={move}
								onPointerUp={up}
								onPointerCancel={up}
								onKeyDown={keys}
							>
								<img
									ref={img}
									src={src}
									alt=""
									draggable="false"
									onLoad={loaded}
									onError={failed}
									style={{ width: `${dw}px`, height: `${dh}px`, transform: `translate(${view.x}px, ${view.y}px)` }}
								/>
								<span className={c('ring')} aria-hidden="true"></span>
							</div>
							<label className={c('zoom')}>
								<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
									<circle cx="8.5" cy="8.5" r="5" />
									<path d="M12.5 12.5 17 17M6.5 8.5h4" />
								</svg>
								<input type="range" min="1" max={MAX_ZOOM} step="0.01" value={view.zoom} onChange={(e) => zoomTo(+e.currentTarget.value)} aria-label="Zoom" />
								<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
									<circle cx="8.5" cy="8.5" r="5" />
									<path d="M12.5 12.5 17 17M6.5 8.5h4M8.5 6.5v4" />
								</svg>
							</label>
							<p className={c('hint')}>Drag to move · pinch, scroll or use the slider to zoom</p>
						</>
					) : (
						<>
							{canChange ? (
								<button
									type="button"
									className={c('big', sexClass, 'drop')}
									onClick={() => fileInput.current?.click()}
									onDragOver={(e) => e.preventDefault()}
									onDrop={(e) => {
										e.preventDefault();
										choose(e.dataTransfer?.files[0]);
									}}
									aria-label={person.photo ? 'Upload a new picture' : 'Upload a picture'}
								>
									{person.photo ? <img src={person.photo} alt={`Profile picture of ${name}`} /> : <span>{ini}</span>}
								</button>
							) : (
								<div className={c('big', sexClass)}>
									{person.photo ? <img src={person.photo} alt={`Profile picture of ${name}`} /> : <span>{ini}</span>}
								</div>
							)}
							{canChange && (
								<p className={c('hint')}>
									{person.photo
										? 'Shown on their page, in the family lists and on the tree.'
										: pet
											? `Choose a clear picture of ${pet.name}. You can drag it here too.`
											: 'Choose a clear picture of their face. You can drag it here too.'}
								</p>
							)}
						</>
					)}

					{error && (
						<div className={c('error')} role="alert">
							{error}
						</div>
					)}

					{canChange && (
						<>
							<input ref={fileInput} className={c('file')} type="file" accept="image/*" onChange={(e) => choose(e.currentTarget.files?.[0])} />
							<footer>
								{src ? (
									<>
										<button type="button" className={c('ghost')} onClick={clearPick} disabled={busy}>
											Choose another
										</button>
										<button type="button" className={c('primary')} onClick={save} disabled={busy || !nat.w}>
											{busy ? 'Saving…' : 'Save picture'}
										</button>
									</>
								) : (
									<>
										{person.photo && (
											<button type="button" className={c('ghost danger')} onClick={remove} disabled={busy}>
												{busy ? 'Removing…' : 'Remove'}
											</button>
										)}
										<button type="button" className={c('primary')} onClick={() => fileInput.current?.click()} disabled={busy}>
											{person.photo ? 'Upload a new picture' : 'Upload a picture'}
										</button>
									</>
								)}
							</footer>
						</>
					)}
				</div>
			</dialog>
		</>
	);
}
