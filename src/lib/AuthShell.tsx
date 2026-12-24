import type { ReactNode } from 'react';
import Credit from './Credit.tsx';
import { scoped } from './css.ts';
import styles from './AuthShell.module.css';

const c = scoped(styles);

/** The sign-in pages borrow the map's look: a little family on dotted paper above the form. */
export default function AuthShell({ title, lead = '', children }: { title: string; lead?: string; children: ReactNode }) {
	return (
		<div className={c('authpage')}>
			<div className={c('authcard')}>
				<div className={c('art')} aria-hidden="true">
					<svg className={c('lines')} viewBox="0 0 320 120">
						<path d="M110 38h100M160 38v26M80 64h160M80 64v16M240 64v16" />
					</svg>
					<span className={c('mini sex-M')} style={{ left: 46, top: 22 }}></span>
					<span className={c('mini sex-F')} style={{ left: 210, top: 22 }}></span>
					<span className={c('mini sex-F')} style={{ left: 16, top: 80 }}></span>
					<span className={c('mini sex-M you')} style={{ left: 176, top: 80 }}></span>
				</div>
				<div className={c('body')}>
					<h1>{title}</h1>
					{lead && <p className={c('muted lead')}>{lead}</p>}
					{children}
				</div>
			</div>
			<p className={c('credit')}>
				<Credit />
			</p>
		</div>
	);
}
