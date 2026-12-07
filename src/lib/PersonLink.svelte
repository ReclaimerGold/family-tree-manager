<script lang="ts">
	import { fullName, lifespan } from '#lib/people-format.ts';
	import type { PersonSummary } from '#lib/people-format.ts';

	let { person }: { person: Pick<PersonSummary, 'id' | 'given' | 'surname' | 'suffix' | 'sex' | 'birth_year' | 'death_year' | 'deceased'> } = $props();
	const span = $derived(lifespan(person));
</script>

<span class="personlink">
	<a href="/people/{person.id}">{fullName(person)}</a>
	{#if span}<span class="muted">{span}</span>{/if}
</span>
