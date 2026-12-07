<script lang="ts" module>
	export interface MemoryCardData {
		id: number;
		kind: 'story' | 'photo' | 'video';
		title: string;
		doc: import('./richtext.ts').RichNode | null;
		html: string;
		caption: string;
		happened: string;
		happenedMode?: import('./memory-when.ts').WhenMode;
		happenedTime?: string;
		createdAt: string;
		updatedAt: string;
		media: { url: string; kind: 'image' | 'video'; width: number | null; height: number | null } | null;
		author: { id: number | null; name: string; personId: number | null; photo?: string | null };
		/** e.g. "Timothy’s son", worked out on the server. */
		authorRelation?: string;
		people: import('./people-format.ts').PersonSummary[];
		mine: boolean;
		canDelete: boolean;
	}

	const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
	/** "3 days ago", "last month"… (database times are UTC). */
	export function ago(sqlTime: string, now = Date.now()): string {
		const t = Date.parse(sqlTime.replace(' ', 'T') + 'Z');
		if (!Number.isFinite(t) || !rtf) return sqlTime;
		const s = Math.round((t - now) / 1000);
		const steps: [number, Intl.RelativeTimeFormatUnit][] = [
			[60, 'second'],
			[3600, 'minute'],
			[86400, 'hour'],
			[86400 * 7, 'day'],
			[86400 * 30, 'week'],
			[86400 * 365, 'month'],
			[Infinity, 'year']
		];
		const div: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 86400 * 7, month: 86400 * 30, year: 86400 * 365 };
		for (const [limit, unit] of steps) if (Math.abs(s) < limit) return Math.abs(s) < 45 && unit === 'second' ? 'just now' : rtf.format(Math.round(s / div[unit]), unit);
		return sqlTime;
	}
</script>

<script lang="ts">
	import { enhance } from '$app/forms';
	import MemoryComposer from './MemoryComposer.svelte';
	import { fullName, initials, type PersonSummary } from './people-format.ts';
	import { whenText } from './memory-when.ts';

	let {
		m,
		about,
		showAbout = false,
		me = null
	}: {
		m: MemoryCardData;
		/** The person whose page this is (to leave them out of "also about"). */
		about?: PersonSummary | null;
		/** Show who the memory is about (on the family-wide feed). */
		showAbout?: boolean;
		me?: { given: string; surname: string; photo?: string | null } | null;
	} = $props();

	let editing = $state(false);
	let expanded = $state(false);
	let menu = $state(false);
	let lightbox: HTMLDialogElement | undefined = $state();

	const long = $derived(m.kind === 'story' && m.html.length > 1400);
	const others = $derived(m.people.filter((p) => p.id !== about?.id));
	const KIND = { story: 'Story', photo: 'Photo', video: 'Video' } as const;
	const authorParts = $derived(m.author.name.split(' '));
	// when it happened, as the sharer gave it (the time it was posted is shown separately as "Shared …")
	const when = $derived(whenText({ mode: m.happenedMode ?? 'text', happened: m.happened, time: m.happenedTime ?? '' }));
</script>

