import { useEffect } from 'react';
import { Form, Link } from 'react-router';
import PersonFields from '#lib/PersonFields.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit, getDb } from '#lib/server/db.ts';
import { readFactsInput, saveFacts } from '#lib/server/facts.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { fail, redirect } from '#lib/server/http.ts';
import { UserError, createPerson, readPersonInput } from '#lib/server/people.ts';
import type { Route } from './+types/people.new';

export function loader({ context }: Route.LoaderArgs) {
	requireEditor(getUser(context));
	return null;
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = requireEditor(getUser(context));
	const fd = await request.formData();
	const input = readPersonInput(fd);
	const facts = readFactsInput(fd);
	let id = 0;
	try {
		getDb().transaction(() => {
			id = createPerson(input);
			if (facts) saveFacts(id, facts);
		})();
	} catch (e) {
		if (e instanceof UserError) return fail(400, { error: e.message });
		throw e;
	}
	audit(user.id, 'create-person', `${id} ${input.given} ${input.surname}`);
	redirect(303, `/people/${id}`);
}

export default function NewPerson({ actionData: form }: Route.ComponentProps) {
	// a problem is shown at the top of the form: bring it into view
	useEffect(() => {
		if (form?.error) document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}, [form]);

	return (
		<>
			<title>Add person · Family Tree Manager</title>
			<div className="formpage">
				<Link className="back" to="/people">
					← People
				</Link>
				<h1>Add a person</h1>
				<p className="muted lead">
					Add someone on their own here. To add a parent, partner or child of someone already in the tree, open their profile and choose <em>Edit family</em>: that links
					them up as well.
				</p>
				<Form className="card formcard" method="post">
					{form?.error && (
						<div className="error" role="alert">
							{form.error}
						</div>
					)}
					<PersonFields />
					<div className="formactions">
						<button className="primary">Add person</button>
						<Link className="btn secondary" to="/people">
							Cancel
						</Link>
					</div>
				</Form>
			</div>
		</>
	);
}
