/**
 * The family tree as a pannable, zoomable map: drag to move, wheel / pinch to zoom, arrow keys to walk the family.
 *
 * The view (tx, ty, scale) lives in a ref and is drawn at most once per animation frame while dragging or zooming;
 * the person cards are memoised, so panning only re-renders the cards that come into (or leave) view.
 * Styles are global (app.css: .map, .vp, .pcard, .petb, .glabel, .mapctl…).
 */
import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { cx } from './css.ts';
import { useClientSize, useIsoLayoutEffect, useStoredState } from './hooks.ts';
import type { Edge } from './kinship.ts';
import { lifespan, nameParts } from './people-format.ts';
import { isGone, kindText, petLabel, petYears, speciesIcon, type PetSummary } from './pets.ts';
import { BOX_H, BOX_W, type Box, type Group, type Layout, type Line } from './tree-layout.ts';

/** People and links to light up: a selected person's family, or the path between two relatives. */
export interface Emphasis {
	people: Set<number>;
	edges: Edge[];
	/** Fade everything else (used for "how are we related"). */
	dim?: boolean;
}
export type NavDir = 'up' | 'down' | 'left' | 'right';

/** What the page can ask the map to do (Svelte's exported functions). */
export interface FamilyMapHandle {
	showAll(): void;
	showFamily(gid: number): void;
	reveal(id: number, select?: boolean): boolean;
	centerOnFocus(): void;
}

interface Props {
	ref?: Ref<FamilyMapHandle>;
	layout: Layout;
	/** 'whole' starts zoomed out on every family branch; 'focus' starts on the centred person. */
	view?: 'focus' | 'whole';
	/** Person to jump to and select when the map first appears. */
	startAt?: number | null;
	selected?: number | null;
	onselect?: (id: number | null) => void;
	hovered?: number | null;
	onhover?: (id: number | null) => void;
	/** Whole-tree view: the family branch being looked at (its group id), or null for all of them. */
	family?: number | null;
	onfamily?: (gid: number | null) => void;
	emphasis?: Emphasis | null;
	/** The signed-in user's own person, marked "You". */
	me?: number | null;
	/** Memories per person, shown as a small badge. */
	counts?: Record<number, number>;
	/** Each owner's pets, drawn as small bubbles on the edge of the owner's card (with a switch to hide them). */
	pets?: Record<number, PetSummary[]>;
	/** Extra words for screen readers, e.g. "your grandfather". */
	describe?: (id: number) => string;
	/** Arrow keys on a person move to a relative. */
	navigate?: (id: number, dir: NavDir) => number | null;
	/** Double-click (or Enter on the selected person). */
	oncenter?: (id: number) => void;
	placeholder?: boolean;
}

interface Cam {
	tx: number;
	ty: number;
	scale: number;
	interacting: boolean;
}

const MIN = 0.04;
const MAX = 2.5;
// Keep things clear of the floating controls (search top-left, bar bottom-left).
const PAD = { top: 110, bottom: 70, x: 60 };
const dyPad = (PAD.top - PAD.bottom) / 2;
const NO_COUNTS: Record<number, number> = {};
const NO_PETS: Record<number, PetSummary[]> = {};
/** Bubbles shown per card before "+N". */
const PET_BUBBLES = 3;

const nameSize = (n: string) => (n.length > 44 ? 'xl' : n.length > 34 ? 'l' : '');
const d = (l: Line) => 'M' + l.pts.map((p) => p.join(' ')).join('L');

