import { useEffect, useRef, useState } from 'react';
import { Form, Link, useNavigation } from 'react-router';
import { scoped } from '#lib/css.ts';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { fail, redirect } from '#lib/server/http.ts';
import { MAX_IMPORT_BYTES, importParsed, parseUpload, type ImportSummary } from '#lib/server/importer.ts';
import { holdUpload } from '#lib/server/merge.ts';
import { stats } from '#lib/server/people.ts';
import { linkUnmatchedUsers } from '#lib/server/users.ts';
import type { Route } from './+types/import';
import styles from './import.module.css';

const c = scoped(styles);

export function loader({ context }: Route.LoaderArgs) {
	requireAdmin(getUser(context));
	return { people: stats().people };
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = requireAdmin(getUser(context));
	const fd = await request.formData();
	const file = fd.get('file');
	if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Please choose a .ged file.', warnings: [] as string[] });
	if (file.size > MAX_IMPORT_BYTES) return fail(400, { error: 'That file is larger than 25 MB.', warnings: [] as string[] });

	const parsed = parseUpload(new Uint8Array(await file.arrayBuffer()));
	if (!parsed.persons.length) return fail(400, { error: 'No people were found in that file. Is it a GEDCOM file?', warnings: parsed.warnings });

	// The parsed file waits on the server; the review page finds it by the token in its address.
	if (fd.get('mode') === 'merge' && stats().people > 0) {
		redirect(303, `/import/review?token=${holdUpload(parsed, file.name, user.id)}`);
	}

	const summary = importParsed(parsed, file.name, user.id);
	audit(user.id, 'import', `${file.name}: ${summary.people} people, ${summary.families} families`);
	const linked = linkUnmatchedUsers();
	return { summary, linked };
}

type Answer = { error?: string; warnings?: string[]; summary?: ImportSummary; linked?: number };

export default function Import({ loaderData: data, actionData }: Route.ComponentProps) {
	const form = actionData as Answer | undefined;
	const navigation = useNavigation();
	const busy = navigation.state !== 'idle' && navigation.formData != null;
	const [mode, setMode] = useState('merge');
	const formRef = useRef<HTMLFormElement>(null);

	// After a successful import the form is cleared, as it used to be.
	useEffect(() => {
		if (form?.summary) formRef.current?.reset();
	}, [form]);

	const warnings = form?.summary?.warnings ?? form?.warnings;
	return (
		<>
			<title>Import · Family Tree Manager</title>
			<h1>Import a GEDCOM file</h1>
			<p className={c('muted')}>
				Export a <code>.ged</code> file from Ancestry, FamilySearch, MyHeritage, RootsMagic, Family Tree Maker, Gramps, etc.,
				and upload it here. Life events, facts and the names of photos in the file are kept too. Social security numbers,
				addresses, phone numbers and emails are left out.
			</p>

			<Form ref={formRef} className={c('card')} method="post" encType="multipart/form-data">
				{form?.error && <div className={c('error')} role="alert">{form.error}</div>}
				<label htmlFor="file">GEDCOM file (.ged)</label>
				<input id="file" name="file" type="file" accept=".ged,.gedcom,text/plain" required />

				{data.people > 0 && (
					<fieldset className={c('modes')}>
						<legend>The tree already has {data.people.toLocaleString()} people. What should happen to this file?</legend>
						<label className={c('mode')}>
							<input type="radio" name="mode" value="merge" checked={mode === 'merge'} onChange={() => setMode('merge')} />
							<span>
								<strong>Merge it into the tree</strong> <span className={c('tag')}>recommended</span>
								<br />
								<span className={c('muted')}>
									People who are already in the tree are matched up, so nobody appears twice. New people, relationships and
									facts are added; nothing already in the tree is overwritten. You’ll see everything that would change and
									can correct it before anything is saved.
								</span>
							</span>
						</label>
						<label className={c('mode')}>
							<input type="radio" name="mode" value="add" checked={mode === 'add'} onChange={() => setMode('add')} />
							<span>
								<strong>Add everyone as new people</strong>
								<br />
								<span className={c('muted')}>For a file about a different family. Anyone already in the tree will appear twice.</span>
							</span>
						</label>
					</fieldset>
				)}
				<p>
					<button disabled={busy}>{busy ? 'Reading the file…' : mode === 'merge' && data.people > 0 ? 'Preview the merge' : 'Import'}</button>
				</p>
			</Form>

			{form?.summary && (
				<div className={c('notice')}>
					Imported <strong>{form.summary.people.toLocaleString()}</strong> people,{' '}
					<strong>{form.summary.families.toLocaleString()}</strong> families and{' '}
					<strong>{form.summary.events.toLocaleString()}</strong> life events{form.summary.source ? ` (from ${form.summary.source})` : ''}.{' '}
					{form.linked
						? `${form.linked} existing ${form.linked === 1 ? 'account was' : 'accounts were'} matched to ${form.linked === 1 ? 'their person' : 'their people'} in the tree.`
						: null}{' '}
					<Link to="/">See the tree →</Link>
				</div>
			)}
			{warnings?.length ? (
				<>
					<h2>Warnings</h2>
					<ul>
						{warnings.map((w, i) => (
							<li key={i} className={c('muted')}>{w}</li>
						))}
					</ul>
				</>
			) : null}
		</>
	);
}
