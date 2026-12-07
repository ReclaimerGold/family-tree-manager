<script lang="ts">
	/**
	 * A person's profile picture on their page. Tapping it shows it larger; people allowed to change it can upload a
	 * new one, drag and zoom it into the circle, or remove it. The square crop is made in the browser and uploaded
	 * like any other photo (the server re-encodes it and strips location data).
	 */
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { fullName, initials } from './people-format.ts';

	let {
		person,
		canChange = false,
		dead = false
	}: {
		person: { id: number; given: string; surname: string; suffix?: string; sex: 'M' | 'F' | 'U'; photo?: string | null };
		canChange?: boolean;
		dead?: boolean;
	} = $props();

	const STAGE = 280; // crop area, CSS px
	const OUT = 800; // saved picture, px square
	const MAX_ZOOM = 4;

	let dialog: HTMLDialogElement | undefined = $state();
	let fileInput: HTMLInputElement | undefined = $state();
	let src = $state<string | null>(null); // the picture being cropped
	let img: HTMLImageElement | undefined = $state();
	let nat = $state({ w: 0, h: 0 });
	let zoom = $state(1);
	let x = $state(0);
	let y = $state(0);
	let busy = $state(false);
	let error = $state('');
	let dragging = $state(false);

	const name = $derived(fullName(person));
	const base = $derived(nat.w && nat.h ? STAGE / Math.min(nat.w, nat.h) : 1);
	const scale = $derived(base * zoom);
	const dw = $derived(nat.w * scale);
	const dh = $derived(nat.h * scale);

	function clamp() {
		x = Math.min(0, Math.max(STAGE - dw, x));
		y = Math.min(0, Math.max(STAGE - dh, y));
	}

	function open() {
		error = '';
		dialog?.showModal();
	}
	function close() {
		dialog?.close();
	}
	function onclose() {
		clearPick();
		error = '';
	}
	function clearPick() {
		if (src) URL.revokeObjectURL(src);
		src = null;
		nat = { w: 0, h: 0 };
		if (fileInput) fileInput.value = '';
	}

	function choose(file: File | undefined) {
		if (!file) return;
		error = '';
		if (file.type && !file.type.startsWith('image/')) {
			error = 'Please choose a picture (JPEG, PNG or WebP).';
			return;
		}
		if (file.size > 30 * 1024 * 1024) {
			error = 'That picture is too large (the limit is 30 MB).';
			return;
		}
		clearPick();
		src = URL.createObjectURL(file);
		zoom = 1;
	}

	function loaded() {
		if (!img) return;
		nat = { w: img.naturalWidth, h: img.naturalHeight };
		const s = STAGE / Math.min(nat.w, nat.h);
		x = (STAGE - nat.w * s) / 2;
		y = (STAGE - nat.h * s) / 2;
	}
	function failed() {
		clearPick();
		error = 'That picture couldn’t be opened. iPhone photos may need saving as a JPEG first.';
	}

	/** Zoom around a point in the crop area (the middle by default), keeping that spot still. */
	function zoomTo(z: number, cx = STAGE / 2, cy = STAGE / 2) {
		z = Math.min(MAX_ZOOM, Math.max(1, z));
		const old = scale;
		const next = base * z;
		x = cx - ((cx - x) / old) * next;
		y = cy - ((cy - y) / old) * next;
		zoom = z;
		clamp();
	}

	// dragging with a mouse or one finger, pinching with two
	const pointers = new Map<number, { x: number; y: number }>();
	let pinch = 0;
	function down(e: PointerEvent) {
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		dragging = true;
		if (pointers.size === 2) pinch = spread();
	}
	function spread() {
		const [a, b] = [...pointers.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	}
	function move(e: PointerEvent) {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		pointers.set(e.pointerId, now);
		if (pointers.size === 1) {
			x += now.x - last.x;
			y += now.y - last.y;
			clamp();
		} else if (pointers.size === 2 && pinch) {
			const d = spread();
			const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
			const [a, b] = [...pointers.values()];
			zoomTo(zoom * (d / pinch), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
			pinch = d;
		}
	}
	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = 0;
		if (!pointers.size) dragging = false;
	}
	function wheel(e: WheelEvent) {
		e.preventDefault();
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		zoomTo(zoom * Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top);
	}
	function keys(e: KeyboardEvent) {
		const step = e.shiftKey ? 30 : 8;
		const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
		if (moves[e.key]) {
			e.preventDefault();
			x += moves[e.key][0];
			y += moves[e.key][1];
			clamp();
		} else if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.15);
		else if (e.key === '-') zoomTo(zoom / 1.15);
	}

	async function post(fields: Record<string, string>) {
		const fd = new FormData();
		for (const [k, v] of Object.entries(fields)) fd.set(k, v);
		const res = await fetch(`/people/${person.id}?/setPhoto`, { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' } });
		const result = deserialize(await res.text());
		if (result.type === 'failure') throw new Error(String((result.data as { photoError?: string })?.photoError ?? 'Something went wrong.'));
		if (result.type === 'error') throw new Error(result.error?.message ?? 'Something went wrong.');
		await invalidateAll();
	}

	async function save() {
		if (!img || !nat.w) return;
		busy = true;
		error = '';
		try {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = OUT;
			const ctx = canvas.getContext('2d')!;
			const k = OUT / STAGE;
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(img, x * k, y * k, dw * k, dh * k);
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
			if (!blob) throw new Error('The picture couldn’t be prepared. Please try another.');
			const up = await fetch('/api/media?kind=image', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } });
			const body = (await up.json().catch(() => ({}))) as { id?: number; error?: string; message?: string };
			if (!up.ok || !body.id) throw new Error(body.error ?? body.message ?? 'The upload failed. Please try again.');
			await post({ media_id: String(body.id) });
			close();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Something went wrong.';
		} finally {
			busy = false;
		}
	}

	async function remove() {
		busy = true;
		error = '';
		try {
			await post({ remove: '1' });
			close();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Something went wrong.';
		} finally {
			busy = false;
		}
	}
