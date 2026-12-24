import { Form, Link, useNavigation } from 'react-router';
import type { GedResult } from '#lib/gedcom.ts';
import { scoped } from '#lib/css.ts';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { error, fail } from '#lib/server/http.ts';
import { dropUpload, matchPeople, mergeGedcom, takeUpload, type MatchRow } from '#lib/server/merge.ts';
import { linkUnmatchedUsers } from '#lib/server/users.ts';
import type { Route } from './+types/import.review';
import styles from './import.review.module.css';

const c = scoped(styles);

/** Matches the admin un-ticked ("not the same person"). Before the first review, every match stands. */
function exclusions(parsed: GedResult, params: { reviewed: boolean; same: string[] }) {
	if (!params.reviewed) return new Set<string>();
	const keep = new Set(params.same);
	return new Set(matchPeople(parsed).rows.map((r) => r.xref).filter((x) => !keep.has(x)));
}

// The parsed file waits on the server (see /import); the token in the address finds it.
export function loader({ context, request }: Route.LoaderArgs) {
	const user = requireAdmin(getUser(context));
	const url = new URL(request.url);
	const token = url.searchParams.get('token') ?? '';
	const held = takeUpload(token, user.id);
	if (!held) return { expired: true as const };
	const exclude = exclusions(held.parsed, { reviewed: url.searchParams.has('reviewed'), same: url.searchParams.getAll('same') });
	const report = mergeGedcom(held.parsed, { filename: held.filename, userId: user.id, dryRun: true, exclude });
	return { expired: false as const, token, filename: held.filename, total: held.parsed.persons.length, report, excluded: [...exclude] };
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = requireAdmin(getUser(context));
	const fd = await request.formData();
	switch (fd.get('intent')) {
		case 'confirm': {
			const token = String(fd.get('token') ?? '');
			const held = takeUpload(token, user.id);
			if (!held) return fail(410, { error: 'This preview has expired. Please upload the file again.' });
			const exclude = exclusions(held.parsed, { reviewed: fd.has('reviewed'), same: fd.getAll('same').map(String) });
			const report = mergeGedcom(held.parsed, { filename: held.filename, userId: user.id, exclude });
			dropUpload(token);
			audit(
				user.id,
				'import',
				`Merged ${held.filename}: ${report.matched.length} matched, ${report.added.length} added, ${report.links.length} relationships, ${report.events} events`
			);
			const linked = linkUnmatchedUsers();
			return {
				done: {
					filename: held.filename,
					matched: report.matched.length,
					added: report.added.length,
					links: report.links.length,
					filled: report.filled.length,
					events: report.events,
					conflicts: report.conflicts,
					linked
				}
			};
		}
	}
	error(400, 'Unknown action');
}

const n = (x: number, one: string, many = one + 's') => `${x.toLocaleString()} ${x === 1 ? one : many}`;
const HOW: Record<string, string> = {
	'name and birth date': 'Same name and birth date',
	'name and birth year': 'Same name, birth year within one year',
	family: 'Same first name, and a relative already matched'
};

