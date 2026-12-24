import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { scoped } from '#lib/css.ts';
import { recentActivity } from '#lib/server/activity.ts';
import { getUser } from '#lib/server/context.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import type { Route } from './+types/admin.activity';
import styles from './admin.activity.module.css';

const c = scoped(styles);

export function loader({ context }: Route.LoaderArgs) {
	requireAdmin(getUser(context));
	// The server's clock settings, so times render the same during hydration (then switch to the reader's own).
	const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
	return { entries: recentActivity(300), clock: { locale, zone: timeZone } };
}

const FILTERS = { changes: 'Changes to the tree', memory: 'Memories', members: 'Members', signin: 'Sign-ins', all: 'Everything' } as const;
type F = keyof typeof FILTERS;
const noop = () => () => {};

export default function Activity({ loaderData: data }: Route.ComponentProps) {
	const [filter, setFilter] = useState<F>('changes');
	const shown = data.entries.filter((e) => filter === 'all' || (filter === 'changes' ? e.kind === 'change' : e.kind === filter));

	// grouped by day, in the reader's own time zone (the server's until hydration is done, so both renders agree)
	const hydrated = useSyncExternalStore(noop, () => true, () => false);
	const locale = hydrated ? undefined : data.clock.locale;
	const timeZone = hydrated ? undefined : data.clock.zone;
	const dayKey = (iso: string) => new Date(iso).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone });
	const days: { day: string; items: typeof shown }[] = [];
	for (const e of shown) {
		const day = dayKey(e.at);
		if (days.at(-1)?.day !== day) days.push({ day, items: [] });
		days.at(-1)!.items.push(e);
	}
	const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone });
	const today = dayKey(new Date().toISOString());
	const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString());

	return (
		<>
			<title>Activity · Family Tree Manager</title>
			<div className={c('adminpage')}>
				<Link className={c('back')} to="/admin/users">← Members</Link>
				<h1>Activity</h1>
				<div className={c('chips')} role="group" aria-label="Show">
					{Object.entries(FILTERS).map(([k, label]) => (
						<button key={k} className={c('chipbtn', { on: filter === k })} aria-pressed={filter === k} onClick={() => setFilter(k as F)}>
							{label}
						</button>
					))}
				</div>

				{days.map((d) => (
					<section key={d.day} className={c('day')}>
						<h2>{d.day === today ? 'Today' : d.day === yesterday ? 'Yesterday' : d.day}</h2>
						<ol className={c('entries')}>
							{d.items.map((e) => (
								<li key={e.id} className={c('entry', e.kind)}>
									<time dateTime={e.at}>{time(e.at)}</time>
									<span>
										<strong>{e.who}</strong>{' '}
										{e.text.map((s, i) => (s.href ? <Link key={i} to={s.href}>{s.t}</Link> : s.t))}
									</span>
								</li>
							))}
						</ol>
					</section>
				))}
				{days.length === 0 && <p className={c('muted empty')}>Nothing here yet.</p>}
			</div>
		</>
	);
}
