<script lang="ts">
	import { enhance } from '$app/forms';
	import PersonPicker from './PersonPicker.svelte';
	import DateField from './DateField.svelte';
	import { LINK_CHOICES, type Link } from './links';
	import { STATUS_CHOICES, hasMarriage, type CoupleStatus } from './couples';
	import { fullName, type PersonSummary } from './people-format';

	let {
		kind,
		label,
		form,
		partners = [],
		parents = []
	}: {
		kind: 'parent' | 'spouse' | 'child';
		label: string;
		form: { kind?: string; success?: boolean } | null | undefined;
		partners?: (PersonSummary | null)[];
		/** For "add a parent": the parents already recorded, so a step-parent can be married to one of them. */
		parents?: PersonSummary[];
	} = $props();

	let link = $state<Link>('birth');
	let status = $state<CoupleStatus>('married');
	let partnerOf = $state('');
	// Words for the choice, from the side of the person whose page this is.
	const PARENT_LABEL: Record<Link, string> = { birth: 'Birth parent', adopted: 'Adoptive parent', step: 'Step-parent', foster: 'Foster parent', guardian: 'Guardian' };
	const CHILD_LABEL: Record<Link, string> = { birth: 'Birth child', adopted: 'Adopted child', step: 'Stepchild (my partner’s child)', foster: 'Foster child', guardian: 'Ward' };

	// The same partner can appear twice if a couple was recorded twice; list each person once.
	const choices = $derived(partners.filter((pt, i): pt is PersonSummary => !!pt && partners.findIndex((x) => x?.id === pt.id) === i));
	let open = $state(false);
	let formEl: HTMLFormElement | undefined = $state();
	// Re-mount the picker after a successful add so its state resets.
	let n = $state(0);
</script>

<details class="add" bind:open>
	<summary>{label}</summary>
	<form
		bind:this={formEl}
		class="card"
		method="POST"
		action="?/addRelative"
		use:enhance={() => async ({ result, update }) => {
			await update({ reset: result.type === 'success' });
			if (result.type === 'success') {
				n += 1;
				open = false;
			}
		}}
	>
		<input type="hidden" name="kind" value={kind} />
		{#key n}<PersonPicker />{/key}
		<p class="hint">…or leave that blank and create someone new:</p>
		<div class="row">
			<div style="flex: 1"><label for="{kind}-given">First name</label><input id="{kind}-given" name="given" type="text" /></div>
			<div style="flex: 1"><label for="{kind}-surname">Last name</label><input id="{kind}-surname" name="surname" type="text" /></div>
		</div>
		<div class="row" style="align-items: flex-start">
			<div style="flex: 1">
				<label for="{kind}-sex">Sex</label>
				<select id="{kind}-sex" name="sex"><option value="U">Unknown</option><option value="M">Male</option><option value="F">Female</option></select>
			</div>
			<div style="flex: 1.6">{#key n}<DateField name="birth_date" label="Born" id="{kind}-birth" />{/key}</div>
		</div>
		{#if kind === 'spouse'}
			<label for="m-status">Relationship</label>
			<select id="m-status" name="status" bind:value={status}>
				{#each STATUS_CHOICES as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
			</select>
			{#if hasMarriage(status)}
				<div class="row" style="align-items: flex-start">
					<div style="flex: 1.6">{#key n}<DateField name="marriage_date" label="Married" id="m-date" />{/key}</div>
					<div style="flex: 1"><label for="m-place">Place</label><input id="m-place" name="marriage_place" type="text" /></div>
				</div>
			{/if}
		{/if}
		{#if kind !== 'spouse'}
			<label for="{kind}-link">Relationship</label>
			<select id="{kind}-link" name="link" bind:value={link}>
				{#each LINK_CHOICES as c (c.value)}
					<option value={c.value}>{(kind === 'parent' ? PARENT_LABEL : CHILD_LABEL)[c.value]}</option>
				{/each}
			</select>
		{/if}
		{#if kind === 'parent' && link !== 'birth' && parents.length}
			<label for="partner-of">Partner of</label>
			<select id="partner-of" name="partner_of" bind:value={partnerOf}>
				<option value="">Nobody here</option>
				{#each parents as pt (pt.id)}<option value={pt.id}>{fullName(pt)}</option>{/each}
			</select>
			<p class="hint">
				{link === 'adopted'
					? 'For a step-parent adoption, choose the parent who is their partner. Leave it as “Nobody here” for adoptive parents of their own.'
					: 'e.g. a stepfather who is the mother’s partner: the child is shown under that couple.'}
			</p>
			{#if partnerOf}
				<label for="p-status">Are they married?</label>
				<select id="p-status" name="status" bind:value={status}>
					{#each STATUS_CHOICES as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
				</select>
				<p class="hint">If the two are already recorded as a couple, this is left as it is: change it on either one's page.</p>
			{/if}
		{/if}
		{#if kind === 'child' && choices.length}
			<label for="other-parent">Other parent</label>
			<select id="other-parent" name="other_parent_id">
				<option value="">{link === 'step' ? 'Choose the child’s parent' : 'None / unknown'}</option>
				{#each choices as pt (pt.id)}<option value={pt.id}>{fullName(pt)}</option>{/each}
			</select>
		{/if}
		<p><button>Add</button></p>
	</form>
</details>
