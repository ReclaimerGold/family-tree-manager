<script lang="ts">
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import FamilyMap, { type Emphasis, type NavDir } from '#lib/FamilyMap.svelte';
	import MapSearch from '#lib/MapSearch.svelte';
	import { buildKin, coupleStatus, immediateFamily, linkOf, pathEdges, phrase, relate, type Edge, type Relation } from '#lib/kinship.ts';
	import { CHILD_TAG, PARENT_TAG } from '#lib/links.ts';
	import { STATUS_TAG } from '#lib/couples.ts';
	import { formatDate } from '#lib/dates.ts';
	import { fullName, initials, lifespan, nameParts, type PersonSummary } from '#lib/people-format.ts';
	import { BOX_W, layoutForest, layoutTree, type AncestorNode, type DescendantNode, type Layout } from '#lib/tree-layout.ts';

	let { data } = $props();
	const user = $derived(page.data.user);

	let selected = $state<number | null>(null);
	let hovered = $state<number | null>(null);
	let family = $state<number | null>(null);
	let showPath = $state(false);
	let familiesOpen = $state(false);
	let map: FamilyMap | undefined = $state();

	$effect(() => {
		family = data.family;
	});

	// ----- what the map draws -----
	const emptyLayout: Layout = { boxes: [], lines: [], groups: [], minX: 0, minY: 0, width: 1, height: 1 };
	const layout = $derived.by<Layout>(() => {
		if (data.mode === 'whole' && data.forest) return layoutForest(data.forest.roots);
		if (data.mode === 'focus' && data.map) return layoutTree(data.map.ancestors, data.map.descendants);
		return emptyLayout;
	});

	// ----- everyone we know about, and how they're related -----
	const people = $derived.by(() => {
		const m = new Map<number, PersonSummary>();
		for (const p of data.everyone ?? []) m.set(p.id, p);
		for (const b of layout.boxes) m.set(b.person.id, b.person);
		return m;
	});
	const peopleList = $derived([...people.values()]);
	const kin = $derived(buildKin(data.families));
	const sexOf = (id: number) => people.get(id)?.sex ?? 'U';

	// Who "you" are: the account's own person, or someone picked on this device.
	let localMe = $state<number | null>(null);
	$effect(() => {
		const v = Number(localStorage.getItem('ft-me'));
		localMe = Number.isInteger(v) && v > 0 ? v : null;
	});
	const me = $derived(data.me ?? (localMe != null && people.has(localMe) ? localMe : null));
	function setMe(id: number | null) {
		localMe = id;
		if (id == null) localStorage.removeItem('ft-me');
		else localStorage.setItem('ft-me', String(id));
	}

	const relCache = new Map<string, Relation | null>();
	function relationTo(id: number): Relation | null {
		if (me == null) return null;
		const key = `${me}:${id}:${data.families.length}`;
		if (!relCache.has(key)) relCache.set(key, relate(kin, me, id, sexOf));
		return relCache.get(key)!;
	}
	const relText = (id: number) => {
		const r = relationTo(id);
		return r && r.kind !== 'distant' ? phrase(r, 'your', false) : '';
	};

	const sel = $derived(selected != null ? (people.get(selected) ?? null) : null);
	const selRel = $derived(sel ? relationTo(sel.id) : null);
	const selFam = $derived(sel ? immediateFamily(kin, sel.id) : null);
	$effect(() => {
		void selected;
		showPath = false;
	});

	// Light up the selected (or hovered) person's closest family, or the whole path between you and them.
	const emphasis = $derived.by<Emphasis | null>(() => {
		if (showPath && selRel && selRel.path.length > 1) return { people: new Set(selRel.path), edges: pathEdges(kin, selRel.path), dim: true };
		const id = hovered ?? selected;
		if (id == null) return null;
		const f = immediateFamily(kin, id);
		const edges: Edge[] = [
			...f.parents.map((p): Edge => [p, id, 'child']),
			...f.children.map((c): Edge => [id, c, 'child']),
			...f.partners.map((s): Edge => [id, s, 'partner'])
		];
		return { people: new Set([id, ...f.parents, ...f.children, ...f.partners]), edges };
	});

	/** Arrow keys on a person: up to a parent, down to a child, sideways to the nearest person in the row. */
	function navigate(id: number, dir: NavDir): number | null {
		const here = layout.boxes.find((b) => b.person.id === id && b.role !== 'ghost') ?? layout.boxes.find((b) => b.person.id === id);
		if (!here) return null;
		const onMap = (ids: number[]) => layout.boxes.filter((b) => ids.includes(b.person.id) && b.role !== 'ghost');
		const nearest = (bs: typeof layout.boxes) => bs.sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x))[0]?.person.id ?? null;
		if (dir === 'up') return nearest(onMap(get(kin.parents, id)));
		if (dir === 'down') return nearest(onMap(get(kin.children, id)));
		const row = layout.boxes.filter((b) => Math.abs(b.y - here.y) < 2 && b !== here && (dir === 'left' ? b.x < here.x : b.x > here.x));
		row.sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x));
		return row[0] && Math.abs(row[0].x - here.x) < BOX_W * 6 ? row[0].person.id : null;
	}
	const get = (m: Map<number, number[]>, id: number) => m.get(id) ?? [];

	// ----- navigation -----
	const focusUrl = (id: number) => `/?focus=${id}`;
	const depthUrl = (id: number, up: number, down: number) => `/?${new URLSearchParams({ focus: String(id), up: String(up), down: String(down) })}`;
	const centreFocus = (id: number) => {
		selected = null;
		return goto(depthUrl(id, data.up, data.down), { reset: false });
	};
	const setDepth = (up: number, down: number) =>
		data.focus && goto(depthUrl(data.focus.id, Math.min(6, Math.max(0, up)), Math.min(6, Math.max(0, down))), { reset: false });

	function jumpTo(p: { id: number }) {
		if (data.mode === 'focus' && !layout.boxes.some((b) => b.person.id === p.id)) return goto(`/?at=${p.id}`);
		if (map?.reveal(p.id) && data.mode === 'whole') replaceState(`/?at=${p.id}`, {});
	}
	function onmapcenter(id: number) {
		if (data.mode === 'focus') centreFocus(id);
		else jumpTo({ id });
	}

	// Keep the address bar in step with the chosen family, so it can be bookmarked or shared.
	let lastFamily: number | null | undefined;
	$effect(() => {
		const f = family;
		if (data.mode !== 'whole' || lastFamily === undefined) {
			lastFamily = f;
			return;
		}
		if (f !== lastFamily) {
			lastFamily = f;
			replaceState(f != null ? `/?family=${f}` : '/', {});
		}
	});

	const groups = $derived([...layout.groups].filter((g) => g.count >= 2).sort((a, b) => b.count - a.count));
	const currentGroup = $derived(family != null ? layout.groups.find((g) => g.id === family) : undefined);
	function chooseFamily(id: number | null) {
		familiesOpen = false;
		if (id == null) map?.showAll();
		else map?.showFamily(id);
	}

	// ----- memories on the info card -----
	interface MemoryPreview {
		id: number;
		kind: 'story' | 'photo' | 'video';
		title: string;
		caption: string;
		html: string;
		media: { url: string; kind: 'image' | 'video' } | null;
		author: { name: string };
	}
	let memories = $state<{ id: number; items: MemoryPreview[] } | null>(null);
	$effect(() => {
		const id = selected;
		const n = id != null ? (data.counts[id] ?? 0) : 0;
		if (id == null || !n) {
			memories = null;
			return;
		}
		const ctl = new AbortController();
		fetch(`/api/memories?person=${id}&limit=3`, { signal: ctl.signal })
			.then((r) => (r.ok ? r.json() : []))
			.then((items: MemoryPreview[]) => (memories = { id, items }))
			.catch(() => {});
		return () => ctl.abort();
	});
	// Life events for the info card (birth and death are already in its header).
	type Moment = { label: string; date: string; place: string; detail: string; kind: string; other?: { id: number; name: string } };
	let life = $state<{ id: number; moments: Moment[]; photos: number } | null>(null);
	$effect(() => {
		const id = selected;
		if (id == null) return;
		const ctl = new AbortController();
		fetch(`/api/people/${id}/life`, { signal: ctl.signal })
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => d && (life = { id, moments: d.moments.filter((m: Moment) => m.kind !== 'birth' && m.kind !== 'death'), photos: d.photos }))
			.catch(() => {});
		return () => ctl.abort();
	});

	const previewText = (m: MemoryPreview) => m.title || m.caption || m.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

	// A faded stand-in tree for an empty database, so the page still shows what it is for.
	const ph = (id: number, given: string, sex: 'M' | 'F'): PersonSummary => ({ id, given, surname: '', suffix: '', sex, birth_date: null, birth_year: null, death_date: null, death_year: null, deceased: 0 });
	const phUp: AncestorNode = {
		person: ph(0, 'You', 'M'),
		parents: [
			{ person: ph(-1, 'Father', 'M'), parents: [{ person: ph(-3, 'Grandfather', 'M'), parents: [] }, { person: ph(-4, 'Grandmother', 'F'), parents: [] }] },
			{ person: ph(-2, 'Mother', 'F'), parents: [{ person: ph(-5, 'Grandfather', 'M'), parents: [] }, { person: ph(-6, 'Grandmother', 'F'), parents: [] }] }
		]
	};
	const phDown: DescendantNode = {
		person: ph(0, 'You', 'M'),
		spouses: [ph(-7, 'Partner', 'F')],
		children: [{ person: ph(-8, 'Child', 'F'), spouses: [], children: [] }, { person: ph(-9, 'Child', 'M'), spouses: [], children: [] }]
	};
	const phLayout = layoutTree(phUp, phDown);
