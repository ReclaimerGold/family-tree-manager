/**
 * Component styles, scoped the way Svelte scoped them.
 *
 * Each component keeps its styles in `Name.module.css` and builds class lists with `scoped(styles)`:
 *
 *   import styles from './Card.module.css';
 *   const c = scoped(styles);
 *   <div className={c('card', { on: open }, sex && `sex-${sex}`)}>
 *
 * Every class keeps its plain name (so global rules in app.css still apply, exactly as before) and also gets the
 * module's private name when the module styles it (so this component's rules only reach this component's elements).
 */
type ClassArg = string | false | null | undefined | 0 | Record<string, unknown>;

export function scoped(styles: Readonly<Record<string, string>>) {
	return (...args: ClassArg[]): string => {
		const out: string[] = [];
		const add = (name: string) => {
			out.push(name);
			const local = styles[name];
			if (local) out.push(local);
		};
		for (const a of args) {
			if (!a) continue;
			if (typeof a === 'string') {
				for (const n of a.split(/\s+/)) if (n) add(n);
			} else for (const [k, v] of Object.entries(a)) if (v) add(k);
		}
		return out.join(' ');
	};
}

/** Class list without a module: `cx('btn', { on })`. */
export const cx = scoped({});
