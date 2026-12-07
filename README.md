<img src="assets/icon.svg" width="64" height="64" alt="">

# Family Tree

A private family-tree website. Import a GEDCOM (`.ged`) file, browse and edit the tree, and let relatives register
with their name and date of birth.

**Stack:** SvelteKit 3 (Svelte 5) · SQLite (better-sqlite3) · Node 22 · Docker + Caddy (automatic HTTPS).

## Who can do what

| Person | Access |
| --- | --- |
| Registers and their name + date of birth **match a person in the tree**, age 18+ | Active immediately, **can edit** |
| Matches a person in the tree, **under 18** | Active immediately, **read-only** |
| **No match** (or an ambiguous match) | **Pending** until an admin approves, then read-only (admin can promote to editor) |
| Administrator (`ADMIN_EMAIL`, or `npm run make-admin`) | Everything, plus import, user management, delete people, activity log |

Rules that are enforced on the server for every request (`src/lib/permissions.ts`):

- Anyone under 18 is read-only **whatever their stored role is**. Age is recomputed from their date of birth each request.
  If they are linked to a person in the tree, the *younger* of the registered and in-tree birth dates is used.
- Pending and disabled accounts can read nothing.
- Name + date of birth are used only to *find your profile* at registration. Sign-in uses email + password (scrypt-hashed).

> **Know the trade-off.** Anyone who knows an adult relative's exact name and birthday can register as them and, with
> `AUTO_APPROVE_MATCHED=true`, gets edit rights immediately. Set `AUTO_APPROVE_MATCHED=false` to make an admin approve every
> new account. Edits are recorded in the activity log (`/admin/activity`) and the whole tree can be downloaded as GEDCOM
> from `/export.ged` for backup.

## Run locally

```bash
npm install
ADMIN_EMAIL=you@example.com npm run dev
```

Open the site, register with `ADMIN_EMAIL`'s address (you become the admin), then go to **Import** and upload a `.ged` file.
Data lives in `./data/family.db`.

```bash
npm test         # GEDCOM parser, date parsing and permission rules
npm run check    # type check
```

## Deploy to family.example.com

1. Point a DNS `A`/`AAAA` record for `family.example.com` at your server, and open ports 80 and 443.
2. On the server (needs Docker):
   ```bash
   git clone <this repo> && cd <repo>
   cp .env.example .env     # set ADMIN_EMAIL (and DOMAIN if different)
   docker compose up -d --build
   ```
3. Caddy obtains a Let's Encrypt certificate automatically. Visit `https://family.example.com`, register with
   `ADMIN_EMAIL`, and import your GEDCOM.

Back up the `family-data` Docker volume (it holds `family.db`) or periodically download `/export.ged`.
Already registered but not an admin? `docker compose exec app npm run make-admin -- you@example.com`.

If you already run a reverse proxy, drop the `caddy` service and proxy to the `app` container on port 3000. Keep
`ORIGIN`, `ADDRESS_HEADER` and `XFF_DEPTH` set to match your proxy.

## The tree map

The home page shows the **whole tree** as one pannable, zoomable map, split into family branches named after their
most common surname (e.g. "Halvorsen", "Vance", "Nordby (Olaf)"). Pick a branch from the families menu to zoom
into it (`/?family=ID`), search to jump to anyone, or click a person for their relationship to you, close family,
life events and memories. A dashed box is someone who is drawn for real in another branch; click it to go there.
"Only their ancestors & descendants" narrows the map to one person's line (`/?focus=ID`); `/?at=ID` opens the map
at that person.

## Adoption, step-parents, fostering and guardians

Every child–parent link has a type: **birth**, **adopted**, **step**, **foster** or **guardian**, set separately for
each parent. So a child can have birth parents, adoptive parents, a stepmother and a stepfather at once, and a
step-parent adoption is recorded exactly (stepfather "adopted", mother still "birth").

- **Adding**: "Add a parent" and "Add a child" ask for the relationship. A step-parent, foster parent, guardian or
  adoptive step-parent can be marked as the *partner of* one of the child's parents, so the child hangs from that
  couple on the tree. "Stepchild" on "Add a child" means your partner's child.
- **Changing**: on a profile, each parent and child link has a small menu to change its type.
- **Wording**: adoptive mother, adopted son, stepfather, stepdaughter, stepbrother, foster sister, guardian, ward.
  Adopted children are family in every direction ("grandmother (by adoption)"); step, foster and guardian links only
  name the direct relationship, so a step-parent's parents are not your grandparents.
- **Map**: adopted children hang from a dashed line, step/foster/guardian links from a dotted one. Someone with two
  families is drawn once (with their adoptive family, else birth, step, guardian, foster) and appears as a faded
  stand-in under the other; click it to jump.
- **GEDCOM**: read from `FAMC › PEDI`, `CHIL › _FREL/_MREL` (Ancestry, Family Tree Maker, RootsMagic) and
  `ADOP › FAMC › ADOP HUSB|WIFE|BOTH`; written back as `PEDI` and `_FREL/_MREL`. A merge adds adoptive or step
  families next to birth parents, but never a second set of birth parents.

## Memories

Any approved adult can share a **story** (rich text), a **photo** or a **video** about one or more people. Members
under 18 can read but not post. Authors can edit or delete their own; admins can remove any. Photos are re-encoded
(max 2560 px, location data removed; the original isn't kept), HEIC must be converted first, and videos are stored
as uploaded (up to 500 MB). Uploads live in `UPLOAD_DIR` (default `/data/uploads`), so back up the whole `/data`
volume.

## GEDCOM import notes

- Supports GEDCOM 5.5/5.5.1 (UTF-8, UTF-16, and ANSI/Windows-1252). ANSEL accents are approximated.
- Imports names, nicknames, sex, birth, death, occupation, notes, families (partners, marriage, children), every
  other life event or fact (baptism, burial, residence, military, education, custom facts…) and the file names of
  photos the file refers to (the pictures themselves aren't in a GEDCOM file). These show as a **Life** timeline on
  each profile and in the map's info card, and are included in **Export**.
- Deliberately not imported: social security numbers, addresses, phone numbers and emails. Sources/citations are
  not imported yet.
- When the tree already has people, **Merge** (the default) matches people already in the tree — by name and birth
  date, then through relatives already matched, allowing spelling variants like Nickolas/Nicholas — and shows a
  review page before anything is saved. You can untick wrong matches. A merge only fills blanks and adds new people,
  relationships and events; it never overwrites, and it never gives someone a second set of parents (those
  differences are listed instead). Merging the same file twice adds nothing.
- **Add everyone as new people** appends the file as-is (for an unrelated family).

## I built this because I really really really am tired of crappy family tree software.

Host it yourself. Live. Breathe. Build. Remember. Don't ever forget those you love.
