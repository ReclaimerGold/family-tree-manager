<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import MemoryCard from '#lib/MemoryCard.svelte';
	import PersonPicker from '#lib/PersonPicker.svelte';

	let { data } = $props();
	const canPost = $derived(page.data.user?.canPost);
	const KINDS = [[null, 'All'], ['story', 'Stories'], ['photo', 'Photos'], ['video', 'Videos']] as const;
	const href = (kind: string | null, before?: number | null) => {
		const sp = new URLSearchParams();
		if (kind) sp.set('kind', kind);
		if (before) sp.set('before', String(before));
		const s = sp.toString();
		return `/memories${s ? `?${s}` : ''}`;
	};
	const noun = $derived(data.kind === 'story' ? 'stories' : data.kind === 'photo' ? 'photos' : data.kind === 'video' ? 'videos' : 'memories');
</script>

<svelte:head><title>Memories · Family Tree</title></svelte:head>

<div class="wrap">
	<h1>Memories</h1>
	<p class="muted lead">Stories, photos and videos shared by the family, newest first.</p>

	{#if canPost}
		<div class="sharebox card">
			<strong>Share a memory</strong>
			<PersonPicker label="" placeholder="Who is it about? Start typing a name…" onpick={(p) => goto(`/people/${p.id}?share=1#memories`)} />
		</div>
	{/if}

	<div class="chips" role="group" aria-label="Show">
		{#each KINDS as [k, label] (label)}
			<a class="chipbtn" class:on={data.kind === k} aria-current={data.kind === k ? 'true' : undefined} href={href(k)}>{label}</a>
		{/each}
	</div>

	<div class="memories">
		<div class="feed">
			{#each data.memories as m (m.id)}
				<MemoryCard {m} showAbout />
			{:else}
				<div class="empty">
					{#if data.kind}
						<p>No {noun} have been shared yet.</p>
						<a class="btn small" href="/memories">Show everything</a>
					{:else}
						<p><strong>Nothing has been shared yet.</strong></p>
						<p class="muted">Pick someone above, or find them on the <a href="/">family tree</a>, and be the first to share a story or photo of them.</p>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	{#if data.paged || data.next}
		<nav class="row spread" style="margin-top: 1.2rem" aria-label="Pages">
			{#if data.paged}<a class="btn small" href={href(data.kind)}>← Newest</a>{:else}<span></span>{/if}
			{#if data.next}<a class="btn small" href={href(data.kind, data.next)}>Older →</a>{/if}
		</nav>
	{/if}
</div>

<style>
	.wrap { max-width: 680px; margin: 0 auto; }
	.lead { margin: -.3rem 0 1rem; }
	.sharebox { border-radius: 14px; margin-bottom: 1rem; display: grid; gap: .4rem; box-shadow: 0 1px 3px var(--person-box-shadow-1); }
	.memories { margin-top: .25rem; }
	.empty p { margin: .3rem 0; }
</style>