<article class="memory" id="memory-{m.id}">
	{#if editing && about}
		<MemoryComposer {about} {me} memory={m} oncancel={() => (editing = false)} ondone={() => (editing = false)} />
	{:else}
		<header>
			<div class="av" aria-hidden="true">{#if m.author.photo}<img src={m.author.photo} alt="" />{:else}{initials({ given: authorParts[0] ?? '', surname: authorParts.at(-1) ?? '' })}{/if}</div>
			<div class="by">
				<div>
					{#if m.author.personId}<a class="name" href="/people/{m.author.personId}">{m.author.name}</a>{:else}<strong>{m.author.name}</strong>{/if}
					{#if m.authorRelation}<span class="muted"> · {m.authorRelation}</span>{/if}
				</div>
				<div class="muted small">
					{KIND[m.kind]} · Shared <time datetime={m.createdAt.replace(' ', 'T') + 'Z'} title={m.createdAt + ' UTC'}>{ago(m.createdAt)}</time>
					{#if m.updatedAt !== m.createdAt}<span title="Edited {ago(m.updatedAt)}"> · edited</span>{/if}
				</div>
			</div>
			{#if m.mine || m.canDelete}
				<div class="more">
					<button type="button" class="link" aria-label="Options" aria-expanded={menu} onclick={() => (menu = !menu)}>•••</button>
					{#if menu}
						<div class="menu">
							{#if m.mine && about}<button type="button" onclick={() => ((editing = true), (menu = false))}>Edit</button>{/if}
							<form
								method="POST"
								action="?/deleteMemory"
								use:enhance={({ cancel }) => {
									if (!confirm(m.mine ? 'Delete this memory? This can’t be undone.' : `Remove this memory shared by ${m.author.name}?`)) cancel();
									menu = false;
								}}
							>
								<input type="hidden" name="id" value={m.id} />
								<button class="dangerlink">Delete</button>
							</form>
						</div>
					{/if}
				</div>
			{/if}
		</header>

		{#if showAbout}
			<div class="about small">
				About
				{#each m.people as p, i (p.id)}{i ? (i === m.people.length - 1 ? ' and ' : ', ') : ' '}<a href="/people/{p.id}">{fullName(p)}</a>{/each}
			</div>
		{/if}

		{#if when}
			<div class="happened" title="When this happened">
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></svg>
				<span class="sr">Happened: </span>{when}
			</div>
		{/if}

		{#if m.title}<h3>{m.title}</h3>{/if}

		{#if m.kind === 'story'}
			<div class="story prose" class:clamped={long && !expanded}>{@html m.html}</div>
			{#if long}<button type="button" class="link" onclick={() => (expanded = !expanded)}>{expanded ? 'Show less' : 'Read more'}</button>{/if}
		{:else if m.media?.kind === 'image'}
			<button type="button" class="photo" onclick={() => lightbox?.showModal()} aria-label="View photo full size">
				<img src={m.media.url} alt={m.caption || `Photo shared by ${m.author.name}`} loading="lazy" width={m.media.width} height={m.media.height} />
			</button>
			<dialog bind:this={lightbox} class="lightbox" onclick={(e) => e.target === lightbox && lightbox?.close()}>
				<img src={m.media.url} alt={m.caption || 'Photo'} />
				{#if m.caption}<p>{m.caption}</p>{/if}
				<button type="button" class="close" aria-label="Close" onclick={() => lightbox?.close()}>✕</button>
			</dialog>
		{:else if m.media?.kind === 'video'}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video class="video" src="{m.media.url}#t=0.1" controls playsinline preload="metadata"></video>
		{:else}
			<p class="muted">This {m.kind} is no longer available.</p>
		{/if}

		{#if m.caption && m.kind !== 'story'}<p class="caption">{m.caption}</p>{/if}

		{#if others.length && !showAbout}
			<div class="also small">
				<span class="muted">Also about</span>
				{#each others as p (p.id)}<a class="tag" href="/people/{p.id}">{fullName(p)}</a>{/each}
			</div>
		{/if}
	{/if}
</article>

<style>
	.memory { background: var(--card); border: 1px solid var(--line-color); border-radius: 14px; padding: .9rem 1rem; box-shadow: 0 1px 3px var(--person-box-shadow-1); scroll-margin-top: 5rem; }
	.memory:target { box-shadow: 0 0 0 3px var(--focus-color); }
	header { display: flex; gap: .65rem; align-items: center; }
	.av { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--person-box-color); color: var(--body-color); font-weight: 700; }
	.by { flex: 1; min-width: 0; }
	.name { font-weight: 700; color: var(--ink); }
	.small { font-size: 85%; }
	.av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
	.happened { display: inline-flex; align-items: center; gap: .4rem; margin-top: .65rem; padding: .2rem .7rem .2rem .55rem; border-radius: 99px;
		background: color-mix(in srgb, var(--ink) 8%, transparent); font-weight: 600; font-size: 90%; }
	.happened svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; color: var(--muted); }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	.more { position: relative; }
	.more > .link { font-size: 120%; letter-spacing: .1em; padding: .1rem .4rem; text-decoration: none; color: var(--muted); }
	.menu { position: absolute; right: 0; top: 100%; z-index: 5; background: var(--card); border: 1px solid var(--line-color); border-radius: 10px; padding: .25rem; min-width: 8rem;
		box-shadow: 0 10px 30px var(--person-box-shadow-2); }
	.menu button { display: block; width: 100%; text-align: left; background: none; border: 0; border-radius: 6px; padding: .35rem .6rem; color: var(--ink); }
	.menu button:hover { background: var(--box-color); }
	.menu .dangerlink { color: var(--danger); }
	.about { margin-top: .5rem; color: var(--muted); }
	h3 { margin: .7rem 0 .2rem; font-size: 120%; }
	.story { margin-top: .5rem; overflow-wrap: anywhere; }
	.story.clamped { max-height: 22rem; overflow: hidden; -webkit-mask-image: linear-gradient(#000 75%, transparent); mask-image: linear-gradient(#000 75%, transparent); }
	.photo { display: block; width: calc(100% + 2rem); margin: .7rem -1rem 0; padding: 0; border: 0; border-radius: 0; background: #000; cursor: zoom-in; }
	.photo img { display: block; width: 100%; height: auto; max-height: 70vh; object-fit: contain; }
	.video { display: block; width: calc(100% + 2rem); margin: .7rem -1rem 0; max-height: 70vh; background: #000; }
	.caption { margin: .6rem 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
	.also { margin-top: .6rem; display: flex; flex-wrap: wrap; gap: .3rem; align-items: center; }
	.tag { padding: .1rem .55rem; border-radius: 99px; background: var(--box-color); color: var(--ink); }
	.lightbox { max-width: 96vw; max-height: 96vh; padding: 0; border: 0; border-radius: 10px; background: #111; color: #eee; }
	.lightbox::backdrop { background: rgba(0, 0, 0, .85); }
	.lightbox img { display: block; max-width: 96vw; max-height: 86vh; }
	.lightbox p { margin: 0; padding: .6rem .9rem; white-space: pre-wrap; }
	.lightbox .close { position: absolute; top: .4rem; right: .4rem; border-radius: 99px; width: 2rem; height: 2rem; padding: 0; background: rgba(0, 0, 0, .6); color: #fff; border: 0; }
</style>
