<script lang="ts">
	import { page } from '$app/state';
	import MemberCard from './MemberCard.svelte';
	let { data, form } = $props();
	const pending = $derived(data.users.filter((u) => u.status === 'pending'));
	const others = $derived(data.users.filter((u) => u.status !== 'pending'));
	const myEmail = $derived(data.me);
</script>

<svelte:head><title>Members · Family Tree</title></svelte:head>
<div class="adminpage">
	<div class="row spread">
		<h1 style="margin: 0">Members</h1>
		<div class="row">
			<a class="btn small" href="/admin/activity">Activity log</a>
			<a class="btn small" href="/export.ged" download>Download a backup</a>
		</div>
	</div>
	<p class="muted lead">
		People register with their name and date of birth. When that matches someone in the tree they’re let in straight away and linked to
		themselves; otherwise they wait here for you. Linking a member to their person lets the site say how everyone is related to them.
	</p>
	{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}

	{#if pending.length}
		<h2 class="grouph">Waiting for approval <span class="count">{pending.length}</span></h2>
		<div class="list">{#each pending as u (u.id)}<MemberCard {u} saved={form?.saved === u.id} isMe={u.email === myEmail} />{/each}</div>
	{/if}
	<h2 class="grouph">{pending.length ? 'Everyone else' : 'Everyone'} <span class="count">{others.length}</span></h2>
	<div class="list">{#each others as u (u.id)}<MemberCard {u} saved={form?.saved === u.id} isMe={u.email === myEmail} />{/each}</div>
</div>

<style>
	.adminpage { max-width: 900px; margin: 0 auto; }
	.lead { margin: .5rem 0 1rem; }
	.grouph { border: 0; font-size: 100%; margin: 1.4rem 0 .6rem; display: flex; gap: .5rem; align-items: center; }
	.count { font-size: 80%; background: var(--box-color); border-radius: 99px; padding: 0 .55rem; color: var(--muted); }
	.list { display: grid; gap: .8rem; }
</style>
