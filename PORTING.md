# Porting from SvelteKit to React Router (temporary notes — delete when the port is done)

The Svelte originals are gone from this branch. Read them from `main`:

```bash
git show 'main:src/routes/(app)/people/[id]/+page.svelte'
git show main:src/lib/MemoryCard.svelte
```

The goal is the **same app**: same markup, same classes, same styles, same behaviour, same wording. Don't redesign,
don't "improve" copy, don't drop features. When the original does something subtle (a comment explains why), keep it.

## Layout

| SvelteKit | Here |
| --- | --- |
| `src/routes/(app)/people/[id]/+page.svelte` + `+page.server.ts` | `src/routes/people.$id.tsx` (loader, action and component in one file) |
| `src/lib/Foo.svelte` | `src/lib/Foo.tsx` (+ `src/lib/Foo.module.css` if it had a `<style>`) |
| route-local component (`admin/users/MemberCard.svelte`) | `src/routes/admin.users.MemberCard.tsx` |
| `static/` | `public/` |
| `+layout.svelte` (header, nav, menu) | `src/root.tsx` — done |
| `(app)/+layout.server.ts` (members only) | `src/routes/members.tsx` middleware — done; every page under it is already guarded |

Route table: `src/routes.ts`. Already ported and good to copy from: `src/root.tsx`, `src/routes/login.tsx`,
`src/routes/register.tsx`, `src/routes/pending.tsx`, `src/lib/AuthShell.tsx`, `src/lib/DateField.tsx`,
`src/lib/PersonPicker.tsx`, and the resource routes (`api.*.ts`, `media.$file.ts`, `logout.ts`).

## Server side

```ts
import { getUser, getCookies, getClientAddress } from '#lib/server/context.ts';   // locals.user, cookies, getClientAddress()
import { error, fail, redirect, json } from '#lib/server/http.ts';               // same names and arguments as @sveltejs/kit
import type { Route } from './+types/people.$id';

export function loader({ params, request, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const url = new URL(request.url);            // SvelteKit's `url`
	...
	return { person, ... };                      // plain object, like `load`
}
```

**Named actions** (`?/setPhoto`, `?/addRelative`) become one `action` that switches on an `intent` field:

```ts
export async function action({ request, params, context }: Route.ActionArgs) {
	const user = requireReader(getUser(context));
	const fd = await request.formData();          // read the body ONCE, pass fd to the branch
	switch (fd.get('intent')) {
		case 'setPhoto': ...
		case 'addRelative': ...
	}
	error(400, 'Unknown action');
}
```

In forms: `<input type="hidden" name="intent" value="setPhoto" />`, or `<button name="intent" value="setPhoto">`.
`fail(400, { error })` returns data the page reads with `useActionData()` / `fetcher.data`. `redirect(303, …)` and
`error(404, …)` throw, exactly as before.

**Memories**: every memory change (share, edit, delete) goes to the action of `/memories` (`src/routes/memories.tsx`),
whichever page the card or composer is on. After a fetcher action React Router re-runs the current page's loaders,
so the page updates by itself.

## Components

