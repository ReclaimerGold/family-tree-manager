<script lang="ts">
	// A tree drawn for paper: the same layout as the map, as plain SVG so it prints sharply at any size.
	import { lifespan, nameParts } from './people-format.ts';
	import { wrapWords, type Rect } from './print.ts';
	import { BOX_H, BOX_W, type Layout, type Line } from './tree-layout.ts';

	let {
		layout,
		view,
		width,
		height,
		focusId = null,
		meId = null
	}: {
		layout: Layout;
		/** The part of the drawing to show (layout units). */
		view: Rect;
		/** Largest size on the page, CSS px. It shrinks to fit whatever paper it is actually printed on. */
		width: number;
		height: number;
		focusId?: number | null;
		meId?: number | null;
	} = $props();

	const uid = Math.random().toString(36).slice(2, 8);
	const d = (l: Line) => 'M' + l.pts.map((p) => p.map((n) => Math.round(n * 10) / 10).join(' ')).join('L');
	const inView = (r: Rect) => r.x < view.x + view.width && view.x < r.x + r.width && r.y < view.y + view.height && view.y < r.y + r.height;
	const boxes = $derived(layout.boxes.filter((b) => inView({ x: b.x, y: b.y, width: BOX_W, height: BOX_H })));
	const birth = $derived(layout.lines.filter((l) => !l.link).map(d).join(''));
	const adopted = $derived(layout.lines.filter((l) => l.link === 'adopted').map(d).join(''));
	const step = $derived(layout.lines.filter((l) => l.link && l.link !== 'adopted').map(d).join(''));

	/** Name lines that fit the box: given names (wrapped if long), then the surname in bold. */
	function label(p: Layout['boxes'][number]['person']) {
		const n = nameParts(p);
		const room = p.photo ? 17 : 23;
		const surname = [n.surname, n.suffix].filter(Boolean).join(' ');
		let given = n.given ? wrapWords(n.given, room, 1) : [];
		let small = false;
		if (n.given.length > room || surname.length > room) {
			small = true;
			given = n.given ? wrapWords(n.given, room + 3, surname ? 2 : 3) : [];
		}
		const sn = surname ? wrapWords(surname, small ? room + 3 : room, 1)[0] : '';
		if (!given.length && !sn) given = ['Unknown'];
		return { given, sn, small };
	}
</script>

<svg
	class="printchart"
	viewBox="{view.x} {view.y} {view.width} {view.height}"
	style:max-width="{width}px"
	style:max-height="{height}px"
	preserveAspectRatio="xMidYMid meet"
	role="img"
	aria-label="Family tree chart"
	font-family="Arial, Helvetica, sans-serif"
>
	<defs>
		<clipPath id="box-{uid}"><rect width={BOX_W} height={BOX_H} rx="10" /></clipPath>
		<clipPath id="face-{uid}"><circle cx="29" cy={BOX_H / 2} r="17" /></clipPath>
	</defs>
	<g fill="none" stroke="#6f5e56" stroke-width="2" stroke-linejoin="round">
		<path d={birth} />
		<path d={adopted} stroke-dasharray="9 6" />
		<path d={step} stroke-dasharray="2 5" stroke-linecap="round" />
	</g>
	{#each boxes as b (b.key)}
		{@const p = b.person}
		{@const dead = !!p.deceased || p.death_year != null}
		{@const l = label(p)}
		{@const years = lifespan(p)}
		{@const cx = p.photo ? 106 : 87}
		{@const lines = l.given.length + (l.sn ? 1 : 0) + (years ? 1 : 0)}
		{@const lh = l.small ? 12.5 : 14.5}
		{@const top = BOX_H / 2 - (lines * lh) / 2 + lh * 0.75}
		<g
			transform="translate({b.x} {b.y})"
			class="pbox sex-{p.sex}"
			class:dead
			class:ghost={b.role === 'ghost'}
			class:focus={p.id === focusId && b.role !== 'ghost'}
			class:me={p.id === meId}
		>
			<rect class="card" width={BOX_W} height={BOX_H} rx="10" />
			<rect class="accent" width="5" height={BOX_H} clip-path="url(#box-{uid})" />
			{#if p.photo}
				<circle class="ring" cx="29" cy={BOX_H / 2} r="18.5" />
				<image href={p.photo} x="12" y={BOX_H / 2 - 17} width="34" height="34" preserveAspectRatio="xMidYMid slice" clip-path="url(#face-{uid})" />
			{/if}
			<text x={cx} y={top} text-anchor="middle" font-size={l.small ? 11 : 13} fill="#2b2420">
				{#each l.given as g, i (i)}<tspan x={cx} dy={i ? lh : 0}>{g}</tspan>{/each}
				{#if l.sn}<tspan x={cx} dy={l.given.length ? lh : 0} font-weight="700">{l.sn}</tspan>{/if}
				{#if years}<tspan x={cx} dy={lh} font-size="10.5" fill="#6b5e55">{years}</tspan>{/if}
			</text>
		</g>
	{/each}
</svg>

<style>
	.printchart { display: block; overflow: hidden; width: 100%; height: 100%; }
	.card { fill: #fff; stroke: #7a675f; stroke-width: 1.5; }
	.accent { fill: #ded9d7; }
	.sex-M .accent { fill: #6b8fc7; }
	.sex-F .accent { fill: #d18aa5; }
	.ring { fill: none; stroke: #ded9d7; stroke-width: 1.5; }
	.dead .card { fill: #f6f2ed; }
	.focus .card { stroke: #3b2f29; stroke-width: 3; }
	.me .card { stroke: #4f7a4a; stroke-width: 2.5; }
	.ghost .card { fill: none; stroke-dasharray: 5 4; }
	.ghost { opacity: .6; }
</style>