function Rows({ list }: { list: MatchRow[] }) {
	return (
		<table className={c('matches')}>
			<thead>
				<tr>
					<th>Same?</th>
					<th>In the file</th>
					<th>In the tree</th>
					<th>Matched by</th>
				</tr>
			</thead>
			<tbody>
				{list.map((m) => (
					<tr key={m.xref}>
						<td>
							<input type="checkbox" name="same" value={m.xref} defaultChecked aria-label={`${m.fileName} is the same person as ${m.treeName}`} />
						</td>
						<td>
							{m.fileName}
							<br />
							<span className={c('muted')}>{m.fileLife || '—'}</span>
						</td>
						<td>
							<a href={`/people/${m.personId}`} target="_blank" rel="noopener">{m.treeName}</a>
							<br />
							<span className={c('muted')}>{m.treeLife || '—'}</span>
						</td>
						<td className={c('muted')}>{HOW[m.how]}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

type Answer = { error?: string; done?: { filename: string; matched: number; added: number; links: number; filled: number; events: number; conflicts: string[]; linked: number } };

export default function Review({ loaderData: data, actionData }: Route.ComponentProps) {
	const form = actionData as Answer | undefined;
	// A refused confirm doesn't reload the page's data, so its message also means "expired".
	const report = data.expired || form?.error ? null : data.report;
	const unsure = report ? report.matched.filter((m) => m.how !== 'name and birth date') : [];
	const sure = report ? report.matched.filter((m) => m.how === 'name and birth date') : [];
	const excluded = new Set(data.expired ? [] : data.excluded);
	const navigation = useNavigation();
	const merging = navigation.state === 'submitting' && navigation.formMethod?.toUpperCase() === 'POST';

	let body;
	if (form?.done) {
		const done = form.done;
		body = (
			<>
				<h1>Merged</h1>
				<div className={c('notice')}>
					<strong>{done.filename}</strong> is now part of the tree: {n(done.matched, 'person', 'people')} matched,{' '}
					{n(done.added, 'new person', 'new people')}, {n(done.links, 'new relationship')}, {n(done.events, 'life event')}.{' '}
					{done.linked ? `${n(done.linked, 'account')} matched to ${done.linked === 1 ? 'its person' : 'their people'}.` : null}{' '}
					<Link to="/">See the tree →</Link>
				</div>
				{done.conflicts.length > 0 && (
					<>
						<h2>Differences left as they were</h2>
						<ul className={c('plain')}>
							{done.conflicts.map((x, i) => (
								<li key={i}>{x}</li>
							))}
						</ul>
					</>
				)}
			</>
		);
	} else if (data.expired || !report) {
		body = (
			<>
				<h1>Review the merge</h1>
				<div className={c('error')} role="alert">{form?.error ?? 'This preview has expired or was already used. Please upload the file again.'}</div>
				<p>
					<Link to="/import">← Import a file</Link>
				</p>
			</>
		);
	} else {
		body = (
			<>
				<h1>Review the merge</h1>
				<p className={c('lede')}>
					<strong>{data.filename}</strong> has {n(data.total, 'person', 'people')}. Nothing has been saved yet: this is what
					merging it would do.
				</p>

				<ul className={c('stats')}>
					<li><strong>{report.matched.length.toLocaleString()}</strong> already in the tree</li>
					<li><strong>{report.added.length.toLocaleString()}</strong> new {report.added.length === 1 ? 'person' : 'people'}</li>
					<li><strong>{report.links.length.toLocaleString()}</strong> new relationships</li>
					<li><strong>{report.filled.length.toLocaleString()}</strong> people with details filled in</li>
					<li><strong>{report.events.toLocaleString()}</strong> life events</li>
					{report.conflicts.length > 0 && (
						<li className={c('warn')}><strong>{report.conflicts.length}</strong> differences</li>
					)}
				</ul>

				{/* "Update preview" reloads this page with the ticks in the address; "Merge" posts them. */}
				<Form method="get">
					<input type="hidden" name="token" value={data.token} />
					<input type="hidden" name="reviewed" value="1" />

					{report.links.length > 0 && (
						<section className={c('part')}>
							<h2>New relationships</h2>
							<p className={c('muted')}>Connections between people that the tree doesn’t have yet.</p>
							<ul className={c('plain links')}>
								{report.links.slice(0, 40).map((l, i) => (
									<li key={i}>{l}</li>
								))}
							</ul>
							{report.links.length > 40 && (
								<details>
									<summary>{report.links.length - 40} more</summary>
									<ul className={c('plain links')}>
										{report.links.slice(40).map((l, i) => (
											<li key={i}>{l}</li>
										))}
									</ul>
								</details>
							)}
						</section>
					)}

					<section className={c('part')}>
						<h2>People already in the tree</h2>
						{unsure.length > 0 && (
							<>
								<p>
									<strong>Please check these {unsure.length}.</strong>{' '}
									<span className={c('muted')}>Untick anyone who isn’t really the same person; they’ll be added as someone new instead.</span>
								</p>
								<Rows list={unsure} />
							</>
						)}
						{excluded.size > 0 && <p className={c('muted')}>{n(excluded.size, 'person', 'people')} you unticked will be added as new.</p>}
						<details open={!unsure.length && sure.length <= 20}>
							<summary>{n(sure.length, 'confident match', 'confident matches')} (same name and birth date)</summary>
							<Rows list={sure} />
						</details>
					</section>

					{report.added.length > 0 && (
						<section className={c('part')}>
							<details>
								<summary>
									<h2>New people ({report.added.length.toLocaleString()})</h2>
								</summary>
								<ul className={c('plain cols')}>
									{report.added.map((a) => (
										<li key={a.xref}>
											{a.name} <span className={c('muted')}>{a.life}</span>
										</li>
									))}
								</ul>
							</details>
						</section>
					)}

					{report.filled.length > 0 && (
						<section className={c('part')}>
							<details>
								<summary>
									<h2>Details filled in ({report.filled.length.toLocaleString()})</h2>
								</summary>
								<p className={c('muted')}>Only blanks are filled. Nothing already in the tree is replaced.</p>
								<ul className={c('plain')}>
									{report.filled.map((f, i) => (
										<li key={i}>{f}</li>
									))}
								</ul>
							</details>
						</section>
					)}

					{report.conflicts.length > 0 && (
						<section className={c('part')}>
							<h2>Differences ({report.conflicts.length})</h2>
							<p className={c('muted')}>The file and the tree disagree here. The tree is kept as it is; you can edit these people afterwards.</p>
							<ul className={c('plain')}>
								{report.conflicts.map((x, i) => (
									<li key={i}>{x}</li>
								))}
							</ul>
						</section>
					)}

					<div className={c('actions')}>
						<button
							type="submit"
							className={c('primary')}
							name="intent"
							value="confirm"
							formMethod="post"
							formEncType="application/x-www-form-urlencoded"
							disabled={merging}
						>
							Merge into the tree
						</button>
						<button type="submit" className={c('secondary')}>Update preview</button>
						<Link to="/import">Cancel</Link>
					</div>
				</Form>
			</>
		);
	}

	return (
		<>
			<title>Review the merge · Family Tree Manager</title>
			{body}
		</>
	);
}
