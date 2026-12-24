import { useEffect } from 'react';
import { Form, Link } from 'react-router';
import PetFields from '#lib/PetFields.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { error, fail, redirect } from '#lib/server/http.ts';
import { UserError } from '#lib/server/people.ts';
import { getPet, ownersOf, readPetInput, updatePet } from '#lib/server/pets.ts';
import { useUser } from '#lib/user.ts';
import type { Route } from './+types/pets.$id.edit';

export function loader({ params, context }: Route.LoaderArgs) {
	requireEditor(getUser(context));
	const pet = getPet(Number(params.id));
	if (!pet) error(404, 'Pet not found');
	return { pet, owners: ownersOf(pet.id) };
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const user = requireEditor(getUser(context));
	const id = Number(params.id);
	if (!getPet(id)) error(404, 'Pet not found');
	const input = readPetInput(await request.formData());
	try {
		updatePet(id, input);
	} catch (e) {
		if (e instanceof UserError) return fail(400, { error: e.message });
		throw e;
	}
	audit(user.id, 'update-pet', `pet ${id} ${input.name}`);
	redirect(303, `/pets/${id}`);
}

export default function EditPet({ loaderData: data, actionData: form }: Route.ComponentProps) {
	const user = useUser();
	const { pet } = data;
	useEffect(() => {
		if (form?.error) document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}, [form]);

	return (
		<>
			<title>{`Edit ${pet.name} · Family Tree Manager`}</title>
			<div className="formpage">
				<Link className="back" to={`/pets/${pet.id}`}>
					← {pet.name}
				</Link>
				<h1>Edit {pet.name}</h1>
				<Form className="card formcard" method="post">
					{form?.error && (
						<div className="error" role="alert">
							{form.error}
						</div>
					)}
					<PetFields p={pet} owners={data.owners} />
					<div className="formactions">
						<button className="primary">Save changes</button>
						<Link className="btn secondary" to={`/pets/${pet.id}`}>
							Cancel
						</Link>
					</div>
				</Form>

				{user?.canAdmin && (
					<section className="danger">
						<div>
							<strong>Delete {pet.name}</strong>
							<p className="muted">Removes them from the family. Memories about only {pet.name} are deleted too. This can’t be undone.</p>
						</div>
						<Form
							method="post"
							action={`/pets/${pet.id}`}
							onSubmit={(e) => {
								if (!confirm(`Delete ${pet.name} permanently?`)) e.preventDefault();
							}}
						>
							<input type="hidden" name="intent" value="delete" />
							<button className="danger">Delete pet</button>
						</Form>
					</section>
				)}
			</div>
		</>
	);
}
