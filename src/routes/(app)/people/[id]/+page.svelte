<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import MemoryCard from '#lib/MemoryCard.svelte';
	import MemoryComposer, { type MemoryKind } from '#lib/MemoryComposer.svelte';
	import RelativeForm from '#lib/RelativeForm.svelte';
	import ProfilePhoto from '#lib/ProfilePhoto.svelte';
	import { ageText, fullName, initials, lifespan, nameParts } from '#lib/people-format.ts';
	import { formatDate } from '#lib/dates.ts';
	import { ATTRIBUTES, heightText } from '#lib/facts.ts';
	import type { PersonSummary } from '#lib/people-format.ts';
	import { LINK_CHOICES, childWord, parentWord, type Link } from '#lib/links.ts';
	import { STATUS_CHOICES, hasMarriage, partnerWord, type CoupleStatus } from '#lib/couples.ts';

	let { data, form } = $props();
	const p = $derived(data.person);
	const canEdit = $derived(page.data.user?.canEdit);
	const canAdmin = $derived(page.data.user?.canAdmin);
	// Relationship editing is tucked away so the page reads cleanly; editors switch it on.
	let editing = $state(false);
	const age = $derived(ageText({ ...data.summary, birth_iso: p.birth_iso, death_iso: p.death_iso, birth_place: null, occupation: null }));
	const dead = $derived(!!p.deceased || p.death_year != null);
	const hasFamily = $derived(data.parentFamilies.length > 0 || data.partnerFamilies.length > 0 || data.siblings.length > 0);
	const otherPartner = (f: (typeof data.partnerFamilies)[number]) => (f.partner1_id === p.id ? f.partner2 : f.partner1);
	const canPost = $derived(page.data.user?.canPost);
	// editors can set anyone's picture; everyone can set their own
	const canPhoto = $derived(!!canEdit || (!!canPost && page.data.user?.personId === p.id));
	const me = $derived(page.data.user ? { given: page.data.user.given, surname: page.data.user.surname, photo: page.data.user.photo } : null);
	const n = $derived(nameParts(p));
	// "?share=1" (from the map) opens the composer straight away.
	const startOpen = $derived<MemoryKind | null>(
		page.url.searchParams.get('share') === 'photo' ? 'photo' : page.url.searchParams.get('share') ? 'story' : null
	);
	const MEM = { story: 0, photo: 0, video: 0 };
	const counts = $derived(data.memories.reduce((c, m) => ((c[m.kind] += 1), c), { ...MEM }));
	type Fam = (typeof data.parentFamilies)[number];
	/** How the child is related to partner 1 or 2 of a family. */
	const linkIn = (f: Fam, child: number, slot: 0 | 1): Link => f.rels[child]?.[slot] ?? 'birth';
	const firstName = (x: { given: string; surname: string }) => nameParts(x).given.split(' ')[0] || fullName(x);
	const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
	const parentsNow = $derived(
		data.parentFamilies.flatMap((f) => [f.partner1, f.partner2]).filter((x, i, all): x is NonNullable<typeof x> => !!x && all.findIndex((y) => y?.id === x.id) === i)
	);
	const PARENT_OPTION: Record<Link, string> = { birth: 'Birth parent', adopted: 'Adoptive parent', step: 'Step-parent', foster: 'Foster parent', guardian: 'Guardian' };
	const CHILD_OPTION: Record<Link, string> = { birth: 'Birth child', adopted: 'Adopted', step: 'Stepchild', foster: 'Foster child', guardian: 'Ward' };
	/** A note under a parents' card when they aren't (or are no longer) married. */
	const PARENTS_NOTE: Record<CoupleStatus, string> = { married: '', unknown: '', partners: 'Partners, not married', engaged: 'Engaged', separated: 'Separated', divorced: 'Divorced', former: 'No longer together' };
	const baseName = (f: string) => f.split(/[\\/]/).pop() ?? f;
	let allMoments = $state(false);
	const attrsIn = (g: string) => ATTRIBUTES.filter((a) => a.group === g && data.attributes[a.key]);
	const attrValue = (key: string) => (key === 'height' ? heightText(data.attributes[key]) : data.attributes[key]);
	const mem = (k: 'story' | 'photo' | 'video', one: string, many: string) => counts[k] && `${counts[k]} ${counts[k] === 1 ? one : many}`;
	const moments = $derived(allMoments ? data.life.moments : data.life.moments.slice(0, 12));
