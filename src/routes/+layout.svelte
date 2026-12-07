<script lang="ts">
	import '../app.css';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { initials } from '#lib/people-format.ts';
	import HowItWorks from '#lib/HowItWorks.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let headerHeight = $state(49);
	// The home page is a full-screen map, so it gets the whole viewport under the header.
	const full = $derived(page.route.id === '/(app)');
	const user = $derived(data.user);
	const reader = $derived(!!user?.canRead);
	const mine = $derived(user?.personId ? `/people/${user.personId}` : null);

	const here = (href: string) => {
		const path = page.url.pathname;
		let on: boolean;
		if (href === '/') on = path === '/';
		else if (mine && href === mine) on = path === mine || path.startsWith(mine + '/');
		else if (href === '/people') on = path.startsWith('/people') && path !== '/people/new' && !(mine && path.startsWith(mine));
		else on = path.startsWith(href);
		return on ? ('page' as const) : undefined;
	};

	let menuOpen = $state(false);
	let menuEl: HTMLElement | undefined = $state();
	afterNavigate(() => (menuOpen = false));
	function onWindowClick(e: MouseEvent) {
		if (menuOpen && menuEl && !menuEl.contains(e.target as Node)) menuOpen = false;
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && menuOpen) {
			menuOpen = false;
			menuEl?.querySelector('button')?.focus();
		}
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKey} />

{#snippet icon(name: 'tree' | 'people' | 'memories' | 'me' | 'plus')}
	<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
		{#if name === 'tree'}
			<rect x="8.5" y="3" width="7" height="5" rx="1.5" /><rect x="2.5" y="16" width="7" height="5" rx="1.5" /><rect x="14.5" y="16" width="7" height="5" rx="1.5" /><path d="M12 8v4M6 16v-4h12v4" />
		{:else if name === 'people'}
			<circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" /><circle cx="17" cy="9" r="2.6" /><path d="M16.5 14.6c2.3.2 4 1.9 4.5 4.6" />
		{:else if name === 'memories'}
			<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" /><path d="M8 9h8M8 12h5" />
		{:else if name === 'me'}
			<circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c.9-4 3.8-6.3 7.5-6.3s6.6 2.3 7.5 6.3" />
		{:else}
			<circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" />
		{/if}
	</svg>
{/snippet}

<header class="top" bind:clientHeight={headerHeight}>
	<div class="inner">
		<a class="brand" href="/"><img src="/icon.svg" alt="" /> <span>Family Tree</span></a>
		{#if reader}
			<nav class="mainnav" aria-label="Main">
				<a href="/" aria-current={here('/')}>Tree</a>
				<a href="/people" aria-current={here('/people')}>People</a>
				<a href="/memories" aria-current={here('/memories')}>Memories</a>
			</nav>
		{:else}
			<span class="spacer"></span>
		{/if}
		<HowItWorks />
		{#if user}
			{#if user.canEdit}
				<a class="btn small primary addbtn" href="/people/new">+ Add person</a>
			{/if}
			<div class="account" bind:this={menuEl}>
				<button
					class="acctbtn"
					aria-haspopup="menu"
					aria-expanded={menuOpen}
					onclick={() => (menuOpen = !menuOpen)}
					aria-label="Account menu"
				>
					<span class="avatar sm" aria-hidden="true">{#if user.photo}<img src={user.photo} alt="" />{:else}{initials(user)}{/if}</span>
					<span class="who">{user.given.split(/[\s,]+/)[0]}</span>
					<svg class="caret" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
				</button>
				{#if menuOpen}
					<div class="menu" role="menu">
						<div class="menuhead">
							<strong>{user.given.replace(/,/g, '')} {user.surname}</strong>
							<span class="muted">{user.canAdmin ? 'Administrator' : user.canEdit ? 'Editor' : user.canRead ? 'Read-only member' : 'Waiting for approval'}</span>
						</div>
						{#if mine}<a role="menuitem" href={mine}>My profile</a>{/if}
						{#if mine}<a role="menuitem" href="/?at={user.personId}">Me on the tree</a>{/if}
						{#if user.canRead}<a role="menuitem" href="/print">Print or save as PDF</a>{/if}
						{#if user.canEdit}<a role="menuitem" href="/people/new">Add a person</a>{/if}
						{#if user.canAdmin}
							<div class="menusep" role="separator"></div>
							<span class="menulabel">Administration</span>
							<a role="menuitem" href="/admin/users">Members</a>
							<a role="menuitem" href="/admin/activity">Activity log</a>
							<a role="menuitem" href="/import">Import a GEDCOM file</a>
							<a role="menuitem" href="/export.ged" download>Download a backup</a>
						{/if}
						<div class="menusep" role="separator"></div>
						<form method="POST" action="/logout"><button role="menuitem" class="menuitem">Sign out</button></form>
					</div>
				{/if}
			</div>
		{:else}
			<a href="/login" aria-current={here('/login')}>Sign in</a>
			<a class="btn small primary" href="/register">Join</a>
		{/if}
	</div>
</header>

<main class:full class:tabbed={reader} style:--header-h="{headerHeight}px">{@render children()}</main>

{#if reader}
	<!-- phones: app-style tabs at the bottom, so nothing has to scroll sideways -->
	<nav class="tabbar" aria-label="Main">
		<a href="/" aria-current={here('/')}>{@render icon('tree')}<span>Tree</span></a>
		<a href="/people" aria-current={here('/people')}>{@render icon('people')}<span>People</span></a>
		<a href="/memories" aria-current={here('/memories')}>{@render icon('memories')}<span>Memories</span></a>
		{#if mine}
			<a href={mine} aria-current={here(mine)}>{@render icon('me')}<span>Me</span></a>
		{:else if user?.canEdit}
			<a href="/people/new" aria-current={here('/people/new')}>{@render icon('plus')}<span>Add</span></a>
		{/if}
	</nav>
{/if}
