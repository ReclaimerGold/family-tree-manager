import { useEffect } from 'react';
import { Form, Link } from 'react-router';
import { fullName } from '#lib/people-format.ts';
import PetFields from '#lib/PetFields.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { fail, redirect } from '#lib/server/http.ts';
import { UserError, getSummaries } from '#lib/server/people.ts';
import { createPet, readPetInput } from '#lib/server/pets.ts';
import type { Route } from './+types/pets.new';

/** "?owner=12" (from someone's page) starts the form with them as the owner. */
export function loader({ request, context }: Route.LoaderArgs) {
	requireEditor(getUser(context));
	const id = Number(new URL(request.url).searchParams.get('owner'));
	const owner = Number.isInteger(id) && id > 0 ? (getSummaries([id]).get(id) ?? null) : null;
	return { owner };
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = requireEditor(getUser(context));
	const input = readPetInput(await request.formData());
	let id = 0;
	try {
		id = createPet(input);
	} catch (e) {
		if (e instanceof UserError) return fail(400, { error: e.message });
		throw e;
	}
	audit(user.id, 'create-pet', `pet ${id} ${input.name}`);
	redirect(303, `/pets/${id}`);
}

export default function NewPet({ loaderData: data, actionData: form }: Route.ComponentProps) {
	// a problem is shown at the top of the form: bring it into view
	useEffect(() => {
		if (form?.error) document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}, [form]);
	const back = data.owner ? { to: `/people/${data.owner.id}`, label: fullName(data.owner) } : { to: '/pets', label: 'Pets' };

	return (
		<>
			<title>Add a pet · Family Tree Manager</title>
			<div className="formpage">
				<Link className="back" to={back.to}>
					← {back.label}
				</Link>
				<h1>Add a pet</h1>
				<p className="muted lead">The dogs, cats, horses and every other animal that was part of the family. Once they’re added, anyone can share memories of them.</p>
				<Form className="card formcard" method="post">
					{form?.error && (
						<div className="error" role="alert">
							{form.error}
						</div>
					)}
					<PetFields owners={data.owner ? [{ person: data.owner, from: null, to: null }] : []} />
					<div className="formactions">
						<button className="primary">Add pet</button>
						<Link className="btn secondary" to={back.to}>
							Cancel
						</Link>
					</div>
				</Form>
			</div>
		</>
	);
}