export default function FamilyMap(props: Props) {
	const {
		ref,
		layout,
		view = 'focus',
		selected = null,
		emphasis = null,
		me = null,
		counts = NO_COUNTS,
		pets = NO_PETS,
		describe,
		family = null,
		placeholder = false
	} = props;

	const el = useRef<HTMLDivElement>(null);
	const { width: cw, height: ch } = useClientSize(el, { width: 900, height: 600 });

	// ----- the latest of everything, for handlers that outlive a render -----
	const P = useRef(props);
	const size = useRef({ cw, ch });
	const sel = useRef<number | null>(selected);
	const fam = useRef<number | null>(family);
	useIsoLayoutEffect(() => {
		P.current = props;
		size.current = { cw, ch };
		sel.current = props.selected ?? null;
		fam.current = props.family ?? null;
	});
	const setSelected = (id: number | null) => {
		sel.current = id;
		P.current.onselect?.(id);
	};
	const setFamily = (gid: number | null) => {
		fam.current = gid;
		P.current.onfamily?.(gid);
	};
	const setHovered = (id: number | null) => P.current.onhover?.(id);

	// ----- the view -----
	const cam = useRef<Cam>({ tx: 0, ty: 0, scale: 1, interacting: false });
	const [drawn, setDrawn] = useState<Cam>(() => ({ ...cam.current })); // a copy: cam is changed in place
	const frame = useRef(0);
	/** Show the view as it is now. */
	const draw = () => {
		const v = cam.current;
		setDrawn((o) => (o.tx === v.tx && o.ty === v.ty && o.scale === v.scale && o.interacting === v.interacting ? o : { ...v }));
	};
	/** Drag, pinch and wheel: once per frame, painted in that same frame. */
	const drawSoon = () => {
		if (frame.current) return;
		frame.current = requestAnimationFrame(() => {
			frame.current = 0;
			flushSync(draw);
		});
	};
	useEffect(() => () => cancelAnimationFrame(frame.current), []);
	// Once the user has moved the view themselves, a window resize (e.g. mobile keyboard) must not reset it.
	const touched = useRef(false);

	/** Put the world point (wx, wy) in the middle of the visible area at the given scale. */
	function move(s: number, wx: number, wy: number, animate = true, dy = dyPad) {
		const v = cam.current;
		const { cw, ch } = size.current;
		v.interacting = !animate;
		v.scale = Math.min(MAX, Math.max(MIN, s));
		v.tx = cw / 2 - wx * v.scale;
		v.ty = ch / 2 + dy - wy * v.scale;
	}
	function fitRect(x: number, y: number, w: number, h: number, animate = true, most = 1.15) {
		const { cw, ch } = size.current;
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		move(Math.min(most, availW / w, availH / h), x + w / 2, y + h / 2, animate);
	}
	function fitAll(animate = true) {
		const l = P.current.layout;
		fitRect(l.minX, l.minY, l.width, l.height, animate);
	}
	function showAll() {
		touched.current = true;
		setFamily(null);
		fitAll();
	}

	const boxes = () => P.current.layout.boxes;
	const focusBox = () => boxes().find((b) => b.role === 'focus') ?? boxes()[0];
	/** A person's real box (not a ghost stand-in). */
	const findBox = (id: number) => boxes().find((b) => b.person.id === id && b.role !== 'ghost') ?? boxes().find((b) => b.person.id === id);
	const groupOf = (gid: number | null) => (gid == null ? undefined : P.current.layout.groups.find((g) => g.id === gid));

	/** Sensible first view for what is on the map now. */
	function initialView(animate = true) {
		const { placeholder, startAt, view = 'focus', layout } = P.current;
		if (placeholder) return fitAll(animate);
		const target = startAt != null ? findBox(startAt) : undefined;
		if (target) {
			if (view === 'whole' && target.gid != null) setFamily(target.gid);
			return move(1, target.x + BOX_W / 2, target.y + BOX_H / 2, animate);
		}
		if (view === 'whole') {
			const g = groupOf(fam.current);
			return g ? frameFamily(g, animate) : fitAll(animate);
		}
		const { cw, ch } = size.current;
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		if (Math.min(availW / layout.width, availH / layout.height) >= 0.55) return fitAll(animate);
		const f = focusBox();
		move(0.9, f.x + BOX_W / 2, f.y + BOX_H / 2, animate);
	}

	/**
	 * Frame a family branch. If the whole branch would be too small to read, start at its top (the head of the line)
	 * at a size where first names can be read, and let the user pan down from there.
	 */
	function frameFamily(g: Group, animate = true) {
		const { cw, ch } = size.current;
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		const fit = Math.min(1.15, availW / g.width, availH / g.height);
		if (fit >= 0.3) return fitRect(g.x, g.y, g.width, g.height, animate);
		const head = boxes().find((b) => b.person.id === g.id && b.role !== 'ghost');
		const s = 0.42;
		const cx = head ? head.x + BOX_W / 2 : g.x + g.width / 2;
		// top of the branch just under the floating search box
		move(s, cx, g.y + (ch / 2 - PAD.top - 20) / s, animate, 0);
	}

	/** Choose a family branch: fly to it and fade the others. */
	function showFamily(gid: number) {
		const g = groupOf(gid);
		if (!g) return;
		touched.current = true;
		setFamily(gid);
		frameFamily(g);
	}

	function zoomAt(factor: number, px = size.current.cw / 2, py = size.current.ch / 2, animate = true) {
		const v = cam.current;
		touched.current = true;
		const next = Math.min(MAX, Math.max(MIN, v.scale * factor));
		const k = next / v.scale;
		v.interacting = !animate;
		v.tx = px - (px - v.tx) * k;
		v.ty = py - (py - v.ty) * k;
		v.scale = next;
	}

	/** Pan (and zoom in, if far out) to a person and select them. Returns false if they are not on the map. */
	function reveal(id: number, select = true): boolean {
		const b = findBox(id);
		if (!b) return false;
		touched.current = true;
		if (select) setSelected(id);
		if (P.current.view === 'whole' && b.gid != null && fam.current != null) setFamily(b.gid);
		const { cw, ch } = size.current;
		const { tx, ty, scale } = cam.current;
		const sx = tx + (b.x + BOX_W / 2) * scale;
		const sy = ty + (b.y + BOX_H / 2) * scale;
		const onScreen = sx > PAD.x && sx < cw - PAD.x && sy > PAD.top && sy < ch - PAD.bottom;
		if (scale >= 0.75 && onScreen) return true;
		move(Math.max(scale, 0.95), b.x + BOX_W / 2, b.y + BOX_H / 2);
		return true;
	}

	/** Recentre on the selected person, or the focus person. */
	function centerOnFocus() {
		if (sel.current != null && reveal(sel.current)) return;
		touched.current = true;
		const me = P.current.me;
		const f = me != null ? findBox(me) : focusBox();
		if (f) move(Math.max(cam.current.scale, 0.9), f.x + BOX_W / 2, f.y + BOX_H / 2);
	}

	useImperativeHandle(ref, () => ({
		showAll: () => (showAll(), draw()),
		showFamily: (gid) => (showFamily(gid), draw()),
		reveal: (id, select) => {
			const ok = reveal(id, select);
			draw();
			return ok;
		},
		centerOnFocus: () => (centerOnFocus(), draw())
	}));

	// Selecting someone opens the info card; nudge the view so the card never hides them.
	function nudge(id: number) {
		const b = findBox(id);
		if (!b) return;
		const v = cam.current;
		const { cw, ch } = size.current;
		const sx = v.tx + (b.x + BOX_W / 2) * v.scale;
		const sy = v.ty + (b.y + BOX_H / 2) * v.scale;
		const halfW = (BOX_W / 2) * v.scale;
		if (cw <= 640) {
			if (sy > ch * 0.3) (v.interacting = false), (touched.current = true), (v.ty -= sy - ch * 0.3);
		} else if (sx + halfW > cw - 420) {
			(v.interacting = false), (touched.current = true), (v.tx -= sx + halfW - (cw - 420));
		}
	}

	// New tree or new window size: re-frame. (Selection and panning never trigger this.)
	// The size is measured here rather than taken from state, so the very first frame already fits the real window
	// (as it did before), and a re-render alone never re-frames.
	const last = useRef<{ key: string; layout: Layout | null; w: number; h: number }>({ key: '', layout: null, w: 0, h: 0 });
	useIsoLayoutEffect(() => {
		const node = el.current;
		const w = node?.clientWidth ?? cw;
		const h = node?.clientHeight ?? ch;
		if (!w || !h) return;
		const key = `${layout.boxes.length}:${layout.boxes[0]?.key}:${layout.width}x${layout.height}`;
		const prev = last.current;
		if (key === prev.key && layout === prev.layout && w === prev.w && h === prev.h) return;
		last.current = { key, layout, w, h };
		size.current = { cw: w, ch: h };
		if (key !== prev.key) {
			touched.current = false;
			initialView(false);
			const startAt = P.current.startAt;
			if (startAt != null && findBox(startAt) && sel.current !== startAt) {
				setSelected(startAt);
				// what the selection effect below would do, in this same frame
				if (!P.current.placeholder) nudge(startAt);
			}
		} else if (!touched.current) initialView(false);
		draw();
	}, [layout, cw, ch]);

	useIsoLayoutEffect(() => {
		if (selected == null || placeholder) return;
		nudge(selected);
		draw();
	}, [selected, layout, placeholder]);

	// ----- hint, shown until the map has been used once -----
	const [showHint, setShowHint] = useState(false);
	const hintShown = useRef(false);
	useEffect(() => {
		if (placeholder) return;
		hintShown.current = localStorage.getItem('ft-map-hint') !== 'seen';
		setShowHint(hintShown.current);
	}, [placeholder]);
	function used() {
		if (!hintShown.current) return;
		hintShown.current = false;
		setShowHint(false);
		localStorage.setItem('ft-map-hint', 'seen');
	}

	// ----- pointers: drag to pan, two fingers to pinch-zoom -----
	const pointers = useRef(new Map<number, { x: number; y: number }>()).current;
	const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
	const pinch = useRef<{ dist: number; scale: number } | null>(null);
	const moved = useRef(false);

	const dist = () => {
		const [a, b] = [...pointers.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	};

	function onpointerdown(e: PointerEvent<HTMLDivElement>) {
		if (e.button !== 0 || (e.target as Element).closest('.mapctl, .glabel')) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) {
			panStart.current = { x: e.clientX, y: e.clientY, tx: cam.current.tx, ty: cam.current.ty };
			moved.current = false;
		} else if (pointers.size === 2) {
			pinch.current = { dist: dist(), scale: cam.current.scale };
			moved.current = true;
		}
	}
	function onpointermove(e: PointerEvent<HTMLDivElement>) {
		const p = pointers.get(e.pointerId);
		if (!p) return;
		const v = cam.current;
		const prev = { ...p };
		p.x = e.clientX;
		p.y = e.clientY;
		if (pointers.size === 2 && pinch.current) {
			v.interacting = true;
			used();
			const [a, b] = [...pointers.values()];
			const r = el.current!.getBoundingClientRect();
			const target = Math.min(MAX, Math.max(MIN, pinch.current.scale * (dist() / pinch.current.dist)));
			zoomAt(target / v.scale, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, false);
			v.tx += (e.clientX - prev.x) / 2;
			v.ty += (e.clientY - prev.y) / 2;
			drawSoon();
			return;
		}
		const start = panStart.current;
		if (start) {
			const dx = e.clientX - start.x;
			const dy = e.clientY - start.y;
			if (!moved.current && Math.hypot(dx, dy) > 4) {
				moved.current = true;
				v.interacting = true;
				used();
				el.current?.setPointerCapture(e.pointerId);
			}
			if (moved.current) {
				touched.current = true;
				v.tx = start.tx + dx;
				v.ty = start.ty + dy;
				drawSoon();
			}
		}
	}
	function onpointerup(e: PointerEvent<HTMLDivElement>) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch.current = null;
		if (pointers.size === 0) {
			panStart.current = null;
			cam.current.interacting = false;
			// the last frame of a drag may still be waiting; this draw replaces it
			cancelAnimationFrame(frame.current);
			frame.current = 0;
			draw();
		} else if (pointers.size === 1) {
			const [rest] = [...pointers.values()];
			panStart.current = { x: rest.x, y: rest.y, tx: cam.current.tx, ty: cam.current.ty };
		}
	}

	// Wheel must be a non-passive native listener so the page doesn't scroll while zooming.
	const fns = useRef({ zoomAt, used, drawSoon, draw });
	fns.current = { zoomAt, used, drawSoon, draw };
	useEffect(() => {
		const node = el.current;
		if (!node) return;
		let wheelTimer: ReturnType<typeof setTimeout> | undefined;
		const onwheel = (e: WheelEvent) => {
			e.preventDefault();
			const { zoomAt, used, drawSoon, draw } = fns.current;
			used();
			const r = node.getBoundingClientRect();
			const v = cam.current;
			if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6 && e.deltaMode === 0) {
				// two-finger trackpad swipe sideways: pan
				touched.current = true;
				v.interacting = true;
				v.tx -= e.deltaX;
				v.ty -= e.deltaY;
			} else {
				// trackpads send many small deltas, mice a few big ones
				const f = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0025 * (e.ctrlKey ? 3 : 1.4));
				zoomAt(f, e.clientX - r.left, e.clientY - r.top, false);
			}
			drawSoon();
			clearTimeout(wheelTimer);
			wheelTimer = setTimeout(() => {
				cam.current.interacting = false;
				draw();
			}, 150);
		};
		node.addEventListener('wheel', onwheel, { passive: false });
		return () => {
			clearTimeout(wheelTimer);
			node.removeEventListener('wheel', onwheel);
		};
	}, []);

	function pick(e: MouseEvent, b: Box) {
		e.stopPropagation();
		if (P.current.placeholder || moved.current) return;
		used();
		// A faded stand-in: take them to the person's real place in their own family.
		if (b.role === 'ghost') {
			reveal(b.person.id);
			draw();
			return;
		}
		setSelected(b.person.id);
		if (P.current.view === 'whole' && b.gid != null && fam.current != null && b.gid !== fam.current) setFamily(b.gid);
	}
	function onbackground(e: MouseEvent) {
		if (moved.current) {
			moved.current = false;
			return;
		}
		if (!(e.target as Element).closest('.pcard, .glabel, .mapctl, .petb')) setSelected(null);
	}

	function onkeydown(e: KeyboardEvent<HTMLDivElement>) {
		const card = (e.target as Element).closest<HTMLElement>('.pcard');
		const step = 80;
		const v = cam.current;
		const navigate = P.current.navigate;
		if (card && navigate && e.key.startsWith('Arrow')) {
			const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as 'ArrowUp'];
			const next = navigate(Number(card.dataset.id), dir);
			e.preventDefault();
			if (next != null && reveal(next, false)) {
				flushSync(draw);
				el.current?.querySelector<HTMLElement>(`.pcard[data-id="${next}"]:not(.ghost)`)?.focus({ preventScroll: true });
			}
			return;
		}
		if (card && (e.key === 'Enter' || e.key === ' ')) return; // the button handles it
		touched.current = true;
		if (e.key === '+' || e.key === '=') zoomAt(1.25);
		else if (e.key === '-') zoomAt(1 / 1.25);
		else if (e.key === '0') view === 'whole' ? showAll() : fitAll();
		else if (e.key === 'ArrowLeft') (v.interacting = false), (v.tx += step);
		else if (e.key === 'ArrowRight') (v.interacting = false), (v.tx -= step);
		else if (e.key === 'ArrowUp') (v.interacting = false), (v.ty += step);
		else if (e.key === 'ArrowDown') (v.interacting = false), (v.ty -= step);
		else if (e.key === 'Escape') setSelected(null);
		else return;
		e.preventDefault();
		draw();
	}

	// Card handlers that never change, so the memoised cards don't re-render for them.
	const cardFns = useRef({ pick, oncenter: (_id: number) => {}, setHovered, hovered: () => P.current.hovered ?? null });
	cardFns.current.pick = pick;
	cardFns.current.oncenter = (id) => !P.current.placeholder && P.current.oncenter?.(id);
	const handlers = useMemo<CardHandlers>(
		() => ({
			pick: (e, b) => cardFns.current.pick(e, b),
			center: (id) => cardFns.current.oncenter(id),
			enter: (e, id) => e.pointerType === 'mouse' && cardFns.current.setHovered(id),
			leave: (id) => cardFns.current.hovered() === id && cardFns.current.setHovered(null),
			focus: (id) => cardFns.current.setHovered(id),
			blur: (id) => cardFns.current.hovered() === id && cardFns.current.setHovered(null)
		}),
		[]
	);

	// ----- what to draw -----
	const { tx, ty, scale, interacting } = drawn;
	const lod = scale < 0.2 ? 'z3' : scale < 0.52 ? 'z2' : scale < 0.75 ? 'z1' : 'z0';
	// Only cards near the screen are in the page (the rest are culled), which keeps big trees smooth.
	const lastVisible = useRef<Box[]>([]);
	const visible = useMemo(() => {
		const m = interacting ? 0.4 : 1.2; // a wider margin while animating, so nothing pops in mid-flight
		const x0 = (-tx - cw * m) / scale;
		const x1 = (cw * (1 + m) - tx) / scale;
		const y0 = (-ty - ch * m) / scale;
		const y1 = (ch * (1 + m) - ty) / scale;
		const next = layout.boxes.filter((b) => b.x + BOX_W > x0 && b.x < x1 && b.y + BOX_H > y0 && b.y < y1);
		const prev = lastVisible.current;
		// the same cards as last frame: keep the same array, so the card list isn't rebuilt
		if (next.length === prev.length && next.every((b, i) => b === prev[i])) return prev;
		return next;
	}, [layout, tx, ty, scale, interacting, cw, ch]);
	useIsoLayoutEffect(() => {
		lastVisible.current = visible;
	});

	const lit = (l: Line) =>
		!!emphasis &&
		emphasis.edges.some(([a, b, k]) => (k === 'partner' ? l.kind === 'couple' : l.kind === 'descent') && l.ids.includes(a) && l.ids.includes(b));
	const paths = useMemo(
		() => ({
			plain: layout.lines.filter((l) => !l.link).map(d).join(''),
			adopted: layout.lines.filter((l) => l.link === 'adopted').map(d).join(''),
			step: layout.lines.filter((l) => l.link && l.link !== 'adopted').map(d).join('')
		}),
		[layout]
	);
	const litLines = useMemo(() => (emphasis ? layout.lines.filter(lit) : []), [layout, emphasis]); // eslint-disable-line react-hooks/exhaustive-deps

	const familyGroup = view === 'whole' ? (family == null ? undefined : layout.groups.find((g) => g.id === family)) : undefined;
	const familyId = familyGroup?.id;

	const cards = useMemo(
		() =>
			visible.map((b) => {
				const id = b.person.id;
				return (
					<Card
						key={b.key}
						b={b}
						sel={selected === id}
						hl={!!emphasis?.people.has(id)}
						isMe={me === id}
						other={familyId != null && b.gid !== familyId}
						count={counts[id] ?? 0}
						desc={describe ? describe(id) : ''}
						placeholder={placeholder}
						h={handlers}
					/>
				);
			}),
		[visible, selected, emphasis, me, familyId, counts, describe, placeholder, handlers]
	);

	// pets beside their owners: off for good if the viewer switched them off
	const [petsShown, setPetsShown] = useStoredState<'on' | 'off'>('ft-map-pets', 'on');
	const hasPets = useMemo(() => Object.keys(pets).length > 0, [pets]);
	const bubbles = useMemo(
		() =>
			petsShown === 'off' || placeholder
				? null
				: visible
						.filter((b) => b.role !== 'ghost' && pets[b.person.id]?.length)
						.map((b) => {
							const list = pets[b.person.id];
							const extra = list.length - PET_BUBBLES;
							const owner = nameParts(b.person).given.split(' ')[0] || 'their';
							return (
								<div key={`pets-${b.key}`} className="petbubs" style={{ transform: `translate(${b.x + 10}px, ${b.y + BOX_H - 11}px)` }}>
									{list.slice(0, extra > 0 ? PET_BUBBLES - 1 : PET_BUBBLES).map((pet) => (
										<Link
											key={pet.id}
											className={cx('petb', { gone: isGone(pet) })}
											to={`/pets/${pet.id}`}
											title={`${petLabel(pet)} · ${kindText(pet)}${petYears(pet) ? ` · ${petYears(pet)}` : ''}`}
											aria-label={`${pet.name}, ${owner}’s ${kindText(pet).toLowerCase()}${isGone(pet) ? ', crossed the Rainbow Bridge' : ''}`}
											draggable={false}
											onClick={(e) => moved.current && e.preventDefault()}
										>
											{pet.photo ? <img src={pet.photo} alt="" loading="lazy" draggable={false} /> : <span aria-hidden="true">{speciesIcon(pet.species)}</span>}
										</Link>
									))}
									{extra > 0 && (
										<Link
											className="petb more"
											to={`/people/${b.person.id}#pets-h`}
											title={`${list.length} pets`}
											aria-label={`All ${list.length} of ${owner}’s pets`}
											draggable={false}
											onClick={(e) => moved.current && e.preventDefault()}
										>
											{`+${extra + 1}`}
										</Link>
									)}
								</div>
							);
						}),
		[visible, pets, petsShown, placeholder]
	);

	// Branch labels: readable when zoomed out, gone when the names themselves are readable.
	const labels: (Group & { sx: number; sy: number; sw: number })[] = [];
	if (view === 'whole' && !placeholder && scale < 0.52 && layout.groups.length >= 2) {
		for (const g of layout.groups) {
			const sw = g.width * scale;
			const big = g.count >= 12;
			if (g.count < 3 || (!big && sw < Math.min(170, g.label.length * 7.5 + 50))) continue;
			const sx = tx + (g.x + g.width / 2) * scale;
			const sy = ty + g.y * scale;
			if (sx < -200 || sx > cw + 200 || sy < -60 || sy > ch + 60) continue;
			labels.push({ ...g, sx, sy, sw });
		}
	}

	const meBox = me != null ? layout.boxes.find((b) => b.person.id === me && b.role !== 'ghost') ?? layout.boxes.find((b) => b.person.id === me) : undefined;
	const mePin = meBox && scale < 0.52 ? { x: tx + (meBox.x + BOX_W / 2) * scale, y: ty + meBox.y * scale } : null;

	return (
		// eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions
		<div
			className={cx('map', lod, { ghostmap: placeholder, 'has-family': !!familyGroup, dimming: !!emphasis?.dim })}
			ref={el}
			role="application"
			tabIndex={0}
			aria-label="Family tree. Drag to move, scroll or pinch to zoom. On a person, arrow keys move to their parents, children, partners and siblings."
			onPointerDown={onpointerdown}
			onPointerMove={onpointermove}
			onPointerUp={onpointerup}
			onPointerCancel={onpointerup}
			onClick={onbackground}
			onKeyDown={onkeydown}
		>
			<div className={cx('vp', { interacting })} style={{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }}>
				{familyGroup && (
					<div
						className="famhalo"
						style={{
							transform: `translate(${familyGroup.x - 40}px, ${familyGroup.y - 40}px)`,
							width: `${familyGroup.width + 80}px`,
							height: `${familyGroup.height + 80}px`
						}}
					></div>
				)}
				<svg
					className="lines"
					style={{ left: `${layout.minX - 40}px`, top: `${layout.minY - 40}px` }}
					width={layout.width + 80}
					height={layout.height + 80}
					viewBox={`${layout.minX - 40} ${layout.minY - 40} ${layout.width + 80} ${layout.height + 80}`}
					aria-hidden="true"
				>
					<path className="tline" d={paths.plain} />
					{/* adopted children hang from a dashed line; step, foster and guardian links from a dotted one */}
					<path className="tline adopted" d={paths.adopted} />
					<path className="tline step" d={paths.step} />
					{litLines.length > 0 && (
						<>
							<path className="tline lit" d={litLines.filter((l) => !l.link).map(d).join('')} />
							<path className="tline lit adopted" d={litLines.filter((l) => l.link === 'adopted').map(d).join('')} />
							<path className="tline lit step" d={litLines.filter((l) => l.link && l.link !== 'adopted').map(d).join('')} />
						</>
					)}
				</svg>
				{cards}
				{bubbles}
			</div>

			{labels.map((g) => (
				<button
					key={g.id}
					type="button"
					className={cx('glabel', { on: family === g.id })}
					style={{ left: `${g.sx}px`, top: `${g.sy}px` }}
					onClick={(e) => {
						e.stopPropagation();
						showFamily(g.id);
						draw();
					}}
				>
					{g.label}
					<small>{g.count}</small>
				</button>
			))}

			{mePin && (
				<div className="mepin" style={{ left: `${mePin.x}px`, top: `${mePin.y}px` }} aria-hidden="true">
					You
				</div>
			)}

			{showHint && (
				<div className="maphint" role="note">
					Drag to move · scroll or pinch to zoom · click a person · arrow keys walk the family
					<button type="button" className="link" aria-label="Dismiss" onClick={used}>
						✕
					</button>
				</div>
			)}

			{!placeholder && (
				<div className="mapctl" role="group" aria-label="Map controls">
					<button type="button" onClick={() => (zoomAt(1.25), draw())} aria-label="Zoom in" title="Zoom in (+)">
						<svg viewBox="0 0 16 16" width="16" height="16">
							<path d="M8 3v10M3 8h10" />
						</svg>
					</button>
					<button type="button" onClick={() => (zoomAt(1 / 1.25), draw())} aria-label="Zoom out" title="Zoom out (−)">
						<svg viewBox="0 0 16 16" width="16" height="16">
							<path d="M3 8h10" />
						</svg>
					</button>
					<button type="button" onClick={() => (view === 'whole' ? showAll() : fitAll(), draw())} aria-label="Show everyone" title="Show everyone (0)">
						<svg viewBox="0 0 16 16" width="16" height="16">
							<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
						</svg>
					</button>
					{hasPets && (
						<button
							type="button"
							className={cx('petsw', { on: petsShown === 'on' })}
							onClick={() => setPetsShown(petsShown === 'on' ? 'off' : 'on')}
							aria-pressed={petsShown === 'on'}
							aria-label="Show pets"
							title={petsShown === 'on' ? 'Hide pets' : 'Show pets'}
						>
							<svg viewBox="0 0 24 24" width="17" height="17">
								<ellipse cx="5.5" cy="10" rx="1.9" ry="2.4" />
								<ellipse cx="9.4" cy="5.6" rx="1.9" ry="2.5" />
								<ellipse cx="14.6" cy="5.6" rx="1.9" ry="2.5" />
								<ellipse cx="18.5" cy="10" rx="1.9" ry="2.4" />
								<path d="M12 11.5c-2.6 0-5.5 3.6-5.5 6.2 0 1.6 1.2 2.5 2.7 2.5 1.2 0 1.8-.6 2.8-.6s1.6.6 2.8.6c1.5 0 2.7-.9 2.7-2.5 0-2.6-2.9-6.2-5.5-6.2z" />
							</svg>
						</button>
					)}
					{me != null && meBox ? (
						<button type="button" onClick={() => (reveal(me), draw())} aria-label="Find me" title="Find me">
							<svg viewBox="0 0 16 16" width="16" height="16">
								<circle cx="8" cy="5.5" r="2.5" />
								<path d="M3 14c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3" />
							</svg>
						</button>
					) : (
						<button type="button" onClick={() => (centerOnFocus(), draw())} aria-label="Centre on the selected person" title="Centre on the selected person">
							<svg viewBox="0 0 16 16" width="16" height="16">
								<circle cx="8" cy="8" r="2.5" />
								<path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
							</svg>
						</button>
					)}
				</div>
			)}
		</div>
	);
}