| Svelte | React |
| --- | --- |
| `let { a, b = 1 } = $props()` | `function X({ a, b = 1 }: Props)` — **keep the prop names** (`onpick`, `ondone`, `startOpen`…) so other files can rely on them |
| `$state` | `useState` (or `useRef` for values that don't render) |
| `$derived(...)` | a plain `const` in the body (`useMemo` only if it's expensive) |
| `$effect(() => …)` / `onMount` | `useEffect` — anything using `window`, `document`, `localStorage`, `matchMedia`, `innerWidth`… only inside effects or handlers: pages render on the server first |
| `untrack(() => value)` (read a prop once) | `useState(() => value)` initialiser |
| `{#key x}…{/key}` | `key={x}` on the element/component |
| `{#snippet name(a)}` / `{@render name(a)}` | a small function/component in the same file; `children` snippet → `children: ReactNode` |
| `bind:this={el}` | `const el = useRef<HTMLDivElement>(null)` + `ref={el}` |
| `bind:clientWidth` / `bind:clientHeight` | `useClientWidth(ref)` / `useClientHeight(ref)` from `#lib/hooks.ts` |
| `bind:value` | controlled input (`value` + `onChange`) — or `defaultValue` when only the form post needs it |
| `class:on={x}` | `className={c('chip', { on: x })}` (see CSS below) |
| `style:--k={k}` | `style={{ '--k': k } as React.CSSProperties}` |
| `{@html html}` | `dangerouslySetInnerHTML={{ __html: html }}` — only where the original used `{@html}` (server-sanitised) |
| `<svelte:head><title>` | render `<title>{…}</title>` anywhere in the page (React 19 moves it into `<head>`); it must be ONE string: `` {`${name} · Family Tree`} `` |
| `<svelte:window onkeydown>` | `useEffect` adding/removing a `window` listener |
| `page.data.user` | `useUser()` from `#lib/user.ts` (same fields: `given`, `surname`, `personId`, `photo`, `canEdit`, `canAdmin`, `canPost`…) |
| `page.url` / `page.params` | `useLocation()`, `useSearchParams()`, `useParams()` |
| `goto(url, opts)` | `const navigate = useNavigate(); navigate(url, { replace: true, preventScrollReset: true })` |
| `invalidateAll()` | `const { revalidate } = useRevalidator(); revalidate()` |
| `navigating.to` | `useNavigation().state !== 'idle'` |
| `afterNavigate(fn)` | `useEffect(fn, [location.key])` |
| `<a href="/people/1">` (internal) | `<Link to="/people/1">` — plain `<a>` reloads the whole page. Keep `<a>` for `/media/…`, `/export.ged`, `download` links and `#hash` jumps |

**Forms.** `<form method="POST" use:enhance>` becomes `<Form method="post">` (page-level: login, edit) or a
fetcher (`const f = useFetcher(); <f.Form method="post" action="/people/12">`) for small forms that live inside a
page (remove a link, change a status, delete a memory) — each keeps its own pending state and doesn't navigate.
`use:enhance` used to reset the form after a successful post: do that yourself where it matters (`formRef.current.reset()`
or a new `key`) once `fetcher.state === 'idle' && fetcher.data?.ok`. A `confirm()` before submitting stays in `onSubmit`
(`if (!confirm(…)) e.preventDefault()`). Programmatic posts (after an upload, etc.): `fetcher.submit(formData, { method: 'post', action })`.

## CSS (scoped, like Svelte)

Each component's `<style>` moves to `Name.module.css` next to it, unchanged, and class lists go through `scoped`:

```tsx
import { scoped } from '#lib/css.ts';
import styles from './MemoryCard.module.css';
const c = scoped(styles);
<article className={c('memory card', { mine: m.mine }, `kind-${m.kind}`)}>
```

`c()` keeps every class's plain name (so `app.css` rules still apply) and adds the module's private name when the
module styles that class — the same result as Svelte's scoping. Use `c()` for **every** className in the component
(it's harmless for classes the module doesn't style). Rules:

- **No bare element selectors at the top level of a module** — `h2 { … }`, `table { … }`, `td { … }`, `dl { … }` would
  leak to the whole site (Svelte scoped them; CSS Modules don't). Put them under a class the component owns:
  `.profile h2 { … }`, `.directory td { … }`.
- `:global(...)` works the same as in Svelte.
- Keyframes are local to the module automatically. A keyframe the markup names in an inline `style`
  (`animation-name: howit-cur2`) must be global: `@keyframes :global(howit-cur2) { … }` (Svelte's `-global-` prefix).
- `app.css` is global and unchanged. Don't edit it — if you think it needs a change, say so in your report.

## Running and checking your pages

Each porter has a port number `P` and a name `NAME` (given in your brief). Everything else is shared, so:

```bash
cd /home/rreiffenberger/.t3/projects/family-tree-maker-rfbr
cp /tmp/ftr/family.db /tmp/ftr-NAME.db                       # your own copy of the real data
TOKEN=$(node /tmp/ftr/dev-session.mjs /tmp/ftr-NAME.db)       # a signed-in session for the admin (user 1)
DATABASE_PATH=/tmp/ftr-NAME.db UPLOAD_DIR=/tmp/ftr/uploads VITE_CACHE_DIR=/tmp/vite-NAME \
  nohup npx react-router dev --port P > /tmp/ftr-NAME.log 2>&1 & echo $! > /tmp/ftr-NAME.pid
```

- The **old Svelte app** runs at http://localhost:3100 (real data, same people). Compare against it: same page, same
  size, side by side. Browser cookie for both: `session=$TOKEN` won't work on 3100 — use 3100 signed out, or with the
  token in `/tmp/ux-token` (already valid there).
- Screenshots / interaction: Playwright is installed in `/tmp/shot` (`import { chromium } from 'playwright-core'`,
  `executablePath: '/home/rreiffenberger/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome'`). Put your scripts
  in `/tmp/shot/NAME-*.mjs`. Look at the screenshots. Check the browser console for errors and hydration warnings.
  Check a phone width (390px) too, and dark mode (`colorScheme: 'dark'` on the context) where the page has its own styles.
- Exercise what the page does (submit the forms, open the menus/dialogs), not just that it renders. Your database is
  a throwaway copy, so changing data is fine.
- `npx vitest run` must still pass. `npm run typecheck` must have no errors **in your files** (others are being
  ported at the same time; ignore theirs).
- When you finish: `kill $(cat /tmp/ftr-NAME.pid)`.

## Working alongside the other porters

Five other porters are working in this same folder at the same time. So:

- Only create or edit the files listed in your brief. Don't touch `src/root.tsx`, `src/routes.ts`, configs,
  `package.json`, `app.css`, `src/lib/*.ts`, `src/lib/server/*`, or another porter's files. If something shared
  needs a change, describe it precisely in your report instead (or, for a server helper only your page uses,
  keep it in your route file).
- If you import a component someone else is porting, use the props of its Svelte original (or the stub that's there
  now). Don't write it yourself.
- No git commands that change anything (no commit, stash, checkout, reset, add). `git show main:…`, `git diff`,
  `git status` are fine.
- Don't install packages.
