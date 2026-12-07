<script lang="ts" module>
	import type { Edge } from './kinship.ts';
	/** People and links to light up: a selected person's family, or the path between two relatives. */
	export interface Emphasis {
		people: Set<number>;
		edges: Edge[];
		/** Fade everything else (used for "how are we related"). */
		dim?: boolean;
	}
	export type NavDir = 'up' | 'down' | 'left' | 'right';
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { BOX_H, BOX_W, type Box, type Group, type Layout, type Line } from './tree-layout.ts';
	import { lifespan, nameParts } from './people-format.ts';

	let {
		layout,
		view = 'focus',
		startAt = null,
		selected = $bindable(null),
		hovered = $bindable(null),
		family = $bindable(null),
		emphasis = null,
		me = null,
		counts = {},
		describe,
		navigate,
		oncenter,
		placeholder = false
	}: {
		layout: Layout;
		/** 'whole' starts zoomed out on every family branch; 'focus' starts on the centred person. */
		view?: 'focus' | 'whole';
		/** Person to jump to and select when the map first appears. */
		startAt?: number | null;
		selected?: number | null;
		hovered?: number | null;
		/** Whole-tree view: the family branch being looked at (its group id), or null for all of them. */
		family?: number | null;
		emphasis?: Emphasis | null;
		/** The signed-in user's own person, marked "You". */
		me?: number | null;
		/** Memories per person, shown as a small badge. */
		counts?: Record<number, number>;
		/** Extra words for screen readers, e.g. "your grandfather". */
		describe?: (id: number) => string;
		/** Arrow keys on a person move to a relative. */
		navigate?: (id: number, dir: NavDir) => number | null;
		/** Double-click (or Enter on the selected person). */
		oncenter?: (id: number) => void;
		placeholder?: boolean;
	} = $props();

	let cw = $state(900);
	let ch = $state(600);
	let scale = $state(1);
	let tx = $state(0);
	let ty = $state(0);
	let interacting = $state(false);
	// Once the user has moved the view themselves, a window resize (e.g. mobile keyboard) must not reset it.
	let touched = false;
	let el: HTMLDivElement | undefined = $state();

	const MIN = 0.04;
	const MAX = 2.5;
	// Keep things clear of the floating controls (search top-left, bar bottom-left).
	const PAD = { top: 110, bottom: 70, x: 60 };
	const dyPad = (PAD.top - PAD.bottom) / 2;

	/** Put the world point (wx, wy) in the middle of the visible area at the given scale. */
	function move(s: number, wx: number, wy: number, animate = true, dy = dyPad) {
		interacting = !animate;
		scale = Math.min(MAX, Math.max(MIN, s));
		tx = cw / 2 - wx * scale;
		ty = ch / 2 + dy - wy * scale;
	}
	function fitRect(x: number, y: number, w: number, h: number, animate = true, most = 1.15) {
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		move(Math.min(most, availW / w, availH / h), x + w / 2, y + h / 2, animate);
	}
	function fitAll(animate = true) {
		fitRect(layout.minX, layout.minY, layout.width, layout.height, animate);
	}
	export function showAll() {
		touched = true;
		family = null;
		fitAll();
	}

	const focusBox = () => layout.boxes.find((b) => b.role === 'focus') ?? layout.boxes[0];
	/** A person's real box (not a ghost stand-in). */
	const findBox = (id: number) =>
		layout.boxes.find((b) => b.person.id === id && b.role !== 'ghost') ?? layout.boxes.find((b) => b.person.id === id);
	const groupOf = (gid: number | null) => (gid == null ? undefined : layout.groups.find((g) => g.id === gid));

	/** Sensible first view for what is on the map now. */
	function initialView(animate = true) {
		if (placeholder) return fitAll(animate);
		const target = startAt != null ? findBox(startAt) : undefined;
		if (target) {
			if (view === 'whole' && target.gid != null) family = target.gid;
			return move(1, target.x + BOX_W / 2, target.y + BOX_H / 2, animate);
		}
		if (view === 'whole') {
			const g = groupOf(family);
			return g ? frameFamily(g, animate) : fitAll(animate);
		}
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		if (Math.min(availW / layout.width, availH / layout.height) >= 0.55) return fitAll(animate);
		const f = focusBox();
		move(0.9, f.x + BOX_W / 2, f.y + BOX_H / 2, animate);
	}

	// New tree or new window size: re-frame. (Selection and panning never trigger this.)
	let lastKey = '';
	$effect(() => {
		const key = `${layout.boxes.length}:${layout.boxes[0]?.key}:${layout.width}x${layout.height}`;
		const w = cw;
		const h = ch;
		if (!w || !h) return;
		untrack(() => {
			if (key !== lastKey) {
				lastKey = key;
				touched = false;
				initialView(false);
				if (startAt != null && findBox(startAt)) selected = startAt;
			} else if (!touched) initialView(false);
		});
	});

	/**
	 * Frame a family branch. If the whole branch would be too small to read, start at its top (the head of the line)
	 * at a size where first names can be read, and let the user pan down from there.
	 */
	function frameFamily(g: Group, animate = true) {
		const availW = Math.max(200, cw - PAD.x * 2);
		const availH = Math.max(160, ch - PAD.top - PAD.bottom);
		const fit = Math.min(1.15, availW / g.width, availH / g.height);
		if (fit >= 0.3) return fitRect(g.x, g.y, g.width, g.height, animate);
		const head = layout.boxes.find((b) => b.person.id === g.id && b.role !== 'ghost');
		const s = 0.42;
		const cx = head ? head.x + BOX_W / 2 : g.x + g.width / 2;
		// top of the branch just under the floating search box
		move(s, cx, g.y + (ch / 2 - PAD.top - 20) / s, animate, 0);
	}

	/** Choose a family branch: fly to it and fade the others. */
	export function showFamily(gid: number) {
		const g = groupOf(gid);
		if (!g) return;
		touched = true;
		family = gid;
		frameFamily(g);
	}

	function zoomAt(factor: number, px = cw / 2, py = ch / 2, animate = true) {
		touched = true;
		const next = Math.min(MAX, Math.max(MIN, scale * factor));
		const k = next / scale;
		interacting = !animate;
		tx = px - (px - tx) * k;
		ty = py - (py - ty) * k;
		scale = next;
	}

	// ----- hint, shown until the map has been used once -----
	let showHint = $state(false);
	$effect(() => {
		if (!placeholder) showHint = localStorage.getItem('ft-map-hint') !== 'seen';
	});
	function used() {
		if (!showHint) return;
		showHint = false;
		localStorage.setItem('ft-map-hint', 'seen');
	}

	// Wheel must be a non-passive native listener so the page doesn't scroll while zooming.
	let wheelTimer: ReturnType<typeof setTimeout>;
	$effect(() => {
		const node = el;
		if (!node) return;
		const onwheel = (e: WheelEvent) => {
			e.preventDefault();
			used();
			const r = node.getBoundingClientRect();
			if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6 && e.deltaMode === 0) {
				// two-finger trackpad swipe sideways: pan
				touched = true;
				interacting = true;
				tx -= e.deltaX;
				ty -= e.deltaY;
			} else {
				// trackpads send many small deltas, mice a few big ones
				const f = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0025 * (e.ctrlKey ? 3 : 1.4));
				zoomAt(f, e.clientX - r.left, e.clientY - r.top, false);
			}
			clearTimeout(wheelTimer);
			wheelTimer = setTimeout(() => (interacting = false), 150);
		};
		node.addEventListener('wheel', onwheel, { passive: false });
		return () => node.removeEventListener('wheel', onwheel);
	});

	// ----- pointers: drag to pan, two fingers to pinch-zoom -----
	const pointers = new Map<number, { x: number; y: number }>();
	let panStart: { x: number; y: number; tx: number; ty: number } | null = null;
	let pinch: { dist: number; scale: number } | null = null;
	let moved = false;

	const dist = () => {
		const [a, b] = [...pointers.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	};

	function onpointerdown(e: PointerEvent) {
		if (e.button !== 0 || (e.target as Element).closest('.mapctl, .glabel')) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) {
			panStart = { x: e.clientX, y: e.clientY, tx, ty };
			moved = false;
		} else if (pointers.size === 2) {
			pinch = { dist: dist(), scale };
			moved = true;
		}
	}
	function onpointermove(e: PointerEvent) {
		const p = pointers.get(e.pointerId);
		if (!p) return;
		const prev = { ...p };
		p.x = e.clientX;
		p.y = e.clientY;
		if (pointers.size === 2 && pinch) {
			interacting = true;
			used();
			const [a, b] = [...pointers.values()];
			const r = el!.getBoundingClientRect();
			const target = Math.min(MAX, Math.max(MIN, pinch.scale * (dist() / pinch.dist)));
			zoomAt(target / scale, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, false);
			tx += (e.clientX - prev.x) / 2;
			ty += (e.clientY - prev.y) / 2;
			return;
		}
		if (panStart) {
			const dx = e.clientX - panStart.x;
			const dy = e.clientY - panStart.y;
			if (!moved && Math.hypot(dx, dy) > 4) {
				moved = true;
				interacting = true;
				used();
				el?.setPointerCapture(e.pointerId);
			}
			if (moved) {
				touched = true;
				tx = panStart.tx + dx;
				ty = panStart.ty + dy;
			}
		}
	}
	function onpointerup(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) {
			panStart = null;
			interacting = false;
		} else if (pointers.size === 1) {
			const [rest] = [...pointers.values()];
			panStart = { x: rest.x, y: rest.y, tx, ty };
		}
	}

	// Selecting someone opens the info card; nudge the view so the card never hides them.
	$effect(() => {
		const id = selected;
		if (id == null || placeholder) return;
		const b = findBox(id);
		if (!b) return;
		untrack(() => {
			const sx = tx + (b.x + BOX_W / 2) * scale;
			const sy = ty + (b.y + BOX_H / 2) * scale;
			const halfW = (BOX_W / 2) * scale;
			if (cw <= 640) {
				if (sy > ch * 0.3) (interacting = false), (touched = true), (ty -= sy - ch * 0.3);
			} else if (sx + halfW > cw - 420) {
				(interacting = false), (touched = true), (tx -= sx + halfW - (cw - 420));
			}
		});
	});

	function pick(e: MouseEvent, b: Box) {
		e.stopPropagation();
		if (placeholder || moved) return;
		used();
		// A faded stand-in: take them to the person's real place in their own family.
		if (b.role === 'ghost') return void reveal(b.person.id);
		selected = b.person.id;
		if (view === 'whole' && b.gid != null && family != null && b.gid !== family) family = b.gid;
	}
	function onbackground(e: MouseEvent) {
		if (moved) {
			moved = false;
			return;
		}
		if (!(e.target as Element).closest('.pcard, .glabel, .mapctl')) selected = null;
	}

	function onkeydown(e: KeyboardEvent) {
		const card = (e.target as Element).closest<HTMLElement>('.pcard');
		const step = 80;
		if (card && navigate && e.key.startsWith('Arrow')) {
			const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as 'ArrowUp'];
			const next = navigate(Number(card.dataset.id), dir);
			e.preventDefault();
			if (next != null && reveal(next, false)) tick().then(() => el?.querySelector<HTMLElement>(`.pcard[data-id="${next}"]:not(.ghost)`)?.focus({ preventScroll: true }));
			return;
		}
		if (card && (e.key === 'Enter' || e.key === ' ')) return; // the button handles it
		touched = true;
		if (e.key === '+' || e.key === '=') zoomAt(1.25);
		else if (e.key === '-') zoomAt(1 / 1.25);
		else if (e.key === '0') view === 'whole' ? showAll() : fitAll();
		else if (e.key === 'ArrowLeft') (interacting = false), (tx += step);
		else if (e.key === 'ArrowRight') (interacting = false), (tx -= step);
		else if (e.key === 'ArrowUp') (interacting = false), (ty += step);
		else if (e.key === 'ArrowDown') (interacting = false), (ty -= step);
		else if (e.key === 'Escape') selected = null;
		else return;
		e.preventDefault();
	}

	/** Pan (and zoom in, if far out) to a person and select them. Returns false if they are not on the map. */
	export function reveal(id: number, select = true): boolean {
		const b = findBox(id);
		if (!b) return false;
		touched = true;
		if (select) selected = id;
		if (view === 'whole' && b.gid != null && family != null) family = b.gid;
		const sx = tx + (b.x + BOX_W / 2) * scale;
		const sy = ty + (b.y + BOX_H / 2) * scale;
		const onScreen = sx > PAD.x && sx < cw - PAD.x && sy > PAD.top && sy < ch - PAD.bottom;
		if (scale >= 0.75 && onScreen) return true;
		move(Math.max(scale, 0.95), b.x + BOX_W / 2, b.y + BOX_H / 2);
		return true;
	}

	/** Recentre on the selected person, or the focus person. */
	export function centerOnFocus() {
		if (selected != null && reveal(selected)) return;
		touched = true;
		const f = me != null ? findBox(me) : focusBox();
		if (f) move(Math.max(scale, 0.9), f.x + BOX_W / 2, f.y + BOX_H / 2);
	}

	// ----- what to draw -----
	const lod = $derived(scale < 0.2 ? 'z3' : scale < 0.52 ? 'z2' : scale < 0.75 ? 'z1' : 'z0');
	// Only cards near the screen are in the page (the rest are culled), which keeps big trees smooth.
	const visible = $derived.by(() => {
		const m = interacting ? 0.4 : 1.2; // a wider margin while animating, so nothing pops in mid-flight
		const x0 = (-tx - cw * m) / scale;
		const x1 = (cw * (1 + m) - tx) / scale;
		const y0 = (-ty - ch * m) / scale;
		const y1 = (ch * (1 + m) - ty) / scale;
		return layout.boxes.filter((b) => b.x + BOX_W > x0 && b.x < x1 && b.y + BOX_H > y0 && b.y < y1);
	});

	const lit = (l: Line) =>
		!!emphasis &&
		emphasis.edges.some(([a, b, k]) => (k === 'partner' ? l.kind === 'couple' : l.kind === 'descent') && l.ids.includes(a) && l.ids.includes(b));
	const litLines = $derived(emphasis ? layout.lines.filter(lit) : []);
	const d = (l: Line) => 'M' + l.pts.map((p) => p.join(' ')).join('L');

	const familyGroup = $derived(view === 'whole' ? groupOf(family) : undefined);

	// Branch labels: readable when zoomed out, gone when the names themselves are readable.
	const labels = $derived.by(() => {
		if (view !== 'whole' || placeholder || scale >= 0.52 || layout.groups.length < 2) return [];
		const out: (Group & { sx: number; sy: number; sw: number })[] = [];
		for (const g of layout.groups) {
			const sw = g.width * scale;
			const big = g.count >= 12;
			if (g.count < 3 || (!big && sw < Math.min(170, g.label.length * 7.5 + 50))) continue;
			const sx = tx + (g.x + g.width / 2) * scale;
			const sy = ty + g.y * scale;
			if (sx < -200 || sx > cw + 200 || sy < -60 || sy > ch + 60) continue;
			out.push({ ...g, sx, sy, sw });
		}
		return out;
	});

	const meBox = $derived(me != null ? findBox(me) : undefined);
	const mePin = $derived(meBox && scale < 0.52 ? { x: tx + (meBox.x + BOX_W / 2) * scale, y: ty + meBox.y * scale } : null);

	const nameSize = (n: string) => (n.length > 44 ? 'xl' : n.length > 34 ? 'l' : '');
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="map {lod}"
	class:ghostmap={placeholder}
	class:has-family={!!familyGroup}
	class:dimming={!!emphasis?.dim}
	bind:this={el}
	bind:clientWidth={cw}
	bind:clientHeight={ch}
	role="application"
	tabindex="0"
	aria-label="Family tree. Drag to move, scroll or pinch to zoom. On a person, arrow keys move to their parents, children, partners and siblings."
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	onpointercancel={onpointerup}
	onclick={onbackground}
	{onkeydown}
