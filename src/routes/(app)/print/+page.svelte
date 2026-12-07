<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import PersonPicker from '#lib/PersonPicker.svelte';
	import PrintChart from '#lib/PrintChart.svelte';
	import PrintProfile from '#lib/PrintProfile.svelte';
	import { formatDate } from '#lib/dates.ts';
	import { fullName, initials, lifespan, nameParts, type PersonSummary } from '#lib/people-format.ts';
	import {
		CHART_PAD,
		bySurname,
		MANY_PROFILES,
		MARGIN,
		MAX_DEPTH,
		MAX_SCALE,
		MIN_READABLE,
		PAPERS,
		PARTS,
		SCOPES,
		estimatePages,
		fitScale,
		optionsQuery,
		pageBox,
		tileChart,
		type Part,
		type PrintOptions
	} from '#lib/print.ts';
	import { BOX_H, BOX_W } from '#lib/tree-layout.ts';

	let { data } = $props();
	const o = $derived(data.options);
	const doc = $derived(data.doc);
	const pb = $derived(pageBox(o.paper, o.orient));
	const me = $derived(page.data.user?.personId ?? null);
	const has = (p: Part) => o.include.includes(p);

	// ----- changing the options (everything lives in the address) -----
	function update(patch: Partial<PrintOptions>, opts: { resetParts?: boolean } = {}) {
		const next = { ...o, ...patch };
		const q = new URLSearchParams(optionsQuery(next));
		// a new scope gets the contents that suit it (a profile per person is fine for 5 people, not for 375)
		if (opts.resetParts) q.delete('include');
		goto(`?${q}`, { replace: true, reset: false });
	}
	function toggle(part: Part, on: boolean) {
		let include = on ? [...o.include, part] : o.include.filter((p) => p !== part);
		if (part === 'memories' && on && !include.includes('profiles')) include = [...include, 'profiles'];
		if (part === 'profiles' && !on) include = include.filter((p) => p !== 'memories');
		update({ include });
	}
	const pick = (p: PersonSummary) => update({ person: p.id, ...(o.scope === 'everyone' ? { scope: 'tree' as const } : {}) }, { resetParts: o.scope === 'everyone' });
	const busy = $derived(!!navigating.to);

	// ----- charts: fitted to the page, or cut into pieces when too small to read -----
	const HEAD = 34; // running header
	const CHART_TOP = 46; // title and note
	const LEGEND = 26;
	const area = $derived({ w: pb.contentWidth, h: pb.contentHeight - HEAD - CHART_TOP - LEGEND - 6 });
	const charts = $derived(
		doc.charts.map((c) => {
			const L = c.layout;
			const bounds = { x: L.minX - CHART_PAD, y: L.minY - CHART_PAD, width: L.width + 2 * CHART_PAD, height: L.height + 2 * CHART_PAD };
			const scale = fitScale(bounds.width, bounds.height, area.w, area.h, MAX_SCALE);
			const boxes = L.boxes.map((b) => ({ x: b.x, y: b.y, width: BOX_W, height: BOX_H }));
			const tiling = scale < MIN_READABLE ? tileChart(bounds, area.w, area.h, { boxes }) : null;
			const pages = o.split && tiling
				? tiling.tiles.map((t, i) => ({ view: t, w: area.w, h: area.h, part: `Part ${i + 1} of ${tiling.tiles.length} · row ${t.row + 1}, column ${t.col + 1}` }))
				: [{ view: bounds, w: bounds.width * scale, h: bounds.height * scale, part: '' }];
			return { ...c, scale, tiling, pages, people: L.boxes.filter((b) => b.role !== 'ghost').length };
		})
	);
	const tooSmall = $derived(charts.filter((c) => c.tiling && !o.split));
	const splitPages = $derived(tooSmall.reduce((n, c) => n + (c.tiling?.tiles.length ?? 1), 0));
	/** Printed size of a chart's names, in points. */
	const pt = (scale: number) => Math.round(13 * scale * 0.75 * 10) / 10;

	// ----- the directory, A to Z -----
	const directory = $derived(
		[...doc.people].sort(bySurname)
	);
	const rowsById = $derived(new Map(doc.people.map((p) => [p.id, p])));

	// ----- size of the document -----
	const chartPages = $derived(charts.reduce((n, c) => n + c.pages.length, 0));
	const estimate = $derived(estimatePages({ include: o.include, people: doc.people.length, chartPages, contentHeight: pb.contentHeight, memories: doc.memoryCount }));
	// once drawn, count the pages each sheet really needs
	let sheetsEl: HTMLElement | undefined = $state();
	let measured = $state<number | null>(null);
	$effect(() => {
		void doc;
		void pb;
		measured = null;
		const el = sheetsEl;
		if (!el) return;
		const id = requestAnimationFrame(() => {
			let n = 0;
			for (const s of el.querySelectorAll<HTMLElement>('.sheet')) {
				if (s.classList.contains('fixed')) n += 1;
				else if (s.classList.contains('directory')) n += tablePages(s);
				// layout sizes (offset*), which the preview's zoom doesn't change; a pixel over is a page over
				else n += Math.max(1, Math.ceil((s.scrollHeight - pb.top - pb.bottom - 0.5) / pb.contentHeight));
			}
			measured = n;
		});
		return () => cancelAnimationFrame(id);
	});
	const pages = $derived(measured ?? estimate.total);
	/** Pages a long table takes, broken the way the browser does: whole rows, with the header repeated on each page. */
	function tablePages(sheet: HTMLElement): number {
		const table = sheet.querySelector('table');
		if (!table) return 1;
		const head = table.tHead?.offsetHeight ?? 0;
		let pages = 1;
		let used = table.offsetTop - pb.top + head;
		for (const tr of table.tBodies[0]?.rows ?? []) {
			if (used + tr.offsetHeight > pb.contentHeight + 0.5) {
				pages++;
				used = head;
			}
			used += tr.offsetHeight;
		}
		return pages;
	}

	// ----- fitting the preview on screen -----
	let previewW = $state(0);
	let innerH = $state(0);
	const zoom = $derived(previewW ? Math.min(1, (previewW - 2) / pb.width) : 1);

	// ----- words -----
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
	const made = $derived.by(() => {
		const d = new Date(data.generated);
		return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
	});
	const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
	const focus = $derived(doc.focus);
	const scopeHasUp = $derived(o.scope === 'ancestors' || o.scope === 'tree');
	const scopeHasDown = $derived(o.scope === 'descendants' || o.scope === 'tree');
	const pageCss = $derived(
		`<style>@page { size: ${pb.css}; margin: ${MARGIN.top}in ${MARGIN.side}in ${MARGIN.bottom}in; ` +
			`@bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, Helvetica, sans-serif; color: #8a7d74; } }</style>`
	);