interface CardHandlers {
	pick: (e: MouseEvent, b: Box) => void;
	center: (id: number) => void;
	enter: (e: PointerEvent, id: number) => void;
	leave: (id: number) => void;
	focus: (id: number) => void;
	blur: (id: number) => void;
}

/** One person on the map. Re-renders only when something about this person changes. */
const Card = memo(function Card({
	b,
	sel,
	hl,
	isMe,
	other,
	count,
	desc,
	placeholder,
	h
}: {
	b: Box;
	sel: boolean;
	hl: boolean;
	isMe: boolean;
	other: boolean;
	count: number;
	desc: string;
	placeholder: boolean;
	h: CardHandlers;
}) {
	const n = nameParts(b.person);
	const life = lifespan(b.person);
	const id = b.person.id;
	// A native listener: the browser also blurs a focused card when it is culled, and React doesn't pass that on
	// (the card is unmounting). Without it, a card that had focus would stay "hovered" after it left the screen.
	const btn = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const node = btn.current;
		if (!node) return;
		const onblur = () => h.blur(id);
		node.addEventListener('blur', onblur);
		return () => node.removeEventListener('blur', onblur);
	}, [h, id]);
	const full = [n.given, n.surname, n.suffix].filter(Boolean).join(' ') || 'Unknown';
	return (
		<button
			ref={btn}
			type="button"
			className={cx('pcard', b.role, `sex-${b.person.sex}`, {
				sel,
				dead: !!b.person.deceased || b.person.death_year != null,
				me: isMe,
				ph: !!b.person.photo,
				hl,
				other
			})}
			data-id={id}
			style={{ transform: `translate(${b.x}px, ${b.y}px)` }}
			tabIndex={placeholder ? -1 : 0}
			title={b.role === 'ghost' ? `${full} — also shown in their own family. Click to go there.` : full}
			aria-label={`${full}${life ? `, ${life}` : ''}${desc}${count ? `, ${count} ${count === 1 ? 'memory' : 'memories'}` : ''}${b.role === 'ghost' ? ', shown here beside their partner; activate to go to their own family' : ''}`}
			aria-pressed={sel}
			onClick={(e) => h.pick(e, b)}
			onDoubleClick={() => h.center(id)}
			onPointerEnter={(e) => h.enter(e, id)}
			onPointerLeave={() => h.leave(id)}
			onFocus={() => h.focus(id)}
		>
			{b.person.photo && <img className="phimg" src={b.person.photo} alt="" loading="lazy" draggable="false" />}
			{/* the spaces between the parts are real text (as before): long names wrap and balance on them */}
			<span className={cx('nm', nameSize(full))}>
				{n.given && <span className="gv">{n.given}</span>}{' '}
				{(n.surname || n.suffix) && <span className="sn">{[n.surname, n.suffix].filter(Boolean).join(' ')}</span>}{' '}
				{!n.given && !n.surname && <span className="gv">Unknown</span>}
			</span>
			<span className="short" aria-hidden="true">
				{n.given.split(' ')[0] || n.surname || '?'}
			</span>
			{life && <span className="yr">{life}</span>}
			{isMe && <span className="you">You</span>}
			{count > 0 && b.role !== 'ghost' && (
				<span className="mem" aria-hidden="true">
					<svg viewBox="0 0 16 16" width="11" height="11">
						<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
					</svg>
					{count}
				</span>
			)}
			{b.role === 'ghost' && (
				<span className="away" aria-hidden="true">
					<svg viewBox="0 0 16 16" width="12" height="12">
						<path d="M6 3h7v7M13 3 4 12" />
					</svg>
				</span>
			)}
		</button>
	);
});
