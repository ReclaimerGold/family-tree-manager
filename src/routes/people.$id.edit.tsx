import { useEffect } from 'react';
import { Form, Link } from 'react-router';
import { fullName } from '#lib/people-format.ts';
import PersonFields from '#lib/PersonFields.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit, getDb } from '#lib/server/db.ts';
import { factsOf, readFactsInput, saveFacts } from '#lib/server/facts.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { error, fail, redirect } from '#lib/server/http.ts';
import { UserError, getPerson, readPersonInput, updatePerson } from '#lib/server/people.ts';
import { useUser } from '#lib/user.ts';
import type { Route } from './+types/people.$id.edit';

export function loader({ params, context }: Route.LoaderArgs) {
	requireEditor(getUser(context));
	const person = getPerson(Number(params.id));
	if (!person) error(404, 'Person not found');
	return { person, facts: factsOf(person.id) };
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const user = requireEditor(getUser(context));
	const id = Number(params.id);
	if (!getPerson(id)) error(404, 'Person not found');
	const fd = await request.formData();
	const input = readPersonInput(fd);
	const facts = readFactsInput(fd);
	try {
		getDb().transaction(() => {
			updatePerson(id, input);
			if (facts) saveFacts(id, facts);
		})();
	} catch (e) {
		if (e instanceof UserError) return fail(400, { error: e.message });
		throw e;
	}
	audit(user.id, 'update-person', `${id} ${input.given} ${input.surname}`);
	redirect(303, `/people/${id}`);
}

export default function EditPerson({ loaderData: data, actionData: form }: Route.ComponentProps) {
	const user = useUser();
	const name = fullName(data.person);
	// a problem is shown at the top of the form: bring it into view
	useEffect(() => {
		if (form?.error) document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}, [form]);

	return (
		<>
			<title>{`Edit ${name} · Family Tree Manager`}</title>
			<div className="formpage">
				<Link className="back" to={`/people/${data.person.id}`}>
					← {name}
				</Link>
				<h1>Edit details</h1>
				<Form className="card formcard" method="post">
					{form?.error && (
						<div className="error" role="alert">
							{form.error}
						</div>
					)}
					<PersonFields p={data.person} facts={data.facts} />
					<div className="formactions">
						<button className="primary">Save changes</button>
						<Link className="btn secondary" to={`/people/${data.person.id}`}>
							Cancel
						</Link>
					</div>
				</Form>

				{user?.canAdmin && (
					<section className="danger">
						<div>
							<strong>Delete {name}</strong>
							<p className="muted">
								Removes them from the tree, along with their links to parents, partners and children. Memories about only them are deleted too. This can’t be undone.
							</p>
						</div>
						<Form
							method="post"
							action={`/people/${data.person.id}`}
							onSubmit={(e) => {
								if (!confirm(`Delete ${name} permanently?`)) e.preventDefault();
							}}
						>
							<input type="hidden" name="intent" value="delete" />
							<button className="danger">Delete person</button>
						</Form>
					</section>
				)}
			</div>
		</>
	);
}
