<script lang="ts" module>
	export type MemoryKind = 'story' | 'photo' | 'video';
	export interface EditableMemory {
		id: number;
		kind: MemoryKind;
		title: string;
		doc: import('./richtext.ts').RichNode | null;
		caption: string;
		happened: string;
		happenedMode?: import('./memory-when.ts').WhenMode;
		happenedTime?: string;
		media: { url: string; kind: 'image' | 'video' } | null;
		people: import('./people-format.ts').PersonSummary[];
	}
</script>

<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import DateField from './DateField.svelte';
	import PersonPicker from './PersonPicker.svelte';
	import RichEditor from './RichEditor.svelte';
	import { parseDate } from './dates.ts';
	import { isoOf, whenText, type WhenMode } from './memory-when.ts';
	import { fullName, initials, type PersonSummary } from './people-format.ts';
	import type { RichNode } from './richtext.ts';

	let {
		about,
		me = null,
		memory = null,
		startOpen = null,
		oncancel,
		ondone
	}: {
		/** The person the memory is (first) about. */
		about: PersonSummary;
		/** Author initials (and picture) for the avatar. */
		me?: { given: string; surname: string; photo?: string | null } | null;
		/** Editing an existing memory instead of sharing a new one. */
		memory?: EditableMemory | null;
		/** Open straight away on this type. */
		startOpen?: MemoryKind | null;
		oncancel?: () => void;
		ondone?: () => void;
	} = $props();

	const MAX = { photo: 30, video: 500 }; // MB, matches the server
	const KINDS: { k: MemoryKind; icon: string; label: string }[] = [
		{ k: 'story', icon: '✍️', label: 'Story' },
		{ k: 'photo', icon: '🖼️', label: 'Photo' },
		{ k: 'video', icon: '🎬', label: 'Video' }
	];
	const WHEN_TABS: { m: WhenMode; label: string; hint: string }[] = [
		{ m: 'date', label: 'Approximate', hint: 'A year, a month, “about”, “between”…' },
		{ m: 'exact', label: 'Exact', hint: 'The day, and the time if you know it' },
		{ m: 'text', label: 'In words', hint: 'Describe it your own way' }
	];

	let kind = $state<MemoryKind | null>(null);
	let title = $state('');
	let doc = $state<RichNode | null>(null);
	let caption = $state('');
	// when it happened (never the time it's shared)
	let whenMode = $state<WhenMode>('date');
	let whenDate = $state(''); // standard text for the date picker
	let whenWords = $state('');
	let whenIso = $state(''); // exact: yyyy-mm-dd
	let whenTime = $state(''); // exact: hh:mm
	let dateKey = $state(0);
	let people = $state<PersonSummary[]>([]);
	let media = $state<{ id: number | null; url: string; kind: 'image' | 'video' } | null>(null);
	let progress = $state<number | null>(null);
	let busy = $state(false);
	let error = $state('');
	let dragging = $state(false);
	let xhr: XMLHttpRequest | null = null;
	let fileInput: HTMLInputElement | undefined = $state();

	function reset() {
		xhr?.abort();
		kind = memory?.kind ?? startOpen ?? null;
		title = memory?.title ?? '';
		doc = memory?.doc ?? null;
		caption = memory?.caption ?? '';
		const h = memory?.happened ?? '';
		whenMode = h ? (memory?.happenedMode ?? 'text') : 'date';
		whenDate = whenMode === 'date' ? h : '';
		whenWords = whenMode === 'text' ? h : '';
		whenIso = whenMode === 'exact' ? isoOf(h) : '';
		whenTime = whenMode === 'exact' ? (memory?.happenedTime ?? '') : '';
		dateKey++;
		people = memory?.people.length ? [...memory.people] : [about];
		media = memory?.media ? { id: null, ...memory.media } : null;
		progress = null;
		error = '';
	}
	// start over whenever the memory or person changes (reset reads its own state, so keep that out of the dependencies)
	$effect.pre(() => {
		void memory;
		void about;
		untrack(reset);
	});

	const first = $derived(about.given.replace(/,/g, ' ').trim().split(/\s+/)[0] || fullName(about));
	const editing = $derived(!!memory);
	const ready = $derived(
		!busy && progress == null && people.length > 0 && (kind === 'story' ? !!doc : kind === 'photo' || kind === 'video' ? !!media : false)
	);
	const pad = (n: number) => String(n).padStart(2, '0');
	const now = new Date();
	const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	const exactText = $derived(whenIso ? parseDate(whenIso).text : '');
	const exactPreview = $derived(exactText ? whenText({ mode: 'exact', happened: exactText, time: whenTime }) : '');

	function pickFile(file: File | undefined) {
		if (!file || !kind || kind === 'story') return;
		error = '';
		const want = kind === 'photo' ? 'image/' : 'video/';
		if (file.type && !file.type.startsWith(want) && !/\.(heic|heif|mov|mp4|m4v|webm)$/i.test(file.name)) {
			error = kind === 'photo' ? 'Please choose a photo.' : 'Please choose a video.';
			return;
		}
		if (file.size > MAX[kind] * 1024 * 1024) {
			error = `That file is too large (the limit is ${MAX[kind]} MB).`;
			return;
		}
		const local = URL.createObjectURL(file);
		media = { id: null, url: local, kind: kind === 'photo' ? 'image' : 'video' };
		progress = 0;
		xhr = new XMLHttpRequest();
		xhr.open('POST', `/api/media?kind=${kind === 'photo' ? 'image' : 'video'}`);
		xhr.upload.onprogress = (e) => e.lengthComputable && (progress = e.loaded / e.total);
		xhr.onload = () => {
			let res: { id?: number; url?: string; error?: string; message?: string } = {};
			try {
				res = JSON.parse(xhr!.responseText);
			} catch {
				/* not JSON */
			}
			progress = null;
			if (xhr!.status === 200 && res.id) media = { id: res.id, url: local, kind: kind === 'photo' ? 'image' : 'video' };
			else {
				media = null;
				error = res.error ?? res.message ?? (xhr!.status === 413 ? 'That file is too large.' : 'The upload failed. Please try again.');
			}
		};
		xhr.onerror = () => {
			progress = null;
			media = null;
			error = 'The upload failed. Check your connection and try again.';
		};
		xhr.send(file);
	}

	function ondrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		pickFile(e.dataTransfer?.files[0]);
	}

	function addPerson(p: PersonSummary) {
		if (!people.some((x) => x.id === p.id)) people = [...people, p];
	}
	const removePerson = (id: number) => (people = people.filter((p) => p.id !== id));

	function cancel() {
		reset();
		kind = null;
		oncancel?.();
	}
