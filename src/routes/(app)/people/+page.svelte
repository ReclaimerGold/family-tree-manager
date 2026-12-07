<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { EDITOR_SHOWS, SHOWS, SORTS, ageText, fullName, initials, lifespan, nameParts, type ShowKey, type SortKey } from '#lib/people-format.ts';

	let { data } = $props();
	const canEdit = $derived(page.data.user?.canEdit);

	let q = $state('');
	$effect(() => {
		q = data.q;
	});

	/** Build a /people URL, changing some parameters and resetting the page. */
	function url(changes: { q?: string; sort?: SortKey; show?: ShowKey; page?: number }) {
		const next = { q: data.q, sort: data.sort, show: data.show, page: 1, ...changes };
		const sp = new URLSearchParams();
		if (next.q) sp.set('q', next.q);
		if (next.sort !== 'name') sp.set('sort', next.sort);
		if (next.show !== 'all') sp.set('show', next.show);
		if (next.page > 1) sp.set('page', String(next.page));
		const s = sp.toString();
		return `/people${s ? `?${s}` : ''}`;
	}
	const go = (changes: Parameters<typeof url>[0]) => goto(url(changes), { reset: false });

	let timer: ReturnType<typeof setTimeout>;
	function onsearch() {
		clearTimeout(timer);
		timer = setTimeout(() => go({ q: q.trim() }), 250);
	}

</script>

<svelte:head><title>People · Family Tree</title></svelte:head>

<div class="row spread" style="margin-bottom: .75rem">
	<h1 style="margin: 0">People</h1>
	{#if canEdit}<a class="btn primary addperson" href="/people/new">+ Add person</a>{/if}
</div>

<form class="toolbar" method="GET" onsubmit={(e) => { e.preventDefault(); clearTimeout(timer); go({ q: q.trim() }); }}>
	<input type="search" name="q" bind:value={q} oninput={onsearch} placeholder="Search by name…" aria-label="Search people" />
	<label class="sortpick">
		<span class="muted">Sort</span>
		<select aria-label="Sort by" value={data.sort} onchange={(e) => go({ sort: e.currentTarget.value as SortKey })}>
			{#each Object.entries(SORTS) as [key, label]}<option value={key}>{label}</option>{/each}
		</select>
	</label>
</form>

<div class="chips" role="group" aria-label="Show">
	{#each Object.entries(SHOWS).filter(([key]) => canEdit || !EDITOR_SHOWS.has(key)) as [key, label]}
		<a class="chipbtn" class:on={data.show === key} aria-current={data.show === key ? 'true' : undefined} href={url({ show: key as ShowKey })} data-sveltekit-reset="false">{label}</a>
	{/each}
	<span class="muted" style="margin-left: auto">{data.total.toLocaleString()} {data.total === 1 ? 'person' : 'people'}{data.q ? ` matching “${data.q}”` : ''}</span>
</div>

{#if data.rows.length}
	<div class="tiles">
		{#each data.rows as p (p.id)}
			{@const age = ageText(p)}
			{@const life = lifespan(p)}
			{@const n = nameParts(p)}
			<div class="tile" class:dead={!!p.deceased || p.death_year != null}>
				<div class="avatar sex-{p.sex}" aria-hidden="true">{#if p.photo}<img src={p.photo} alt="" />{:else}{initials(p)}{/if}</div>
				<div class="tilebody">
					<a class="name" href="/people/{p.id}" title={fullName(p)}>{n.given}{n.given && n.surname ? ' ' : ''}<span class="sn">{[n.surname, n.suffix].filter(Boolean).join(' ')}</span></a>
					<div class="meta">{[life, age].filter(Boolean).join(' · ') || 'Dates unknown'}</div>
					{#if data.dateIssues[p.id]?.length}
						{#each data.dateIssues[p.id] as issue (issue)}<div class="issue">{issue}</div>{/each}
						<a class="fixlink" href="/people/{p.id}/edit">Fix dates →</a>
					{:else if p.birth_place}<div class="meta">Born in {p.birth_place}</div>{/if}
					{#if p.occupation}<div class="meta">{p.occupation}</div>{/if}
					{#if data.relations[p.id] || p.memories}
						<div class="badges">
							{#if data.relations[p.id]}<span class="badge rel" class:self={data.relations[p.id] === 'You'}>{data.relations[p.id]}</span>{/if}
							{#if p.memories}<span class="badge">{p.memories} {p.memories === 1 ? 'memory' : 'memories'}</span>{/if}
						</div>
					{/if}
				</div>
				<a class="treelink" href="/?at={p.id}" title="Show in the family tree" aria-label="Show {fullName(p)} in the family tree">
					<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 2v4M3 14v-4h10v4M8 6v4" /><circle cx="8" cy="2.5" r="1.5" /><circle cx="3" cy="13" r="1.5" /><circle cx="13" cy="13" r="1.5" /></svg>
				</a>
			</div>
		{/each}
	</div>
{:else}
	<div class="card" style="text-align: center; padding: 2rem">
		<p style="margin-top: 0"><strong>No one found.</strong></p>
		<p class="muted">{data.q || data.show !== 'all' ? 'Try a different search or filter.' : 'The tree is empty so far.'}</p>
		{#if data.q || data.show !== 'all'}<a class="btn" href="/people">Clear search and filters</a>{/if}
	</div>
{/if}

{#if data.pages > 1}
	<nav class="row spread" style="margin-top: 1rem" aria-label="Pages">
		{#if data.page > 1}<a class="btn small" href={url({ page: data.page - 1 })}>← Previous</a>{:else}<span></span>{/if}
		<span class="muted">Page {data.page} of {data.pages}</span>
		{#if data.page < data.pages}<a class="btn small" href={url({ page: data.page + 1 })}>Next →</a>{:else}<span></span>{/if}
	</nav>
{/if}

<style>
	.issue { font-size: 88%; color: #9a6a1f; margin-top: .15rem; }
	.fixlink { position: relative; z-index: 1; display: inline-block; margin-top: .3rem; font-size: 88%; font-weight: 600; }
</style>