</script>

{#snippet linkEditor(familyId: number, childId: number, parentId: number, current: Link, labels: Record<Link, string>, aria: string)}
	<form method="POST" action="?/setLink" use:enhance class="linkform">
		<input type="hidden" name="family_id" value={familyId} />
		<input type="hidden" name="child_id" value={childId} />
		<input type="hidden" name="parent_id" value={parentId} />
		<select name="link" aria-label={aria} value={current} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			{#each LINK_CHOICES as c (c.value)}<option value={c.value}>{labels[c.value]}</option>{/each}
		</select>
	</form>
{/snippet}

{#snippet prow(person: PersonSummary, word: string, tag = '')}
	<a class="prow" href="/people/{person.id}">
		<span class="avatar sm sex-{person.sex}" class:dead={!!person.deceased || person.death_year != null} aria-hidden="true">{#if person.photo}<img src={person.photo} alt="" />{:else}{initials(nameParts(person))}{/if}</span>
		<span class="pbody">
			<span class="pname">{fullName(person)}</span>
			<span class="pmeta">{cap(word)}{#if lifespan(person)}{' · '}{lifespan(person)}{/if}</span>
		</span>
		{#if tag}<span class="ptag">{tag}</span>{/if}
	</a>
{/snippet}

<svelte:head><title>{fullName(p)} · Family Tree</title></svelte:head>

<div class="profile">
	<header class="hero card">
		<ProfilePhoto person={data.summary} canChange={canPhoto} {dead} />
		<div class="herobody">
			<h1>{n.given} <strong>{[n.surname, n.suffix].filter(Boolean).join(' ')}</strong>{#if p.nickname}<span class="nick"> “{p.nickname}”</span>{/if}</h1>
			<p class="herometa">
				{[lifespan(data.summary) || 'Dates unknown', age, p.birth_place].filter(Boolean).join(' · ')}
			</p>
			{#if data.viewerRelation}<span class="relpill" class:self={data.viewerRelation === 'You'}>{data.viewerRelation === 'You' ? 'This is you' : data.viewerRelation}</span>{/if}
		</div>
		<div class="heroactions">
			<a class="btn primary" href="/?at={p.id}">Show on the tree</a>
			{#if canPost}<a class="btn" href="?share=1#memories">Share a memory</a>{/if}
			{#if canEdit}<a class="btn" href="/people/{p.id}/edit">Edit details</a>{/if}
			<a class="btn" href="/print?person={p.id}&scope=person">Print</a>
		</div>
	</header>

	<aside class="side">
		<section class="card family" aria-labelledby="fam-h">
			<div class="sechead">
				<h2 id="fam-h">Family</h2>
				{#if canEdit}
					<button class="small" class:primary={editing} aria-pressed={editing} onclick={() => (editing = !editing)}>{editing ? 'Done' : 'Edit family'}</button>
				{/if}
			</div>
			{#if form?.error && !form?.kind}<div class="error" role="alert">{form.error}</div>{/if}

			{#if data.parentFamilies.length || editing}
				<h3>Parents</h3>
				{#each data.parentFamilies as f (f.id)}
					<div class="group">
						{#each [f.partner1, f.partner2] as parent, i (i)}
							{#if parent}
								{@const l = linkIn(f, p.id, i as 0 | 1)}
								{@render prow(parent, parentWord(l, parent.sex))}
								{#if editing}
									<div class="editrow">
										{@render linkEditor(f.id, p.id, parent.id, l, PARENT_OPTION, `How is ${firstName(parent)} related to ${firstName(p)}?`)}
										<form method="POST" action="?/removePartner" use:enhance>
											<input type="hidden" name="family_id" value={f.id} /><input type="hidden" name="person_id" value={parent.id} />
											<button class="link small danger-link" title="Remove {firstName(parent)} as a parent">Remove</button>
										</form>
									</div>
								{/if}
							{/if}
						{/each}
						{#if f.partner1 && f.partner2 && PARENTS_NOTE[f.status]}
							<p class="groupnote">{firstName(f.partner1)} and {firstName(f.partner2)}: {PARENTS_NOTE[f.status].toLowerCase()}</p>
						{/if}
					</div>
				{/each}
				{#if editing}<RelativeForm kind="parent" label="Add a parent" {form} parents={parentsNow} />{/if}
			{/if}

			{#if data.partnerFamilies.length || editing}
				<h3>{data.partnerFamilies.some((f) => f.children.length) ? 'Partners & children' : data.partnerFamilies.length > 1 ? 'Partners' : 'Partner'}</h3>
				{#each data.partnerFamilies as f (f.id)}
					{@const partner = otherPartner(f)}
					<div class="group">
						{#if partner}
							{@render prow(partner, partnerWord(f.status, partner.sex) + (hasMarriage(f.status) && f.marriage_date ? `, married ${formatDate(f.marriage_date)}` : ''))}
							{#if editing}
								<div class="editrow">
									<form method="POST" action="?/setStatus" use:enhance class="linkform">
										<input type="hidden" name="family_id" value={f.id} />
										<select name="status" aria-label={`What are ${firstName(p)} and ${firstName(partner)} to each other?`} value={f.status} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
											{#each STATUS_CHOICES as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
										</select>
									</form>
									<form method="POST" action="?/removePartner" use:enhance>
										<input type="hidden" name="family_id" value={f.id} /><input type="hidden" name="person_id" value={partner.id} />
										<button class="link small danger-link" title="Remove {firstName(partner)} as a partner">Remove</button>
									</form>
								</div>
							{/if}
						{:else if f.children.length}
							<p class="groupnote">Other parent not recorded</p>
						{/if}
						{#if f.children.length}
							<div class="kids">
								{#each f.children as c (c.id)}
									{@const l = linkIn(f, c.id, f.partner1_id === p.id ? 0 : 1)}
									{@render prow(c, childWord(l, c.sex))}
									{#if editing}
										<div class="editrow">
											{@render linkEditor(f.id, c.id, p.id, l, CHILD_OPTION, `How is ${firstName(c)} related to ${firstName(p)}?`)}
											<form method="POST" action="?/removeChild" use:enhance>
												<input type="hidden" name="family_id" value={f.id} /><input type="hidden" name="person_id" value={c.id} />
												<button class="link small danger-link" title="Remove {firstName(c)} as a child">Remove</button>
											</form>
										</div>
									{/if}
								{/each}
							</div>
						{/if}
					</div>
				{/each}
				{#if editing}
					<RelativeForm kind="spouse" label="Add a partner" {form} />
					<RelativeForm kind="child" label="Add a child" {form} partners={data.partnerFamilies.map(otherPartner).filter((x) => !!x)} />
				{/if}
			{/if}

			{#if data.siblings.length}
				<h3>Siblings</h3>
				<div class="group">
					{#each data.siblings as s (s.person.id)}{@render prow(s.person, s.word)}{/each}
				</div>
			{/if}

			{#if !hasFamily && !editing}
				<p class="muted empty">No family recorded yet.{#if canEdit}{' '}<button class="link" onclick={() => (editing = true)}>Add parents, partners or children</button>{/if}</p>
			{/if}
		</section>
	</aside>

	<div class="main">
		<section class="card about" aria-labelledby="about-h">
			<h2 id="about-h">About</h2>
			<dl class="facts">
				<dt>Born</dt><dd>{formatDate(p.birth_date) || 'Unknown'}{#if p.birth_place}<span class="muted">{' · '}{p.birth_place}</span>{/if}</dd>
				{#if dead}
					<dt>Died</dt><dd>{formatDate(p.death_date) || 'Date unknown'}{#if p.death_place}<span class="muted">{' · '}{p.death_place}</span>{/if}</dd>
					{#if data.attributes.cause}<dt>Cause</dt><dd>{data.attributes.cause}</dd>{/if}
				{/if}
				{#if p.occupation}<dt>Occupation</dt><dd>{p.occupation}</dd>{/if}
				{#if p.nickname}<dt>Known as</dt><dd>{p.nickname}</dd>{/if}
			</dl>
			{#each [['appearance', 'Appearance'], ['background', 'Background']] as [g, title] (g)}
				{#if attrsIn(g).length}
					<h3 class="subhead">{title}</h3>
					<dl class="facts">
						{#each attrsIn(g) as a (a.key)}<dt>{a.label}</dt><dd class="pre">{attrValue(a.key)}</dd>{/each}
					</dl>
				{/if}
			{/each}
			{#if canEdit && !Object.values(data.attributes).some(Boolean)}
				<p class="addmore"><a href="/people/{p.id}/edit?more=1">+ Add appearance, background or life events</a></p>
			{/if}
			{#if p.notes}<div class="notes">{p.notes}</div>{/if}
		</section>

		{#if data.life.moments.length > 1 || data.life.moments.some((m) => m.kind !== 'birth')}
			<section class="card" aria-labelledby="life-h">
				<h2 id="life-h">Life</h2>
				<ol class="timeline">
					{#each moments as m, i (i)}
						<li class="moment {m.kind}">
							<span class="when">{formatDate(m.date) || '—'}</span>
							<span class="what">
								<strong>{m.label}</strong>{#if m.other}{' '}<a href="/people/{m.other.id}">{m.other.name}</a>{/if}
								{#if m.place}<span class="muted">{' · '}{m.place}</span>{/if}
								{#if m.detail}<br /><span class="detail">{m.detail}</span>{/if}
							</span>
						</li>
					{/each}
				</ol>
				{#if data.life.moments.length > 12}
					<button class="link small" onclick={() => (allMoments = !allMoments)}>
						{allMoments ? 'Show less' : `Show all ${data.life.moments.length}`}
					</button>
				{/if}
			</section>
		{/if}

		{#if data.life.photos.length}
			<section class="card" aria-labelledby="photos-h">
				<h2 id="photos-h">Photos named in the original file</h2>
				<p class="muted">
					The family tree file mentions {data.life.photos.length === 1 ? 'this photo' : `these ${data.life.photos.length} photos`}, but files
					don’t carry the pictures themselves.{#if canPost}{' '}If you have {data.life.photos.length === 1 ? 'it' : 'any of them'}, <a href="?share=photo#memories">share {data.life.photos.length === 1 ? 'it' : 'them'} as a memory</a>.{/if}
				</p>
				<ul class="plain">
					{#each data.life.photos as ph, i (i)}
						<li>📷 {ph.title || baseName(ph.file)}{#if ph.title}<span class="muted"> · {baseName(ph.file)}</span>{/if}</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section id="memories" class="memories" aria-labelledby="mem-h">
			<div class="sechead">
				<h2 id="mem-h">Memories</h2>
				{#if data.memories.length}
					<span class="muted">{[mem('story', 'story', 'stories'), mem('photo', 'photo', 'photos'), mem('video', 'video', 'videos')].filter(Boolean).join(' · ')}</span>
				{/if}
			</div>
			{#if canPost}
				{#key startOpen}<MemoryComposer about={data.summary} {me} {startOpen} />{/key}
			{:else if page.data.user?.isMinor}
				<p class="muted">Members under 18 can read memories but not share them yet.</p>
			{/if}
			<div class="feed">
				{#each data.memories as m (m.id)}
					<MemoryCard {m} about={data.summary} {me} />
				{:else}
					<p class="muted empty">No memories of {firstName(p)} have been shared yet.{#if canPost}{' '}Stories, photos and videos all help bring the tree to life.{/if}</p>
				{/each}
			</div>
		</section>
	</div>
</div>

<style>
	.profile { display: grid; grid-template-columns: minmax(0, 1fr) 340px; grid-template-areas: 'hero hero' 'main side'; gap: 1.25rem; align-items: start; }
	.hero { grid-area: hero; }
	.main { grid-area: main; display: grid; gap: 1.25rem; min-width: 0; }
	.side { grid-area: side; position: sticky; top: 1rem; }
	.card { border-radius: 14px; box-shadow: 0 1px 3px var(--person-box-shadow-1); }
	.card h2, .sechead h2 { margin: 0 0 .6rem; padding: 0; border: 0; font-size: 112%; }
	.sechead { display: flex; justify-content: space-between; align-items: center; gap: .75rem; margin-bottom: .4rem; }
	.sechead h2 { margin: 0; }

	/* hero */
	.hero { display: flex; gap: 1.25rem; align-items: center; padding: 1.25rem 1.5rem; flex-wrap: wrap; }
	.avatar.dead { opacity: .7; }
	.herobody { flex: 1; min-width: 220px; }
	.hero h1 { margin: 0; font-weight: 500; font-size: 175%; line-height: 1.2; text-wrap: balance; }
	.nick { font-weight: 400; color: var(--muted); font-size: .75em; }
	.herometa { margin: .25rem 0 .5rem; color: var(--muted); }
	.relpill { display: inline-block; padding: .2rem .7rem; border-radius: 99px; font-weight: 700; font-size: 93%;
		background: color-mix(in srgb, var(--link-color) 10%, transparent); color: var(--link-color); }
	.relpill.self { background: color-mix(in srgb, var(--ok-color) 14%, transparent); color: var(--ok-color); }
	.heroactions { display: flex; flex-direction: column; gap: .45rem; min-width: 180px; }
	.heroactions .btn { text-align: center; }

	/* family */
	.family h3 { margin: 1rem 0 .35rem; font-size: 78%; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
	.family h3:first-of-type { margin-top: .4rem; }
	.group { display: grid; gap: .15rem; padding-bottom: .35rem; }
	.group + .group { border-top: 1px dashed var(--line); padding-top: .4rem; }
	.kids { display: grid; gap: .15rem; margin-left: 1.1rem; padding-left: .6rem; border-left: 2px solid var(--line); }
	.prow { display: flex; align-items: center; gap: .65rem; padding: .35rem .45rem; margin: 0 -.45rem; border-radius: 10px; color: var(--ink); min-width: 0; }
	.prow:hover { background: var(--box-color); text-decoration: none; }
	.pbody { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
	.pname { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pmeta { font-size: 86%; color: var(--muted); }
	.groupnote { margin: .1rem 0 .2rem; font-size: 86%; color: var(--muted); font-style: italic; }
	.editrow { display: flex; gap: .6rem; align-items: center; margin: -.1rem 0 .35rem 2.6rem; }
	.linkform select { font-size: .8rem; padding: .1rem .3rem; width: auto; min-height: 0; border-radius: 6px; }
	.danger-link { color: var(--danger); }
	.empty { margin: .4rem 0 0; }

	/* about + life */
	.facts { gap: .35rem 1.25rem; }
	.subhead { margin: 1rem 0 .35rem; font-size: 78%; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
	.pre { white-space: pre-wrap; }
	.addmore { margin: .8rem 0 0; font-size: 90%; }
	.notes { margin-top: .9rem; padding-top: .8rem; border-top: 1px solid var(--line); white-space: pre-wrap; line-height: 1.6; }
	.timeline { list-style: none; margin: .25rem 0 .25rem; padding: 0 0 0 .3rem; }
	.moment { display: grid; grid-template-columns: 10.5rem 1fr; gap: 1rem; padding: .45rem 0 .45rem 1.1rem; position: relative; border-left: 2px solid var(--line); }
	.moment::before { content: ''; position: absolute; left: -6px; top: .85rem; width: 10px; height: 10px; border-radius: 50%; background: var(--card); border: 2px solid var(--line-color); }
	.moment.birth::before, .moment.death::before { background: var(--line-color); }
	.moment.family::before { border-color: var(--brand); }
	.when { color: var(--muted); font-variant-numeric: tabular-nums; }
	.detail { font-size: .92rem; color: var(--muted); white-space: pre-wrap; }
	.memories { margin: 0; }

	@media (max-width: 860px) {
		.profile { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'hero' 'side' 'main'; }
		.side { position: static; }
	}
	@media (max-width: 560px) {
		.hero { padding: 1rem; gap: .9rem; }
		.hero h1 { font-size: 145%; }
		.heroactions { flex-direction: row; flex-wrap: wrap; width: 100%; }
		.heroactions .btn { flex: 1 1 auto; }
		.moment { grid-template-columns: 1fr; gap: 0; }
	}
</style>