</script>

<svelte:head>
	<title>{doc.title || 'Print'} · Family Tree</title>
	{@html pageCss}
</svelte:head>

{#snippet runhead()}
	<header class="runhead"><span>Family Tree · {doc.title}</span><span>{made}</span></header>
{/snippet}

{#snippet stepper(label: string, value: number, key: 'up' | 'down')}
	<div class="gens">
		<span>{label}</span>
		<span class="stepper">
			<button type="button" aria-label="Fewer generations {key}" disabled={value <= 1} onclick={() => update({ [key]: value - 1 })}>−</button>
			<output>{value}</output>
			<button type="button" aria-label="More generations {key}" disabled={value >= MAX_DEPTH} onclick={() => update({ [key]: value + 1 })}>+</button>
		</span>
	</div>
{/snippet}

<div class="printpage">
	<div class="pagehead noprint">
		<div>
			<h1>Print or save as PDF</h1>
			<p class="muted lead">Choose who and what to include. The preview shows the pages as they’ll print.</p>
		</div>
		<div class="go">
			<button type="button" class="primary printbtn" onclick={() => window.print()} disabled={!doc.people.length}>
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17" /><path d="M7 14h10v6.5H7z" /></svg>
				Print / Save as PDF
			</button>
			<p class="hint">In the print window, choose <strong>Save as PDF</strong> as the destination to get a file.</p>
		</div>
	</div>

	<div class="builder">
		<aside class="controls noprint" aria-label="What to print">
			<section class="ctl">
				<h2>Who</h2>
				{#if focus && o.scope !== 'everyone'}
					<div class="who">
						<span class="avatar sex-{focus.sex}" aria-hidden="true">{#if focus.photo}<img src={focus.photo} alt="" />{:else}{initials(nameParts(focus))}{/if}</span>
						<span class="whobody">
							<strong>{fullName(focus)}</strong>
							<span class="muted">{lifespan(focus) || 'Dates unknown'}{#if focus.id === me}{' · '}you{/if}</span>
						</span>
					</div>
				{/if}
				<PersonPicker label={o.scope === 'everyone' ? 'Start from someone' : 'Choose someone else'} placeholder="Type a name…" onpick={pick} />

				<fieldset class="scopes">
					<legend>Include</legend>
					{#each SCOPES as s (s.value)}
						<label class="opt" class:on={o.scope === s.value}>
							<input type="radio" name="scope" value={s.value} checked={o.scope === s.value} onchange={() => update({ scope: s.value }, { resetParts: true })} />
							<span><span class="ol">{s.label}</span><span class="oh">{s.hint}</span></span>
						</label>
					{/each}
				</fieldset>
				{#if scopeHasUp || scopeHasDown}
					<div class="gensrow">
						{#if scopeHasUp}{@render stepper('Generations up', o.up, 'up')}{/if}
						{#if scopeHasDown}{@render stepper('Generations down', o.down, 'down')}{/if}
					</div>
				{/if}
			</section>

			<section class="ctl">
				<h2>What</h2>
				{#each PARTS as part (part.value)}
					<label class="opt" class:on={has(part.value)} class:indent={part.value === 'memories'}>
						<input type="checkbox" checked={has(part.value)} onchange={(e) => toggle(part.value, e.currentTarget.checked)} />
						<span><span class="ol">{part.label}</span><span class="oh">{part.hint}</span></span>
					</label>
				{/each}
			</section>

			<section class="ctl">
				<h2>Paper</h2>
				<div class="seg" role="group" aria-label="Paper size">
					{#each PAPERS as p (p.value)}
						<button type="button" class:on={o.paper === p.value} aria-pressed={o.paper === p.value} onclick={() => update({ paper: p.value })}>{p.label}</button>
					{/each}
				</div>
				<div class="seg" role="group" aria-label="Orientation">
					<button type="button" class:on={o.orient === 'portrait'} aria-pressed={o.orient === 'portrait'} onclick={() => update({ orient: 'portrait' })}>
						<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3.5" y="1.5" width="9" height="13" rx="1" /></svg> Portrait
					</button>
					<button type="button" class:on={o.orient === 'landscape'} aria-pressed={o.orient === 'landscape'} onclick={() => update({ orient: 'landscape' })}>
						<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.5" y="3.5" width="13" height="9" rx="1" /></svg> Landscape
					</button>
				</div>
			</section>
		</aside>

		<div class="previewcol">
			<div class="summary noprint" aria-live="polite">
				<div class="counts">
					<strong>{busy ? 'Updating…' : `${measured == null ? 'About ' : ''}${plural(pages, 'page')}`}</strong>
					<span class="muted">{plural(doc.people.length, 'person', 'people')}{#if doc.memoryCount && has('memories')}{' · '}{plural(doc.memoryCount, 'memory', 'memories')}{/if}</span>
				</div>

				{#if !doc.people.length}
					<p class="warn">There’s nobody to print yet.</p>
				{:else if !o.include.length}
					<p class="warn">Tick at least one thing to include.</p>
				{/if}
				{#if has('profiles') && doc.people.length > MANY_PROFILES}
					<div class="warn">
						<p>That’s a profile page for each of {doc.people.length} people{#if doc.profiles.length < doc.people.length}{' '}(only the first {doc.profiles.length} are included){/if}. The directory lists everyone on a few pages.</p>
						<button type="button" class="small" onclick={() => update({ include: [...o.include.filter((p) => p !== 'profiles' && p !== 'memories'), ...(has('directory') ? [] : ['directory' as const])] })}>
							Print the directory instead
						</button>
					</div>
				{/if}
				{#if tooSmall.length}
					<div class="warn">
						<p>
							{tooSmall.length === 1 ? 'The tree chart' : `${tooSmall.length} charts`} would print too small to read (names about {pt(Math.min(...tooSmall.map((c) => c.scale)))}pt).
							{#if scopeHasUp || scopeHasDown}Fewer generations would help.{/if}
						</p>
						<div class="row">
							<button type="button" class="small" onclick={() => update({ split: true })}>Spread over {plural(splitPages, 'page')}</button>
							{#if o.orient === 'portrait'}<button type="button" class="small secondary" onclick={() => update({ orient: 'landscape' })}>Turn the page sideways</button>{/if}
						</div>
					</div>
				{/if}
				{#if o.split && charts.some((c) => c.tiling)}
					<div class="info">
						<p>Big charts are spread over several pages: trim the edges and tape them together. Each page says where it goes.</p>
						<button type="button" class="small secondary" onclick={() => update({ split: false })}>Fit each chart on one page</button>
					</div>
				{/if}
				{#if has('chart') && o.scope === 'everyone' && charts.length}
					<p class="info">The whole tree is charted one family branch per page ({plural(charts.length, 'branch', 'branches')}).{#if doc.skippedBranches}{' '}{plural(doc.skippedBranches, 'smaller branch', 'smaller branches')} with only one or two people {doc.skippedBranches === 1 ? 'is' : 'are'} left to the directory.{/if}</p>
				{:else if has('chart') && !charts.length && doc.people.length}
					<p class="info">There’s no family to chart for {focus ? nameParts(focus).given.split(' ')[0] : 'them'} yet.</p>
				{/if}
				{#if pages > 120}
					<p class="info">This is a long document. Your browser may take a minute to prepare it for printing.</p>
				{/if}
			</div>

			<div class="preview" class:fit={zoom < 1} bind:clientWidth={previewW} style:height={zoom < 1 ? `${innerH * zoom}px` : null}>
				<div
					class="sheets"
					class:busy
					bind:this={sheetsEl}
					bind:offsetHeight={innerH}
					style:transform={zoom < 1 ? `scale(${zoom})` : null}
					style:--pw="{pb.width}px"
					style:--ph="{pb.height}px"
					style:--pt="{pb.top}px"
					style:--ps="{pb.side}px"
					style:--pb="{pb.bottom}px"
					style:--ch="{pb.contentHeight}px"
				>
					{#if has('cover') && doc.people.length}
						<section class="sheet fixed cover">
							{@render runhead()}
							<div class="coverbody">
								<p class="eyebrow">Family Tree</p>
								<h1>{doc.title}</h1>
								<p class="sub">{doc.subtitle}</p>
								{#if focus && o.scope !== 'everyone'}
									<div class="bigav sex-{focus.sex}" aria-hidden="true">{#if focus.photo}<img src={focus.photo} alt="" />{:else}{initials(nameParts(focus))}{/if}</div>
								{/if}
								<div class="contents">
									<h2>In this document</h2>
									<ol>
										{#if chartPages}<li><span>Tree chart{charts.length > 1 ? 's' : ''}</span><span>{plural(chartPages, 'page')}</span></li>{/if}
										{#if has('directory')}<li><span>Directory of everyone included</span><span>{plural(doc.people.length, 'person', 'people')}</span></li>{/if}
										{#if has('profiles')}<li><span>A page for each person{has('memories') ? ', with their memories' : ''}</span><span>{plural(doc.profiles.length, 'profile')}</span></li>{/if}
									</ol>
								</div>
								<p class="prepared">Prepared by {data.preparedBy} on {made}</p>
							</div>
						</section>
					{/if}

					{#each charts as c, ci (ci)}
						{#each c.pages as pg, pi (pi)}
							<section class="sheet fixed chartsheet">
								{@render runhead()}
								<div class="charthead">
									<h2>{c.title}</h2>
									<p>{[c.note, pg.part].filter(Boolean).join(' · ')}</p>
								</div>
								<div class="chartarea">
									<PrintChart layout={c.layout} view={pg.view} width={pg.w} height={pg.h} focusId={o.scope === 'everyone' ? null : o.person} meId={me} />
								</div>
								<div class="key">
									<span><svg width="26" height="8" aria-hidden="true"><path d="M1 4h24" stroke="#6f5e56" stroke-width="2" /></svg> By birth</span>
									<span><svg width="26" height="8" aria-hidden="true"><path d="M1 4h24" stroke="#6f5e56" stroke-width="2" stroke-dasharray="6 4" /></svg> Adopted</span>
									<span><svg width="26" height="8" aria-hidden="true"><path d="M2 4h23" stroke="#6f5e56" stroke-width="2" stroke-dasharray="1.5 4" stroke-linecap="round" /></svg> Step, foster or guardian</span>
									<span><i class="sw m"></i> Male <i class="sw f"></i> Female</span>
									{#if c.people !== c.layout.boxes.length}<span><i class="sw g"></i> Shown again beside a partner</span>{/if}
								</div>
							</section>
						{/each}
					{/each}

					{#if has('directory') && doc.people.length}
						<section class="sheet directory">
							{@render runhead()}
							<div class="dirhead">
								<h2>Directory</h2>
								<p>{plural(directory.length, 'person', 'people')}, by last name</p>
							</div>
							<table>
								<thead><tr><th>Name</th><th>Born</th><th>Died</th><th>Relationship</th></tr></thead>
								<tbody>
									{#each directory as p (p.id)}
										{@const n = nameParts(p)}
										{@const dead = !!p.deceased || p.death_year != null}
										<tr>
											<td class="nm"><span class="nmrow"><i class="sw {p.sex === 'M' ? 'm' : p.sex === 'F' ? 'f' : 'u'}"></i><span><strong>{n.surname || '—'}</strong>{n.given || n.suffix ? `, ${[n.given, n.suffix].filter(Boolean).join(' ')}` : ''}{#if p.nickname}<span class="m"> “{p.nickname}”</span>{/if}</span></span></td>
											<td>{formatDate(p.birth_date) || (p.birth_year ?? '')}{#if p.birth_place}<span class="m pl">{p.birth_place}</span>{/if}</td>
											<td>{#if dead}{formatDate(p.death_date) || p.death_year || 'Deceased'}{/if}{#if p.death_place}<span class="m pl">{p.death_place}</span>{/if}</td>
											<td class="m">{p.relation}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</section>
					{/if}

					{#if has('profiles')}
						{#each doc.profiles as pr (pr.id)}
							{@const row = rowsById.get(pr.id)}
							{#if row}
								<section class="sheet profile">
									{@render runhead()}
									<PrintProfile {row} profile={pr} memories={has('memories')} />
								</section>
							{/if}
						{/each}
					{/if}
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	/* the builder is wider than the usual page */
	:global(main:has(.printpage)) { max-width: 1440px; }
	.pagehead { display: flex; gap: 1rem 2rem; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; margin-bottom: 1rem; }
	.pagehead h1 { margin: 0 0 .2rem; }
	.lead { margin: 0; }
	.go { display: flex; flex-direction: column; align-items: flex-end; gap: .3rem; }
	.printbtn { display: inline-flex; align-items: center; gap: .5rem; padding: .6rem 1.3rem; font-size: 108%; border-radius: 99px; }
	.printbtn svg { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linejoin: round; }
	.go .hint { margin: 0; }

	.builder { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 1.5rem; align-items: start; }
	.controls { position: sticky; top: 1rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: .9rem; max-height: calc(100vh - 2rem); overflow: auto; padding: 2px; }
	.ctl { background: var(--card); border: 1px solid var(--line-color); border-radius: 14px; padding: .9rem 1rem 1rem; box-shadow: 0 1px 3px var(--person-box-shadow-1); }
	.ctl h2 { margin: 0 0 .5rem; padding: 0; border: 0; font-size: 78%; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
	.ctl :global(.picker label) { font-size: 86%; margin-top: .4rem; }
	.who { display: flex; gap: .65rem; align-items: center; }
	.who .avatar { width: 40px; height: 40px; font-size: 14px; }
	.whobody { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
	.whobody strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.whobody .muted { font-size: 88%; }

	fieldset { border: 0; margin: .8rem 0 0; padding: 0; display: grid; gap: .2rem; }
	legend { font-weight: bold; font-size: 86%; margin-bottom: .25rem; padding: 0; }
	.opt { display: flex; gap: .6rem; align-items: flex-start; margin: 0; padding: .4rem .55rem; border-radius: 10px; font-weight: normal; cursor: pointer; border: 1px solid transparent; }
	.opt:hover { background: var(--box-color); }
	.opt.on { background: color-mix(in srgb, var(--person-box-color) 10%, transparent); border-color: color-mix(in srgb, var(--person-box-color) 35%, transparent); }
	.opt input { margin: .2rem 0 0; accent-color: var(--person-box-color); flex: none; }
	.opt > span { display: flex; flex-direction: column; line-height: 1.3; }
	.ol { font-weight: 600; }
	.oh { font-size: 84%; color: var(--muted); }
	.opt.indent { margin-left: 1.4rem; }
	.gensrow { display: grid; gap: .35rem; margin-top: .6rem; padding: .55rem .6rem; border-radius: 10px; background: var(--box-color); }
	.gens { display: flex; justify-content: space-between; align-items: center; font-size: 93%; }

	.seg { display: flex; border: 1px solid var(--line-color); border-radius: 99px; padding: 2px; gap: 2px; background: var(--button-color); }
	.seg + .seg { margin-top: .5rem; }
	.seg button { flex: 1; border: 0; border-radius: 99px; background: transparent; padding: .3rem .6rem; display: inline-flex; gap: .35rem; align-items: center; justify-content: center; }
	.seg button:hover { background: var(--button-hover); }
	.seg button.on { background: var(--person-box-color); color: var(--body-color); font-weight: bold; }
	.seg svg { fill: none; stroke: currentColor; stroke-width: 1.5; }

	.previewcol { min-width: 0; }
	.summary { display: grid; gap: .5rem; margin-bottom: .9rem; }
	.counts { display: flex; gap: .75rem; align-items: baseline; flex-wrap: wrap; }
	.counts strong { font-size: 115%; }
	.warn, .info { margin: 0; padding: .6rem .85rem; border-radius: 12px; font-size: 93%; }
	.warn { background: color-mix(in srgb, #d9a441 16%, var(--card)); border: 1px solid color-mix(in srgb, #b9892f 50%, transparent); }
	.info { background: var(--box-color); border: 1px solid var(--line-color); }
	.warn p, .info p { margin: 0 0 .4rem; }
	.warn p:last-child, .info p:last-child { margin: 0; }
	.warn .row { gap: .4rem; }

	/* ----- the paper ----- */
	.preview { overflow: hidden; }
	.sheets { display: flex; flex-direction: column; align-items: center; gap: 22px; transform-origin: top left; width: var(--pw); transition: opacity .15s; }
	.preview:not(.fit) .sheets { margin: 0 auto; }
	.sheets.busy { opacity: .55; }
	.sheet {
		/* paper is always black on white, even in dark mode */
		color-scheme: light; --card: #fff; --ink: #2b2420; --muted: #6b5e55; --line: #e3d9cd; --line-color: #c9bfb8; --box-color: #f3eee8; --soft-line: #e3d9cd;
		--link-color: #223388; --brand: #223388; --text-color: #2b2420;
		position: relative; width: var(--pw); min-height: var(--ph); padding: var(--pt) var(--ps) var(--pb); color: #2b2420;
		box-shadow: 0 1px 3px rgba(60, 45, 35, .25), 0 10px 30px rgba(60, 45, 35, .14); border-radius: 2px;
		font: 10.5pt/1.45 Arial, Helvetica, sans-serif;
		/* faint lines where a long sheet will run onto another page */
		background: linear-gradient(to bottom, transparent calc(100% - 1px), #d8cfc6 calc(100% - 1px)) content-box 0 0 / 100% var(--ch) repeat-y, #fff;
	}
	.sheet.fixed { height: var(--ph); overflow: hidden; background: #fff; display: flex; flex-direction: column; }
	.runhead { flex: none; display: flex; justify-content: space-between; gap: 1rem; height: 22px; margin-bottom: 12px; padding-bottom: 4px; border-bottom: 1px solid #e3d9cd;
		font-size: 8pt; color: #8a7d74; white-space: nowrap; overflow: hidden; }
	.runhead span:first-child { overflow: hidden; text-overflow: ellipsis; }

	.cover .coverbody { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 10px; }
	.eyebrow { margin: 0; font-size: 10pt; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; color: #7a675f; }
	.cover h1 { margin: 0; font-size: 30pt; line-height: 1.15; font-weight: 700; color: #1f1915; text-wrap: balance; max-width: 90%; }
	.sub { margin: 0; font-size: 12pt; color: #6b5e55; }
	.bigav { width: 120px; height: 120px; border-radius: 50%; display: grid; place-items: center; margin: 18px 0 6px; font-size: 40px; font-weight: 700; color: #fff; background: #7a675f; }
	.bigav.sex-M { background: #6b8fc7; }
	.bigav.sex-F { background: #d18aa5; }
	.bigav img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
	.contents { margin-top: 28px; width: min(380px, 80%); text-align: left; }
	.contents h2 { margin: 0 0 6px; padding: 0 0 4px; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .08em; color: #7a675f; border-bottom: 1px solid #e3d9cd; }
	.contents ol { list-style: none; margin: 0; padding: 0; }
	.contents li { display: flex; justify-content: space-between; gap: 1rem; padding: 4px 0; border-bottom: 1px dotted #e3d9cd; font-size: 10.5pt; }
	.contents li span:last-child { color: #6b5e55; white-space: nowrap; }
	.prepared { margin: 26px 0 0; font-size: 9.5pt; color: #8a7d74; }

	.charthead { flex: none; height: 46px; }
	.charthead h2, .dirhead h2 { margin: 0; padding: 0; border: 0; font-size: 15pt; line-height: 1.2; color: #1f1915; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.charthead p, .dirhead p { margin: 1px 0 0; font-size: 9pt; color: #6b5e55; }
	.chartarea { flex: 1 1 0; min-height: 0; margin-bottom: 6px; display: grid; place-items: center; overflow: hidden; }
	.key { flex: none; display: flex; gap: 16px; align-items: center; justify-content: center; flex-wrap: wrap; height: 26px; font-size: 8pt; color: #6b5e55; }
	.key span { display: inline-flex; gap: 5px; align-items: center; }
	.key svg { fill: none; }
	.sw { display: inline-block; width: 9px; height: 9px; border-radius: 2px; background: #ded9d7; }
	.sw.m { background: #6b8fc7; }
	.sw.f { background: #d18aa5; }
	.sw.g { background: none; border: 1.5px dashed #7a675f; width: 14px; }

	.dirhead { margin-bottom: 8px; }
	table { width: 100%; border-collapse: collapse; font-size: 9pt; }
	th { background: none; text-align: left; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #7a675f; border-bottom: 1.5px solid #7a675f; padding: 3px 6px; }
	td { padding: 3px 6px; border-bottom: 1px solid #ece4da; vertical-align: top; line-height: 1.3; }
	tr { break-inside: avoid; }
	tr:hover td { background: none; }
	.nmrow { display: flex; gap: 6px; align-items: baseline; }
	.nmrow .sw { flex: none; width: 7px; height: 7px; border-radius: 50%; }
	th:nth-child(1) { width: 32%; }
	th:nth-child(2), th:nth-child(3) { width: 21%; }
	.m { color: #6b5e55; }
	.pl { display: block; font-size: 8pt; }

	@media (max-width: 900px) {
		.builder { grid-template-columns: minmax(0, 1fr); }
		.controls { position: static; max-height: none; overflow: visible; }
	}
	@media (max-width: 640px) {
		.go { align-items: stretch; width: 100%; }
		.printbtn { justify-content: center; }
		.sheets { gap: 14px; }
	}

	/* ----- printing: only the sheets, edge to edge within the @page margins ----- */
	@media print {
		:global(main:has(.printpage)) { max-width: none; }
		.builder { display: block; }
		.preview { height: auto !important; overflow: visible; }
		.sheets { display: block; width: auto; transform: none !important; gap: 0; opacity: 1; }
		.sheet { width: auto; min-height: 0; padding: 0; box-shadow: none; border-radius: 0; background: #fff; }
		.sheet + .sheet { break-before: page; }
		/* a full page of whatever paper it's printed on (in print, 100vh is the page area inside the margins),
		   so a cover or chart never spills onto a second sheet or leaves half of one empty */
		.sheet.fixed { height: 100vh; break-inside: avoid; }
		.sw, .bigav, :global(.printchart), :global(.pav), :global(.dot) { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
	}
</style>