</script>

{#snippet avatar(p: { given: string; surname: string; sex?: string; photo?: string | null }, cls: string)}
	<span class="face {cls} sex-{p.sex ?? 'U'}" aria-hidden="true">{#if p.photo}<img src={p.photo} alt="" />{:else}{initials(p)}{/if}</span>
{/snippet}

<div class="composer" class:open={!!kind}>
	{#if !kind}
		<div class="prompt">
			{@render avatar(me ?? { given: '?', surname: '' }, 'me')}
			<button type="button" class="ask" onclick={() => (kind = 'story')}>Share a memory of {first}…</button>
		</div>
		<div class="types">
			{#each KINDS as t (t.k)}
				<button type="button" onclick={() => (kind = t.k)}><span aria-hidden="true">{t.icon}</span> {t.label}</button>
			{/each}
		</div>
	{:else}
		<form
			method="POST"
			action={editing ? '?/editMemory' : '?/shareMemory'}
			use:enhance={() => {
				busy = true;
				error = '';
				return async ({ result, update }) => {
					busy = false;
					if (result.type === 'failure') {
						error = String((result.data as { memoryError?: string })?.memoryError ?? 'Something went wrong.');
						return;
					}
					await update({ reset: false });
					if (result.type === 'success' || result.type === 'redirect') {
						if (!editing) {
							reset();
							kind = null;
						}
						ondone?.();
					}
				};
			}}
		>
			{#if editing}<input type="hidden" name="id" value={memory!.id} />{/if}
			<input type="hidden" name="kind" value={kind} />
			<input type="hidden" name="body" value={doc ? JSON.stringify(doc) : ''} />
			<input type="hidden" name="media_id" value={media?.id ?? ''} />
			<input type="hidden" name="happened_mode" value={whenMode} />
			{#each people as p (p.id)}<input type="hidden" name="people" value={p.id} />{/each}

			{#if !editing}
				<div class="seg kinds" role="tablist" aria-label="Kind of memory">
					{#each KINDS as t (t.k)}
						<button
							type="button"
							role="tab"
							aria-selected={kind === t.k}
							class:on={kind === t.k}
							onclick={() => {
								if (kind !== t.k) media = null;
								kind = t.k;
							}}><span aria-hidden="true">{t.icon}</span> {t.label}</button
						>
					{/each}
				</div>
			{/if}

			{#if kind === 'story'}
				<input class="title" type="text" name="title" bind:value={title} maxlength="200" placeholder="Add a title (optional)" aria-label="Title" />
				<RichEditor bind:value={doc} placeholder="What do you remember about {first}? Write as much or as little as you like." />
			{:else}
				{#if media}
					<div class="preview">
						{#if media.kind === 'image'}<img src={media.url} alt="Preview" />
						{:else}<!-- svelte-ignore a11y_media_has_caption --><video src={media.url} controls playsinline preload="metadata"></video>{/if}
						{#if progress != null}
							<div class="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
								<span style="width: {progress * 100}%"></span>
								<em>Uploading… {Math.round(progress * 100)}%</em>
							</div>
						{/if}
						{#if !editing}
							<button type="button" class="replace" onclick={() => { xhr?.abort(); progress = null; media = null; }}>Remove</button>
						{/if}
					</div>
				{:else}
					<label
						class="drop"
						class:dragging
						ondragover={(e) => { e.preventDefault(); dragging = true; }}
						ondragleave={() => (dragging = false)}
						{ondrop}
					>
						<input bind:this={fileInput} type="file" accept={kind === 'photo' ? 'image/*' : 'video/*'} onchange={(e) => pickFile(e.currentTarget.files?.[0])} />
						<span class="dropicon" aria-hidden="true">
							<svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 16V4M7 9l5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
						</span>
						<strong>Choose a {kind}</strong>
						<span class="sub">or drag it here · up to {MAX[kind]} MB</span>
					</label>
				{/if}
				<textarea class="caption" name="caption" bind:value={caption} rows="2" maxlength="5000" placeholder="Add a caption: who, where, what was happening?" aria-label="Caption"></textarea>
			{/if}

			<div class="details">
				<div class="drow">
					<span class="dlab" id="when-l-{about.id}">
						<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></svg>
						When did this happen? <span class="opt">optional</span>
					</span>
					<div class="seg small" role="radiogroup" aria-labelledby="when-l-{about.id}">
						{#each WHEN_TABS as w (w.m)}
							<button
								type="button"
								role="radio"
								aria-checked={whenMode === w.m}
								class:on={whenMode === w.m}
								title={w.hint}
								onclick={() => {
									whenMode = w.m;
									dateKey++;
								}}>{w.label}</button
							>
						{/each}
					</div>
					<div class="whenfields">
						{#if whenMode === 'date'}
							{#key dateKey}<DateField name="happened" value={whenDate} hint="Fill in as much as you know, even just a year." />{/key}
						{:else if whenMode === 'exact'}
							<div class="exact">
								<input type="date" bind:value={whenIso} max={todayIso} aria-label="Date" />
								<input type="time" bind:value={whenTime} aria-label="Time (optional)" />
								{#if whenTime}<button type="button" class="ghost tiny" onclick={() => (whenTime = '')}>No time</button>{/if}
							</div>
							<input type="hidden" name="happened" value={exactText} />
							<input type="hidden" name="happened_time" value={exactText ? whenTime : ''} />
							<div class="note">{exactPreview || 'Pick the day; the time is optional.'}</div>
						{:else}
							<input class="words" type="text" name="happened" bind:value={whenWords} maxlength="100" placeholder="e.g. Summer at the lake, early 80s" aria-label="When, in your words" />
						{/if}
					</div>
				</div>

				<div class="drow">
					<span class="dlab">
						<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="6" cy="5.5" r="2.5" /><path d="M1.5 13.5c.4-2.4 2.2-4 4.5-4s4.1 1.6 4.5 4M10.5 3.2a2.5 2.5 0 0 1 0 4.6M12 9.8c1.3.5 2.2 1.8 2.5 3.7" /></svg>
						Who is it about?
					</span>
					<div class="people">
						{#each people as p (p.id)}
							<span class="person">
								{@render avatar(p, 'sm')}
								<span class="pname">{fullName(p)}</span>
								{#if people.length > 1}
									<button type="button" class="unx" aria-label="Remove {fullName(p)}" onclick={() => removePerson(p.id)}>
										<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
									</button>
								{/if}
							</span>
						{/each}
						<div class="addtag"><PersonPicker name="_tag" label="" placeholder="+ Tag someone" onpick={addPerson} /></div>
					</div>
				</div>
			</div>

			{#if error}<div class="error" role="alert">{error}</div>{/if}
			<div class="foot">
				<span class="who">
					<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
					Shared with everyone in the family, with your name on it.
				</span>
				<span class="btns">
					<button type="button" class="ghost" onclick={cancel}>Cancel</button>
					<button class="primary go" disabled={!ready}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Share'}</button>
				</span>
			</div>
		</form>
	{/if}
</div>

<style>
	.composer { --track: color-mix(in srgb, var(--ink) 8%, transparent); --raised: color-mix(in srgb, var(--ink) 5%, var(--card));
		background: var(--card); border: 1px solid var(--line-color); border-radius: 16px; padding: .9rem; box-shadow: 0 1px 2px var(--person-box-shadow-1), 0 6px 18px var(--person-box-shadow-2); }
	.composer.open { padding: 1rem 1.1rem 1rem; }

	/* avatars */
	.face { flex: none; display: grid; place-items: center; border-radius: 50%; overflow: hidden; font-weight: 700; color: var(--body-color); background: var(--person-box-color); }
	.face.sex-M { background: #6b8fc7; }
	.face.sex-F { background: #d18aa5; }
	.face img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.face.me { width: 40px; height: 40px; font-size: 14px; }
	.face.sm { width: 22px; height: 22px; font-size: 9px; }

	/* collapsed */
	.prompt { display: flex; gap: .65rem; align-items: center; }
	.ask { flex: 1; text-align: left; border-radius: 99px; padding: .6rem 1.1rem; color: var(--muted); background: var(--field-color); border: 1px solid var(--line); font-weight: 400; }
	.ask:hover { background: var(--track); border-color: var(--line-color); }
	.types { display: flex; gap: .3rem; margin-top: .65rem; border-top: 1px solid var(--line); padding-top: .55rem; }
	.types button { flex: 1; background: none; border: 0; border-radius: 10px; padding: .45rem; font-weight: 600; color: var(--ink); }
	.types button:hover { background: var(--track); }

	/* segmented controls */
	.seg { display: inline-flex; justify-self: start; gap: 2px; padding: 3px; border-radius: 12px; background: var(--track); max-width: 100%; }
	.seg button { border: 0; background: transparent; color: var(--muted); border-radius: 9px; padding: .35rem .95rem; font-weight: 600; white-space: nowrap; }
	.seg button:hover { color: var(--ink); background: color-mix(in srgb, var(--card) 45%, transparent); }
	.seg button.on { background: var(--raised); color: var(--ink); box-shadow: 0 1px 2px var(--person-box-shadow-1), 0 2px 6px var(--person-box-shadow-2); }
	.seg.kinds { margin-bottom: .8rem; }
	.seg.small button { padding: .22rem .75rem; font-size: 88%; }

	/* title, story, caption */
	.title { display: block; width: 100%; margin: 0 0 .55rem; padding: .3rem .1rem; border: 0; border-bottom: 1px solid transparent; border-radius: 0;
		background: transparent; font-size: 1.3rem; font-weight: 600; color: var(--ink); }
	.title::placeholder, .caption::placeholder { color: var(--muted); opacity: .75; font-weight: 500; }
	.title:focus { box-shadow: none; border-bottom-color: var(--line-color); }
	.caption { display: block; width: 100%; min-height: 0; margin: .6rem 0 0; padding: .55rem .75rem; border: 1px solid var(--line); border-radius: 12px; background: var(--field-color); resize: vertical; }

	/* media */
	.drop { position: relative; display: flex; flex-direction: column; align-items: center; gap: .25rem; padding: 2.1rem 1rem; margin: 0;
		border: 1.5px dashed var(--line-color); border-radius: 14px; cursor: pointer; text-align: center; font-weight: normal; background: var(--field-color);
		transition: border-color .15s, background .15s; }
	.drop:hover, .drop.dragging { border-color: var(--link-color); background: color-mix(in srgb, var(--link-color) 6%, var(--field-color)); }
	.drop input { position: absolute; width: 1px; height: 1px; opacity: 0; }
	.drop:focus-within { outline: 3px solid var(--focus-color); outline-offset: 2px; }
	.dropicon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: var(--track); color: var(--ink); margin-bottom: .3rem; }
	.dropicon svg { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
	.drop .sub { color: var(--muted); font-size: 90%; }
	.preview { position: relative; border-radius: 14px; overflow: hidden; background: #000; display: grid; place-items: center; }
	.preview img, .preview video { max-width: 100%; max-height: 420px; display: block; }
	.replace { position: absolute; top: .6rem; right: .6rem; border: 0; border-radius: 99px; padding: .3rem .85rem; font-weight: 600; color: #fff;
		background: rgba(0, 0, 0, .55); backdrop-filter: blur(6px); }
	.replace:hover { background: rgba(0, 0, 0, .75); }
	.progress { position: absolute; left: 0; right: 0; bottom: 0; height: 2rem; background: rgba(0, 0, 0, .55); }
	.progress span { position: absolute; inset: 0 auto 0 0; background: var(--link-color); opacity: .75; transition: width .2s; }
	.progress em { position: relative; color: #fff; font-style: normal; font-size: 85%; line-height: 2rem; padding-left: .7rem; }

	/* when & who */
	.details { margin-top: .9rem; border-top: 1px solid var(--line); }
	.drow { display: grid; gap: .45rem; padding: .75rem 0; }
	.drow + .drow { border-top: 1px solid var(--line); }
	.dlab { display: flex; align-items: center; gap: .45rem; font-weight: 600; font-size: 93%; }
	.dlab svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
	.opt { font-weight: 400; color: var(--muted); font-size: 90%; }
	.whenfields { min-width: 0; }
	.whenfields :global(.datefield .dnote) { margin-top: .35rem; }
	.whenfields input, .whenfields :global(input), .whenfields :global(select) { border-radius: 9px; }
	.exact { display: flex; gap: .4rem; align-items: center; flex-wrap: wrap; }
	.exact input { width: auto; padding: .4rem .6rem; border: 1px solid var(--line-color); border-radius: 9px; background: var(--field-color); color: var(--ink); font: inherit; color-scheme: light dark; }
	.exact input[type='date'] { min-width: 10.5rem; }
	.words { max-width: 30rem; }
	.note { font-size: 84%; color: var(--muted); margin-top: .35rem; }
	.people { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
	.person { display: inline-flex; align-items: center; gap: .4rem; padding: .18rem .3rem .18rem .2rem; border-radius: 99px; background: var(--track); font-size: 90%; max-width: 100%; }
	.person:not(:has(.unx)) { padding-right: .7rem; }
	.pname { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.unx { display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--muted); }
	.unx:hover { background: var(--card); color: var(--ink); }
	.unx svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
	.addtag { flex: 0 1 11rem; min-width: 8rem; }
	.addtag :global(input[type='search']) { padding: .25rem .8rem; border: 1px dashed var(--line-color); border-radius: 99px; background: transparent; font-size: 90%; }
	.addtag :global(input[type='search']:focus) { border-style: solid; background: var(--field-color); }
	.addtag :global(ul) { min-width: 15rem; border-radius: 12px; box-shadow: 0 10px 28px var(--person-box-shadow-2); padding: .25rem; }
	.addtag :global(li button) { border-radius: 8px; }

	/* footer */
	.error { margin-top: .4rem; }
	.foot { display: flex; align-items: center; justify-content: space-between; gap: .6rem; flex-wrap: wrap; padding-top: .8rem; border-top: 1px solid var(--line); }
	.who { display: inline-flex; align-items: center; gap: .35rem; color: var(--muted); font-size: 84%; }
	.who svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linejoin: round; }
	.btns { display: flex; gap: .4rem; margin-left: auto; }
	.btns button { border-radius: 99px; padding: .45rem 1.15rem; font-weight: 600; }
	.ghost { background: transparent; border-color: transparent; color: var(--ink); }
	.ghost:hover { background: var(--track); }
	.ghost.tiny { padding: .2rem .6rem; font-size: 85%; border-radius: 99px; color: var(--muted); }
	.go { min-width: 6rem; }

	@media (max-width: 480px) {
		.composer.open { padding: .85rem; }
		.seg.kinds { display: flex; }
		.seg.kinds button { flex: 1; padding: .35rem .5rem; }
		.seg.small { display: flex; }
		.seg.small button { flex: 1; padding: .25rem .4rem; }
		.btns { width: 100%; }
		.btns button { flex: 1; }
	}
</style>