</script>

<svelte:head><title>{data.focus ? `${fullName(data.focus)} · ` : currentGroup ? `${currentGroup.label} · ` : ''}Family Tree</title></svelte:head>

{#snippet chips(label: string, ids: number[], tagOf: (id: number) => string = () => '')}
	{#if ids.length}
		<div class="famrow">
			<span class="famlabel">{label}</span>
			<span class="famchips">
				{#each ids.slice(0, 8) as id (id)}
					{@const p = people.get(id)}
					{#if p}
						<button type="button" class="pchip sex-{p.sex}" onclick={() => jumpTo({ id })} title={lifespan(p)}>
							{nameParts(p).given.split(' ')[0] || fullName(p)}{#if tagOf(id)}<small class="ctag">{tagOf(id)}</small>{/if}
						</button>
					{/if}
				{/each}
				{#if ids.length > 8}<span class="muted">+{ids.length - 8}</span>{/if}
			</span>
		</div>
	{/if}
{/snippet}

<div class="stage" class:has-panel={!!sel}>
	{#if data.mode !== 'empty'}
		<FamilyMap
			bind:this={map}
			{layout}
			view={data.mode === 'whole' ? 'whole' : 'focus'}
			startAt={data.at}
			bind:selected
			bind:hovered
			bind:family
			{emphasis}
			{me}
			counts={data.counts}
			describe={(id) => {
				const t = relText(id);
				return t ? `, ${t}` : '';
			}}
			{navigate}
			oncenter={onmapcenter}
		/>

		<div class="float tl">
			<div class="maptitle">
				{#if data.mode === 'whole'}
					<div class="crumbs">
						{#if currentGroup}
							<button type="button" class="link" onclick={() => chooseFamily(null)}>All families</button>
							<span class="muted">›</span>
						{/if}
						<button type="button" class="famsel" aria-expanded={familiesOpen} onclick={() => (familiesOpen = !familiesOpen)}>
							{currentGroup ? currentGroup.label : 'All families'}
							<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
						</button>
					</div>
					<span class="muted small">
						{#if currentGroup}{currentGroup.count} people{:else}{data.stats.people.toLocaleString()} people · {groups.length} family branches{/if}
					</span>
				{:else if data.focus}
					<div class="crumbs">
						<a class="link" href="/?at={data.focus.id}">All families</a>
						<span class="muted">›</span>
						<strong>{fullName(data.focus)}</strong>
					</div>
					<span class="muted small">ancestors &amp; descendants</span>
				{/if}
			</div>
			{#if familiesOpen}
				<ul class="famlist" role="list">
					<li><button type="button" class:on={family == null} onclick={() => chooseFamily(null)}><span>All families</span><small>{data.stats.people}</small></button></li>
					{#each groups as g (g.id)}
						<li><button type="button" class:on={family === g.id} onclick={() => chooseFamily(g.id)}><span>{g.label}</span><small>{g.count}</small></button></li>
					{/each}
				</ul>
			{/if}
			<MapSearch people={peopleList} hint={relText} placeholder="Search for anyone…" onpick={jumpTo} />
			{#if me == null && user?.canRead}
				<p class="mehint muted small">Tip: click yourself on the map and choose <em>“This is me”</em> to see how everyone is related to you.</p>
			{/if}
		</div>

		{#if data.mode === 'focus' && data.focus}
			<div class="float bl">
				<span class="stepper" title="Generations above the centre person">
					<span class="muted">Ancestors</span>
					<button type="button" aria-label="Fewer ancestor generations" disabled={data.up <= 0} onclick={() => setDepth(data.up - 1, data.down)}>−</button>
					<output>{data.up}</output>
					<button type="button" aria-label="More ancestor generations" disabled={data.up >= 6} onclick={() => setDepth(data.up + 1, data.down)}>+</button>
				</span>
				<span class="stepper" title="Generations below the centre person">
					<span class="muted">Descendants</span>
					<button type="button" aria-label="Fewer descendant generations" disabled={data.down <= 0} onclick={() => setDepth(data.up, data.down - 1)}>−</button>
					<output>{data.down}</output>
					<button type="button" aria-label="More descendant generations" disabled={data.down >= 6} onclick={() => setDepth(data.up, data.down + 1)}>+</button>
				</span>
			</div>
		{:else if data.hasSample && user?.canAdmin}
			<div class="float bl">
				<details class="sampleinfo">
					<summary class="muted" style="cursor: pointer">Sample data</summary>
					<div style="padding-top: .4rem; max-width: 330px">
						Test access levels by registering in a private window:
						<ul style="margin: .3rem 0; padding-left: 1.1rem">
							{#each data.sampleLogins as l (l.who)}<li>{l.who}, {l.dob}: {l.note}</li>{/each}
						</ul>
						<form method="POST" action="?/removeSample" onsubmit={(e) => { if (!confirm('Remove the sample family? Your own data is not affected.')) e.preventDefault(); }}>
							<button class="secondary small">Remove sample family</button>
						</form>
					</div>
				</details>
			</div>
		{/if}

		{#if sel && selFam}
			{@const n = nameParts(sel)}
			{@const count = data.counts[sel.id] ?? 0}
			<aside class="float panel" aria-label="About {fullName(sel)}">
				<button class="link close" type="button" aria-label="Close" onclick={() => (selected = null)}>✕</button>
				<div class="phead">
					<div class="pav sex-{sel.sex}" aria-hidden="true">{#if sel.photo}<img src={sel.photo} alt="" />{:else}{initials(sel)}{/if}</div>
					<div>
						<h2>{n.given} <span class="sn">{[n.surname, n.suffix].filter(Boolean).join(' ')}</span></h2>
						<div class="muted">
							{#if sel.birth_date || sel.death_date}
								{sel.birth_date ? `Born ${formatDate(sel.birth_date)}` : ''}{sel.birth_date && sel.death_date ? ' · ' : ''}{sel.death_date ? `Died ${formatDate(sel.death_date)}` : ''}
							{:else}
								{lifespan(sel) || 'Dates unknown'}
							{/if}
						</div>
					</div>
				</div>

				{#if me != null && sel.id === me}
					<div class="relbox you">This is you{#if data.me == null} <button type="button" class="link small" onclick={() => setMe(null)}>(not me)</button>{/if}</div>
				{:else if selRel}
					<div class="relbox">
						<span>{phrase(selRel)}</span>
						{#if selRel.path.length > 2}
							<button type="button" class="link small" aria-pressed={showPath} onclick={() => (showPath = !showPath)}>
								{showPath ? 'Hide' : 'Show how'}
							</button>
						{/if}
					</div>
					{#if showPath}
						<ol class="pathlist">
							{#each selRel.path as id, i (id)}
								{@const p = people.get(id)}
								{#if p}
									<li>
										<button type="button" class="link" onclick={() => map?.reveal(id, false)}>{i === 0 ? 'You' : fullName(p)}</button>
										{#if i > 0 && i < selRel.path.length - 1}<span class="muted">· {relText(id)}</span>{/if}
									</li>
								{/if}
							{/each}
						</ol>
					{/if}
				{:else if me != null}
					<div class="relbox none">No known connection to you yet</div>
				{/if}

				<div class="fam">
					{@render chips('Parents', selFam.parents, (id) => PARENT_TAG[linkOf(kin, id, sel.id)])}
					{@render chips(selFam.partners.length > 1 ? 'Partners' : 'Partner', selFam.partners, (id) => STATUS_TAG[coupleStatus(kin, sel.id, id)])}
					{@render chips('Children', selFam.children, (id) => CHILD_TAG[linkOf(kin, sel.id, id)])}
					{@render chips('Siblings', selFam.siblings)}
					{#if !selFam.parents.length && !selFam.partners.length && !selFam.children.length}
						<p class="muted small" style="margin: 0">No family recorded yet.</p>
					{/if}
				</div>

				{#if life && life.id === sel.id && life.moments.length}
					<div class="plife">
						<div class="row spread">
							<strong>Life</strong>
							{#if life.moments.length > 4}<a class="small" href="/people/{sel.id}#life-h">All {life.moments.length} events</a>{/if}
						</div>
						<ul>
							{#each life.moments.slice(0, 4) as m, i (i)}
								<li>
									<span class="muted">{formatDate(m.date) || '—'}</span>
									<span>{m.label}{#if m.other}{' '}<button type="button" class="link" onclick={() => map?.reveal(m.other!.id)}>{m.other.name}</button>{/if}{#if m.place}<span class="muted">{' · '}{m.place}</span>{/if}</span>
								</li>
							{/each}
						</ul>
					</div>
				{/if}

				<div class="pmem">
					<div class="row spread">
						<strong>Memories</strong>
						{#if count}<a class="small" href="/people/{sel.id}#memories">See all {count}</a>{/if}
					</div>
					{#if memories && memories.id === sel.id}
						<ul class="memprev">
							{#each memories.items as m (m.id)}
								<li>
									<a href="/people/{sel.id}#memory-{m.id}">
										{#if m.media?.kind === 'image'}<img src={m.media.url} alt="" loading="lazy" />
										{:else if m.media?.kind === 'video'}<span class="vthumb" aria-hidden="true">▶</span>
										{:else}<span class="sthumb" aria-hidden="true">❝</span>{/if}
										<span class="mtext">{previewText(m) || (m.kind === 'photo' ? 'Photo' : 'Video')}<small class="muted">{m.author.name}</small></span>
									</a>
								</li>
							{/each}
						</ul>
					{:else if !count}
						<p class="muted small" style="margin: .2rem 0 0">No memories of {n.given.split(' ')[0] || 'them'} yet.</p>
					{/if}
					{#if user?.canPost}
						<a class="btn small share" href="/people/{sel.id}?share=1#memories">+ Share a memory</a>
					{/if}
				</div>

				<div class="actions">
					<a class="btn primary" href="/people/{sel.id}">Open profile</a>
					{#if data.mode === 'whole'}
						<a class="btn" href={focusUrl(sel.id)}>Only {n.given.split(' ')[0] || 'their'}’s ancestors &amp; descendants</a>
					{:else if !data.focus || sel.id !== data.focus.id}
						<button type="button" onclick={() => centreFocus(sel.id)}>Centre the tree on {n.given.split(' ')[0] || 'them'}</button>
					{/if}
					<div class="row" style="gap: .4rem">
						{#if user?.canEdit}<a class="btn secondary small" href="/people/{sel.id}/edit">Edit details</a>{/if}
						<a class="btn secondary small" href="/print?person={sel.id}&scope=tree">Print this branch</a>
						{#if data.me == null && me !== sel.id}
							<button type="button" class="secondary small" onclick={() => setMe(sel.id)} title="Only on this device. Ask an administrator to link your account permanently.">This is me</button>
						{/if}
					</div>
				</div>
			</aside>
		{/if}
	{:else}
		<FamilyMap layout={phLayout} placeholder />
		<div class="float cta">
			<h1>Your family tree starts here</h1>
			<p class="muted" style="margin-top: 0">There's nobody in the tree yet.</p>
			{#if user?.canAdmin}
				<div class="row">
					<a class="btn primary" href="/import">Import a GEDCOM file</a>
					<form method="POST" action="?/loadSample"><button>Try the sample family</button></form>
				</div>
				{#if user?.canEdit}<p class="hint"><a href="/people/new">…or add people one at a time</a></p>{/if}
			{:else if user?.canEdit}
				<div class="row"><a class="btn primary" href="/people/new">Add the first person</a></div>
				<p class="hint">An administrator can also import a GEDCOM file.</p>
			{:else}
				<p class="hint">An administrator needs to import a GEDCOM file or add people.</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.maptitle { margin-bottom: .45rem; }
	.crumbs { display: flex; align-items: center; gap: .35rem; flex-wrap: wrap; font-weight: 700; }
	.famsel { display: inline-flex; align-items: center; gap: .3rem; padding: .15rem .5rem; font-weight: 700; font-size: 105%; border-radius: 8px; }
	.famsel svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
	.small { font-size: 85%; }
	.famlist { list-style: none; margin: 0 0 .5rem; padding: .25rem; max-height: 46vh; overflow: auto; border: 1px solid var(--line-color); border-radius: 10px; background: var(--card); }
	.famlist button { display: flex; justify-content: space-between; gap: 1rem; width: 100%; background: none; border: 0; border-radius: 7px; padding: .35rem .5rem; text-align: left; color: var(--ink); }
	.famlist button:hover, .famlist button.on { background: var(--box-color); }
	.famlist small { color: var(--muted); font-variant-numeric: tabular-nums; }
	.mehint { margin: .45rem 0 0; }

	.panel { width: 340px; max-height: calc(100% - 1.8rem); overflow: auto; }
	.phead { display: flex; gap: .75rem; align-items: center; padding-right: 1.2rem; }
	.phead h2 { font-weight: 500; line-height: 1.2; }
	.phead h2 .sn { font-weight: 700; }
	.pav { flex: none; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; color: var(--body-color); background: var(--person-box-color); }
	.pav.sex-M { background: #6b8fc7; }
	.pav img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
	.pav.sex-F { background: #d18aa5; }
	.relbox { margin: .7rem 0 .2rem; padding: .45rem .65rem; border-radius: 8px; background: color-mix(in srgb, var(--link-color) 9%, transparent);
		color: var(--link-color); font-weight: 700; display: flex; justify-content: space-between; gap: .5rem; align-items: baseline; }
	.relbox.you { background: color-mix(in srgb, var(--ok-color) 14%, transparent); color: var(--ok-color); }
	.relbox.none { background: var(--box-color); color: var(--muted); font-weight: 400; }
	.pathlist { margin: .3rem 0 .2rem; padding-left: 1.4rem; font-size: 90%; }
	.pathlist li { padding: .08rem 0; }
	.fam { margin: .7rem 0; display: grid; gap: .35rem; }
	.famrow { display: grid; grid-template-columns: 4.6rem 1fr; gap: .4rem; align-items: start; }
	.famlabel { color: var(--muted); font-size: 85%; padding-top: .2rem; }
	.famchips { display: flex; flex-wrap: wrap; gap: .3rem; }
	.pchip { padding: .15rem .55rem; font-size: 88%; border-radius: 99px; border-left: 4px solid var(--person-box-faded-color); }
	.pchip.sex-M { border-left-color: #6b8fc7; }
	.pchip.sex-F { border-left-color: #d18aa5; }
	.pmem { border-top: 1px solid var(--line); padding-top: .6rem; margin-bottom: .7rem; }
	.memprev { list-style: none; margin: .4rem 0; padding: 0; display: grid; gap: .35rem; }
	.memprev a { display: flex; gap: .55rem; align-items: center; color: var(--ink); text-decoration: none; padding: .2rem; border-radius: 8px; }
	.memprev a:hover { background: var(--box-color); }
	.memprev img, .vthumb, .sthumb { flex: none; width: 44px; height: 44px; border-radius: 6px; object-fit: cover; display: grid; place-items: center; background: var(--box-color); color: var(--muted); font-size: 20px; }
	.mtext { display: flex; flex-direction: column; min-width: 0; font-size: 90%; overflow: hidden; }
	.mtext { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
	.mtext small { display: block; }
	.share { margin-top: .2rem; }
	.ctag { margin-left: .3rem; font-size: .68rem; opacity: .75; font-weight: 400; }
	.plife { margin-top: .8rem; padding-top: .6rem; border-top: 1px solid var(--line); }
	.plife ul { list-style: none; margin: .3rem 0 0; padding: 0; font-size: .9rem; }
	.plife li { display: grid; grid-template-columns: 6.5rem 1fr; gap: .5rem; padding: .15rem 0; }
	.plife .link { font-size: inherit; padding: 0; }
</style>