>
	<div class="vp" class:interacting style="transform: translate({tx}px, {ty}px) scale({scale})">
		{#if familyGroup}
			<div
				class="famhalo"
				style="transform: translate({familyGroup.x - 40}px, {familyGroup.y - 40}px); width: {familyGroup.width + 80}px; height: {familyGroup.height + 80}px"
			></div>
		{/if}
		<svg
			class="lines"
			style="left: {layout.minX - 40}px; top: {layout.minY - 40}px"
			width={layout.width + 80}
			height={layout.height + 80}
			viewBox="{layout.minX - 40} {layout.minY - 40} {layout.width + 80} {layout.height + 80}"
			aria-hidden="true"
		>
			<path class="tline" d={layout.lines.filter((l) => !l.link).map(d).join('')} />
			<!-- adopted children hang from a dashed line; step, foster and guardian links from a dotted one -->
			<path class="tline adopted" d={layout.lines.filter((l) => l.link === 'adopted').map(d).join('')} />
			<path class="tline step" d={layout.lines.filter((l) => l.link && l.link !== 'adopted').map(d).join('')} />
			{#if litLines.length}
				<path class="tline lit" d={litLines.filter((l) => !l.link).map(d).join('')} />
				<path class="tline lit adopted" d={litLines.filter((l) => l.link === 'adopted').map(d).join('')} />
				<path class="tline lit step" d={litLines.filter((l) => l.link && l.link !== 'adopted').map(d).join('')} />
			{/if}
		</svg>
		{#each visible as b (b.key)}
			{@const n = nameParts(b.person)}
			{@const life = lifespan(b.person)}
			{@const id = b.person.id}
			{@const count = counts[id] ?? 0}
			{@const full = [n.given, n.surname, n.suffix].filter(Boolean).join(' ') || 'Unknown'}
			<button
				type="button"
				class="pcard {b.role} sex-{b.person.sex}"
				class:sel={selected === id}
				class:dead={!!b.person.deceased || b.person.death_year != null}
				class:me={me === id}
				class:ph={!!b.person.photo}
				class:hl={emphasis?.people.has(id)}
				class:other={familyGroup && b.gid !== familyGroup.id}
				data-id={id}
				style="transform: translate({b.x}px, {b.y}px)"
				tabindex={placeholder ? -1 : 0}
				title={b.role === 'ghost' ? `${full} — also shown in their own family. Click to go there.` : full}
				aria-label="{full}{life ? `, ${life}` : ''}{describe ? describe(id) : ''}{count ? `, ${count} ${count === 1 ? 'memory' : 'memories'}` : ''}{b.role === 'ghost' ? ', shown here beside their partner; activate to go to their own family' : ''}"
				aria-pressed={selected === id}
				onclick={(e) => pick(e, b)}
				ondblclick={() => !placeholder && oncenter?.(id)}
				onpointerenter={(e) => e.pointerType === 'mouse' && (hovered = id)}
				onpointerleave={() => hovered === id && (hovered = null)}
				onfocus={() => (hovered = id)}
				onblur={() => hovered === id && (hovered = null)}
			>
				{#if b.person.photo}<img class="phimg" src={b.person.photo} alt="" loading="lazy" draggable="false" />{/if}
				<span class="nm {nameSize(full)}">
					{#if n.given}<span class="gv">{n.given}</span>{/if}
					{#if n.surname || n.suffix}<span class="sn">{[n.surname, n.suffix].filter(Boolean).join(' ')}</span>{/if}
					{#if !n.given && !n.surname}<span class="gv">Unknown</span>{/if}
				</span>
				<span class="short" aria-hidden="true">{n.given.split(' ')[0] || n.surname || '?'}</span>
				{#if life}<span class="yr">{life}</span>{/if}
				{#if me === id}<span class="you">You</span>{/if}
				{#if count && b.role !== 'ghost'}
					<span class="mem" aria-hidden="true"
						><svg viewBox="0 0 16 16" width="11" height="11"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" /></svg>{count}</span
					>
				{/if}
				{#if b.role === 'ghost'}
					<span class="away" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12"><path d="M6 3h7v7M13 3 4 12" /></svg></span>
				{/if}
			</button>
		{/each}
	</div>

	{#each labels as g (g.id)}
		<button
			type="button"
			class="glabel"
			class:on={family === g.id}
			style="left: {g.sx}px; top: {g.sy}px"
			onclick={(e) => {
				e.stopPropagation();
				showFamily(g.id);
			}}
		>
			{g.label}<small>{g.count}</small>
		</button>
	{/each}

	{#if mePin}
		<div class="mepin" style="left: {mePin.x}px; top: {mePin.y}px" aria-hidden="true">You</div>
	{/if}

	{#if showHint}
		<div class="maphint" role="note">
			Drag to move · scroll or pinch to zoom · click a person · arrow keys walk the family
			<button type="button" class="link" aria-label="Dismiss" onclick={used}>✕</button>
		</div>
	{/if}

	{#if !placeholder}
		<div class="mapctl" role="group" aria-label="Map controls">
			<button type="button" onclick={() => zoomAt(1.25)} aria-label="Zoom in" title="Zoom in (+)">
				<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 3v10M3 8h10" /></svg>
			</button>
			<button type="button" onclick={() => zoomAt(1 / 1.25)} aria-label="Zoom out" title="Zoom out (−)">
				<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10" /></svg>
			</button>
			<button type="button" onclick={() => (view === 'whole' ? showAll() : fitAll())} aria-label="Show everyone" title="Show everyone (0)">
				<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg>
			</button>
			{#if me != null && meBox}
				<button type="button" onclick={() => reveal(me!)} aria-label="Find me" title="Find me">
					<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="5.5" r="2.5" /><path d="M3 14c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3" /></svg>
				</button>
			{:else}
				<button type="button" onclick={centerOnFocus} aria-label="Centre on the selected person" title="Centre on the selected person">
					<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="2.5" /><path d="M8 1v3M8 12v3M1 8h3M12 8h3" /></svg>
				</button>
			{/if}
		</div>
	{/if}
</div>