</script>

{#if canChange || person.photo}
	<button
		type="button"
		class="pp sex-{person.sex}"
		class:dead
		class:has={!!person.photo}
		onclick={open}
		aria-label={canChange ? (person.photo ? `Change ${name}’s profile picture` : `Add a profile picture of ${name}`) : `View ${name}’s profile picture`}
		title={canChange ? (person.photo ? 'Change profile picture' : 'Add a profile picture') : undefined}
	>
		{#if person.photo}<img src={person.photo} alt="" />{:else}<span class="ini">{initials(person)}</span>{/if}
		{#if canChange}
			<span class="cam" aria-hidden="true">
				<svg viewBox="0 0 20 20" width="15" height="15"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h1.8l1.2-1.6h5l1.2 1.6h1.8A1.5 1.5 0 0 1 17 6.5v8A1.5 1.5 0 0 1 15.5 16h-11A1.5 1.5 0 0 1 3 14.5z" /><circle cx="10" cy="10.2" r="3" /></svg>
			</span>
		{/if}
	</button>
{:else}
	<div class="pp sex-{person.sex}" class:dead aria-hidden="true"><span class="ini">{initials(person)}</span></div>
{/if}

<dialog bind:this={dialog} class="ppdlg" {onclose} aria-labelledby="pp-title-{person.id}">
	<div class="box">
		<header>
			<h2 id="pp-title-{person.id}">{src ? 'Position the picture' : canChange ? 'Profile picture' : name}</h2>
			<button type="button" class="x" onclick={close} aria-label="Close">✕</button>
		</header>

		{#if src}
			<!-- a custom pan-and-zoom surface: pointer, wheel and arrow keys all move the picture -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				class="stage"
				class:dragging
				style:width="{STAGE}px"
				style:height="{STAGE}px"
				role="application"
				aria-label="Drag to move the picture, use the arrow keys, or + and - to zoom"
				tabindex="0"
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
				onwheel={wheel}
				onkeydown={keys}
			>
				<img bind:this={img} {src} alt="" draggable="false" onload={loaded} onerror={failed} style:width="{dw}px" style:height="{dh}px" style:transform="translate({x}px, {y}px)" />
				<span class="ring" aria-hidden="true"></span>
			</div>
			<label class="zoom">
				<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5" /><path d="M12.5 12.5 17 17M6.5 8.5h4" /></svg>
				<input type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom} oninput={(e) => zoomTo(+e.currentTarget.value)} aria-label="Zoom" />
				<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5" /><path d="M12.5 12.5 17 17M6.5 8.5h4M8.5 6.5v4" /></svg>
			</label>
			<p class="hint">Drag to move · pinch, scroll or use the slider to zoom</p>
		{:else}
			{#if canChange}
				<button
					type="button"
					class="big sex-{person.sex} drop"
					onclick={() => fileInput?.click()}
					ondragover={(e) => e.preventDefault()}
					ondrop={(e) => {
						e.preventDefault();
						choose(e.dataTransfer?.files[0]);
					}}
					aria-label={person.photo ? 'Upload a new picture' : 'Upload a picture'}
				>
					{#if person.photo}<img src={person.photo} alt="Profile picture of {name}" />{:else}<span>{initials(person)}</span>{/if}
				</button>
			{:else}
				<div class="big sex-{person.sex}">
					{#if person.photo}<img src={person.photo} alt="Profile picture of {name}" />{:else}<span>{initials(person)}</span>{/if}
				</div>
			{/if}
			{#if canChange}<p class="hint">{person.photo ? 'Shown on their page, in the family lists and on the tree.' : 'Choose a clear picture of their face. You can drag it here too.'}</p>{/if}
		{/if}

		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#if canChange}
			<input bind:this={fileInput} class="file" type="file" accept="image/*" onchange={(e) => choose(e.currentTarget.files?.[0])} />
			<footer>
				{#if src}
					<button type="button" class="ghost" onclick={clearPick} disabled={busy}>Choose another</button>
					<button type="button" class="primary" onclick={save} disabled={busy || !nat.w}>{busy ? 'Saving…' : 'Save picture'}</button>
				{:else}
					{#if person.photo}<button type="button" class="ghost danger" onclick={remove} disabled={busy}>{busy ? 'Removing…' : 'Remove'}</button>{/if}
					<button type="button" class="primary" onclick={() => fileInput?.click()} disabled={busy}>{person.photo ? 'Upload a new picture' : 'Upload a picture'}</button>
				{/if}
			</footer>
		{/if}
	</div>
</dialog>

<style>
	.pp { position: relative; flex: none; width: 84px; height: 84px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center;
		font-size: 28px; font-weight: 700; letter-spacing: .02em; color: var(--body-color); background: var(--person-box-color);
		box-shadow: 0 0 0 4px var(--card), 0 0 0 5px var(--line-color); }
	.pp.sex-M { background: #6b8fc7; }
	.pp.sex-F { background: #d18aa5; }
	.pp.has { background: var(--box-color); }
	.pp.dead .ini, .pp.dead img { opacity: .75; }
	.pp img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
	button.pp { cursor: pointer; transition: transform .15s; }
	button.pp:hover { transform: scale(1.03); background-color: inherit; }
	button.pp.sex-M:hover { background: #6b8fc7; }
	button.pp.sex-F:hover { background: #d18aa5; }
	.cam { position: absolute; right: -2px; bottom: -2px; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center;
		background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--line-color), 0 2px 6px var(--person-box-shadow-1); }
	.cam svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
	button.pp:hover .cam { background: var(--button-hover); }

	.ppdlg { padding: 0; border: 0; border-radius: 18px; background: var(--card); color: var(--ink); width: min(360px, calc(100vw - 2rem));
		box-shadow: 0 24px 70px rgba(0, 0, 0, .35); }
	.ppdlg::backdrop { background: rgba(20, 14, 10, .55); backdrop-filter: blur(3px); }
	.box { padding: 1rem 1.25rem 1.25rem; display: flex; flex-direction: column; align-items: center; gap: .8rem; }
	header { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	h2 { margin: 0; padding: 0; border: 0; font-size: 110%; }
	.x { width: 2rem; height: 2rem; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--muted); }
	.x:hover { background: var(--box-color); color: var(--ink); }

	.big { width: 240px; height: 240px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; font-size: 76px; font-weight: 700;
		color: var(--body-color); background: var(--person-box-color); }
	.big.sex-M { background: #6b8fc7; }
	.big.sex-F { background: #d18aa5; }
	.big img { width: 100%; height: 100%; object-fit: cover; display: block; }
	button.big { padding: 0; border: 0; cursor: pointer; }
	button.big:hover { filter: brightness(1.05); }

	.stage { position: relative; overflow: hidden; border-radius: 14px; background: #111; touch-action: none; cursor: grab; user-select: none; }
	.stage.dragging { cursor: grabbing; }
	.stage:focus-visible { outline: 3px solid var(--focus-color); outline-offset: 2px; }
	.stage img { position: absolute; left: 0; top: 0; max-width: none; pointer-events: none; transform-origin: 0 0; }
	.ring { position: absolute; inset: 0; border-radius: 50%; box-shadow: 0 0 0 999px rgba(0, 0, 0, .55); outline: 2px solid rgba(255, 255, 255, .85); outline-offset: -2px; pointer-events: none; }
	.zoom { display: flex; align-items: center; gap: .6rem; width: 100%; margin: 0; font-weight: normal; color: var(--muted); }
	.zoom svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
	.zoom input { flex: 1; accent-color: var(--person-box-color); }
	.hint { margin: 0; color: var(--muted); font-size: 88%; text-align: center; }
	.error { width: 100%; }
	.file { display: none; }
	footer { width: 100%; display: flex; justify-content: flex-end; gap: .5rem; flex-wrap: wrap; margin-top: .2rem; }
	footer button { border-radius: 99px; padding: .45rem 1.1rem; font-weight: 600; }
	.ghost { background: transparent; border-color: transparent; }
	.ghost:hover { background: var(--box-color); }
	.ghost.danger { color: var(--danger); margin-right: auto; }

	@media (max-width: 560px) {
		.pp { width: 64px; height: 64px; font-size: 22px; }
		.cam { width: 24px; height: 24px; }
	}
</style>
