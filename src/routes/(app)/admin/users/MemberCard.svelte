<script lang="ts">
	import { enhance } from '$app/forms';
	import PersonPicker from '#lib/PersonPicker.svelte';
	import { fullName, initials, tidyGiven } from '#lib/people-format.ts';

	type U = { id: number; email: string; given: string; surname: string; dob: string; age: number; role: string; status: string; person_id: number | null; linked_name: string | null; created_at: string };
	let { u, saved = false, isMe = false }: { u: U; saved?: boolean; isMe?: boolean } = $props();

	const ROLES = [
		['viewer', 'Can view', 'Browse the tree and read memories, and share their own.'],
		['editor', 'Can edit', 'Also add and change people and relationships.'],
		['admin', 'Administrator', 'Also manage members, imports and backups.']
	] as const;
	const STATUSES = [
		['pending', 'Waiting for approval'],
		['active', 'Active'],
		['disabled', 'Blocked']
	] as const;

	// The linked person can be changed with a search box; the hidden field holds the choice until saved.
	let link = $state<{ id: number | null; name: string }>({ id: null, name: '' });
	let role = $state('viewer');
	let status = $state('pending');
	let picking = $state(false);
	$effect.pre(() => {
		link = { id: u.person_id, name: u.linked_name ? tidyGiven(u.linked_name) : '' };
		role = u.role;
		status = u.status;
	});
	const dirty = $derived(link.id !== u.person_id || role !== u.role || status !== u.status);
	const joined = $derived(new Date(u.created_at.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
</script>

<article class="member card" class:pending={u.status === 'pending'} class:off={u.status === 'disabled'}>
	<div class="who">
		<span class="avatar" aria-hidden="true">{initials(u)}</span>
		<div>
			<strong>{tidyGiven(u.given)} {u.surname}</strong>{#if isMe}<span class="you">You</span>{/if}
			<div class="muted small">{u.email}</div>
			<div class="muted small">Born {u.dob} · age {u.age}{u.age < 18 ? ' · under 18, so read-only' : ''} · joined {joined}</div>
		</div>
	</div>

	<form method="POST" action="?/update" use:enhance={() => async ({ update }) => { await update({ reset: false }); picking = false; }} class="controls">
		<input type="hidden" name="id" value={u.id} />
		<input type="hidden" name="person_id" value={link.id ?? ''} />
		<div class="ctl">
			<label for="role-{u.id}">Access</label>
			<select id="role-{u.id}" name="role" bind:value={role}>
				{#each ROLES as [v, label] (v)}<option value={v}>{label}</option>{/each}
			</select>
			<p class="hint">{ROLES.find((r) => r[0] === role)?.[2]}</p>
		</div>
		<div class="ctl">
			<label for="status-{u.id}">Status</label>
			<select id="status-{u.id}" name="status" bind:value={status}>
				{#each STATUSES as [v, label] (v)}<option value={v}>{label}</option>{/each}
			</select>
		</div>
		<div class="ctl person">
			<span class="lbl">In the tree as</span>
			{#if picking}
				<PersonPicker label="" placeholder="Search for their person…" onpick={(p) => { link = { id: p.id, name: fullName(p) }; picking = false; }} />
				<button type="button" class="link small" onclick={() => (picking = false)}>Cancel</button>
			{:else if link.id}
				<div class="linked">
					<a href="/people/{link.id}">{link.name || `Person ${link.id}`}</a>
					<button type="button" class="link small" onclick={() => (picking = true)}>Change</button>
					<button type="button" class="link small" onclick={() => (link = { id: null, name: '' })}>Unlink</button>
				</div>
			{:else}
				<div class="linked">
					<span class="muted">Not linked</span>
					<button type="button" class="link small" onclick={() => (picking = true)}>Find their person</button>
				</div>
			{/if}
		</div>
		<div class="act">
			{#if u.status === 'pending' && !dirty}
				<button class="primary" name="approve" value="1">Approve</button>
			{:else}
				<button class:primary={dirty} disabled={!dirty}>Save</button>
			{/if}
			{#if saved && !dirty}<span class="ok small">Saved</span>{/if}
		</div>
	</form>

	{#if !isMe}
		<form method="POST" action="?/remove" use:enhance class="remove" onsubmit={(e) => { if (!confirm(`Delete the account for ${u.email}? Their memories stay.`)) e.preventDefault(); }}>
			<input type="hidden" name="id" value={u.id} />
			<button class="link small danger-link">Delete account</button>
		</form>
	{/if}
</article>

<style>
	.member { border-radius: 14px; display: grid; gap: .75rem; box-shadow: 0 1px 3px var(--person-box-shadow-1); position: relative; }
	.member.pending { border-color: #c79a4a; box-shadow: 0 0 0 3px color-mix(in srgb, #c79a4a 22%, transparent); }
	.member.off { opacity: .75; }
	.who { display: flex; gap: .8rem; align-items: center; }
	.who .avatar { width: 42px; height: 42px; font-size: 14px; }
	.small { font-size: 88%; }
	.you { margin-left: .45rem; font-size: 72%; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--body-color); background: var(--ok-color); border-radius: 99px; padding: 0 .45rem; vertical-align: 2px; }
	.controls { display: grid; grid-template-columns: 1fr 1fr 1.4fr auto; gap: .9rem; align-items: start; padding-top: .6rem; border-top: 1px solid var(--line); }
	.ctl label, .lbl { display: block; margin: 0 0 .25rem; font-size: 78%; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
	.ctl .hint { margin: .3rem 0 0; }
	.linked { display: flex; gap: .7rem; align-items: baseline; flex-wrap: wrap; min-height: 2rem; padding-top: .3rem; }
	.act { display: flex; flex-direction: column; align-items: flex-end; gap: .25rem; padding-top: 1.35rem; }
	.remove { position: absolute; top: .9rem; right: 1.1rem; }
	.danger-link { color: var(--danger); }
	@media (max-width: 760px) {
		.controls { grid-template-columns: 1fr 1fr; }
		.person { grid-column: span 2; }
		.act { grid-column: span 2; align-items: stretch; padding-top: 0; }
		.remove { position: static; }
	}
</style>
