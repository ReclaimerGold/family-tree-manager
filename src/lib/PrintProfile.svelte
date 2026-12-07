<script lang="ts">
	// One person on paper: who they were, their family, their life and (optionally) the memories shared about them.
	import { formatDate } from './dates.ts';
	import { ATTRIBUTES, heightText } from './facts.ts';
	import { ageText, fullName, initials, lifespan, nameParts, type PersonSummary } from './people-format.ts';
	import type { Kinsman, PrintProfile, PrintRow } from './server/print.ts';

	let { row, profile, memories = false }: { row: PrintRow; profile: PrintProfile; memories?: boolean } = $props();

	const p = $derived(row);
	const n = $derived(nameParts(p));
	const dead = $derived(!!p.deceased || p.death_year != null);
	const age = $derived(ageText(p));
	const attrs = (g: string) => ATTRIBUTES.filter((a) => a.group === g && profile.attributes[a.key]);
	const value = (key: string) => (key === 'height' ? heightText(profile.attributes[key]) : profile.attributes[key]);
	const hasFamily = $derived(profile.parents.length + profile.partners.length + profile.siblings.length > 0);
	const moments = $derived(profile.moments.length > 1 || profile.moments.some((m) => m.kind !== 'birth') ? profile.moments : []);
</script>

{#snippet who(k: Kinsman)}
	<li>
		<span class="dot sex-{k.person.sex}" aria-hidden="true"></span>
		<span class="kname">{fullName(k.person)}</span>
		<span class="kmeta">{k.word}{#if lifespan(k.person)}{' · '}{lifespan(k.person)}{/if}</span>
	</li>
{/snippet}

{#snippet avatar(x: PersonSummary)}
	<div class="pav sex-{x.sex}" class:dead aria-hidden="true">{#if x.photo}<img src={x.photo} alt="" />{:else}{initials(nameParts(x))}{/if}</div>
{/snippet}

<div class="pp">
	<header class="pphead">
		{@render avatar(p)}
		<div class="ppname">
			<h2>{n.given} <strong>{[n.surname, n.suffix].filter(Boolean).join(' ')}</strong>{#if p.nickname}<span class="nick"> “{p.nickname}”</span>{/if}</h2>
			<p class="ppmeta">{[lifespan(p) || 'Dates unknown', age].filter(Boolean).join(' · ')}</p>
			{#if p.relation}<span class="rel" class:self={p.relation === 'You'}>{p.relation === 'You' ? 'This is you' : p.relation}</span>{/if}
		</div>
	</header>

	<div class="ppcols" class:single={!hasFamily}>
		<section class="ppsec">
			<h3>Details</h3>
			<dl>
				<dt>Born</dt><dd>{formatDate(p.birth_date) || 'Unknown'}{#if p.birth_place}<span class="m">{' · '}{p.birth_place}</span>{/if}</dd>
				{#if dead}
					<dt>Died</dt><dd>{formatDate(p.death_date) || 'Date unknown'}{#if p.death_place}<span class="m">{' · '}{p.death_place}</span>{/if}</dd>
					{#if profile.attributes.cause}<dt>Cause</dt><dd>{profile.attributes.cause}</dd>{/if}
				{/if}
				{#if p.occupation}<dt>Occupation</dt><dd>{p.occupation}</dd>{/if}
				{#if p.nickname}<dt>Known as</dt><dd>{p.nickname}</dd>{/if}
				{#each [...attrs('appearance'), ...attrs('background')] as a (a.key)}<dt>{a.label}</dt><dd class="pre">{value(a.key)}</dd>{/each}
			</dl>
		</section>

		{#if hasFamily}
			<section class="ppsec">
				<h3>Family</h3>
				{#if profile.parents.length}
					<h4>Parents</h4>
					{#each profile.parents as g, i (i)}
						<ul class="kin">{#each g.people as k (k.person.id)}{@render who(k)}{/each}</ul>
						{#if g.note}<p class="note">{g.note}</p>{/if}
					{/each}
				{/if}
				{#if profile.partners.length}
					<h4>{profile.partners.some((f) => f.children.length) ? 'Partners & children' : profile.partners.length > 1 ? 'Partners' : 'Partner'}</h4>
					{#each profile.partners as f, i (i)}
						<ul class="kin">
							{#if f.partner}{@render who(f.partner)}{:else if f.children.length}<li class="note">Other parent not recorded</li>{/if}
						</ul>
						{#if f.children.length}<ul class="kin kids">{#each f.children as k (k.person.id)}{@render who(k)}{/each}</ul>{/if}
					{/each}
				{/if}
				{#if profile.siblings.length}
					<h4>Siblings</h4>
					<ul class="kin">{#each profile.siblings as k (k.person.id)}{@render who(k)}{/each}</ul>
				{/if}
			</section>
		{/if}
	</div>

	{#if p.notes}
		<section class="ppsec">
			<h3>Notes</h3>
			<div class="pre notes">{p.notes}</div>
		</section>
	{/if}

	{#if moments.length}
		<section class="ppsec">
			<h3>Life</h3>
			<ol class="life">
				{#each moments as m, i (i)}
					<li class={m.kind}>
						<span class="when">{formatDate(m.date) || '—'}</span>
						<span class="what"
							><strong>{m.label}</strong>{#if m.other}{' '}{m.other.name}{/if}{#if m.place}<span class="m">{' · '}{m.place}</span>{/if}{#if m.detail}<br /><span class="m pre">{m.detail}</span>{/if}</span
						>
					</li>
				{/each}
			</ol>
		</section>
	{/if}

	{#if memories && profile.memories.length}
		<section class="ppsec">
			<h3>Memories</h3>
			{#each profile.memories as m (m.id)}
				<article class="mem">
					{#if m.title}<h5>{m.title}</h5>{/if}
					<p class="mby">
						{[m.when, `Shared by ${m.author}${m.authorRelation ? ` (${m.authorRelation})` : ''}`].filter(Boolean).join(' · ')}
					</p>
					{#if m.media?.kind === 'image'}
						<img class="mimg" src={m.media.url} alt={m.caption || m.title || 'Photo'} />
					{:else if m.media?.kind === 'video'}
						<p class="m">A video, which can be watched in the family tree online.</p>
					{/if}
					{#if m.kind === 'story' && m.html}<div class="prose">{@html m.html}</div>{/if}
					{#if m.caption && m.kind !== 'story'}<p class="caption">{m.caption}</p>{/if}
				</article>
			{/each}
		</section>
	{/if}
</div>

<style>
	.pp { display: grid; gap: 14px; }
	.pphead { display: flex; gap: 16px; align-items: center; padding-bottom: 12px; border-bottom: 2px solid #7a675f; }
	.pav { flex: none; width: 76px; height: 76px; border-radius: 50%; display: grid; place-items: center; font-size: 26px; font-weight: 700; color: #fff; background: #7a675f; }
	.pav.sex-M { background: #6b8fc7; }
	.pav.sex-F { background: #d18aa5; }
	.pav.dead { opacity: .8; }
	.pav img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
	.ppname { min-width: 0; }
	h2 { margin: 0; padding: 0; border: 0; font-size: 22pt; line-height: 1.15; font-weight: 400; color: #1f1915; }
	h2 strong { font-weight: 700; }
	.nick { font-size: .6em; color: #6b5e55; }
	.ppmeta { margin: 4px 0 6px; color: #6b5e55; font-size: 11pt; }
	.rel { display: inline-block; padding: 1px 10px; border-radius: 99px; font-size: 9pt; font-weight: 700; color: #223388; border: 1px solid #b5bde0; background: #eef0fa; }
	.rel.self { color: #3d6a38; border-color: #b7cfb3; background: #eef5ec; }

	.ppcols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 22px; }
	.ppcols.single { grid-template-columns: 1fr; }
	.ppsec { break-inside: auto; }
	h3 { margin: 0 0 6px; font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: #7a675f; border-bottom: 1px solid #e3d9cd; padding-bottom: 3px; break-after: avoid; }
	h4 { margin: 8px 0 2px; font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #8c7f76; break-after: avoid; }
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 14px; margin: 0; font-size: 10pt; }
	dt { color: #7a6d64; }
	dd { margin: 0; }
	.m { color: #6b5e55; }
	.pre { white-space: pre-wrap; }
	.notes { font-size: 10pt; line-height: 1.5; }

	.kin { list-style: none; margin: 0; padding: 0; font-size: 10pt; }
	.kin li { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; padding: 1px 0; break-inside: avoid; }
	.kin.kids { margin-left: 7px; padding-left: 10px; border-left: 2px solid #e3d9cd; }
	.dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #c9bfb8; align-self: center; }
	.dot.sex-M { background: #6b8fc7; }
	.dot.sex-F { background: #d18aa5; }
	.kname { font-weight: 600; }
	.kmeta { color: #6b5e55; font-size: 9pt; }
	.note { margin: 1px 0 4px; font-size: 9pt; color: #6b5e55; font-style: italic; }

	.life { list-style: none; margin: 0; padding: 0; font-size: 10pt; }
	.life li { display: grid; grid-template-columns: 9.5em 1fr; gap: 12px; padding: 3px 0; border-bottom: 1px dotted #e3d9cd; break-inside: avoid; }
	.when { color: #6b5e55; font-variant-numeric: tabular-nums; }

	.mem { padding: 8px 0 10px; border-bottom: 1px solid #e3d9cd; break-inside: avoid; }
	.mem:last-child { border-bottom: 0; }
	h5 { margin: 0 0 2px; font-size: 12pt; }
	.mby { margin: 0 0 6px; font-size: 9pt; color: #6b5e55; }
	.mimg { display: block; max-width: 100%; max-height: 4.5in; border-radius: 6px; margin: 4px 0; }
	.caption { margin: 4px 0 0; font-size: 10pt; font-style: italic; }
	.mem .prose { font-size: 10.5pt; }
</style>
