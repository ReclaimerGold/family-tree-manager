<img src="assets/icon.svg" width="64" height="64" alt="">

# Family Tree Manager

by [Ferrix Systems](https://ferrix.systems)

Your family's tree, on your own server. Nobody's selling it, nobody's mining it, and nobody's charging you a monthly
fee to look at your own grandma.

Import a GEDCOM (`.ged`) file from whatever you've been using, then browse it as one big map, fix it up, and let your
relatives sign up with their name and date of birth. They find themselves in the tree, add photos and stories, and
the whole thing slowly turns into something worth keeping.

![The whole tree as one map you can pan and zoom](docs/screenshots/tree.png)

**Stack:** React 19 + React Router 8 · SQLite (better-sqlite3) · Node 22 · Docker + Caddy (automatic HTTPS).

## What's in it

- **A real map of the whole tree.** Pan, zoom, jump to anyone, split into family branches.
- **Profiles that feel like people.** Profile pictures, life events, nicknames, hair and eye color, couple status
  (married, engaged, divorced…), and every relationship worded the way you'd actually say it.
- **Memories.** Stories, photos and videos, tagged to the people they're about, dated as loosely or as exactly as you
  remember them. Up to 20 photos in one memory, each with its own caption.
- **Places.** Tag where a memory happened, found on Google Maps or written in your own words ("Grandma's kitchen"),
  then see every memory on one map of the family's places.
- **Pets.** The dog you grew up with counts. Pets get their own pages, their own memories, a spot on their owners'
  profiles and on the map, and who had them when. The ones who've crossed the Rainbow Bridge get a little 🌈.
- **Print or save as PDF.** One person, a family, a whole branch, or everyone: cover page, chart, directory, profiles
  and memories, laid out for paper.
- **Adoption, step-parents, fostering and guardians** done properly, not bolted on.
- **"Dates to check".** A list of everyone whose dates don't add up, so you can clean up the mess your old software
  left behind.
- **A "How it works" tour** in the header, with chapters and a bit of quiet piano, so nobody has to ask you how to
  use it.
- **GEDCOM in and out.** Merge files without wrecking what's there, and download everything as `/export.ged` any time.

## Screenshots

The people in these screenshots are made up. Import [`docs/screenshots/sample-family.ged`](docs/screenshots/sample-family.ged)
to try the app with the same family.

**A profile:** life events, every relationship in words, a divorce, a remarriage and an adopted son.

![Lars Halvorsen's profile with his life timeline and family](docs/screenshots/profile.png)

**Everyone, with how they're related to you**, and filters for the living, the deceased, under-18s and dates to check.

![The people list, each card labelled with how that person is related to you](docs/screenshots/people.png)

**Memories:** stories, photos and videos, each tagged to the people it's about.

![Stories shared about members of the family](docs/screenshots/memories.png)

**Print or save as PDF:** pick a person and how much of the family, and the preview shows the pages.

![The print page with its options and the cover page preview](docs/screenshots/print.png)

**On a phone:**

<img src="docs/screenshots/mobile-profile.png" width="320" alt="Astrid Nordby's profile on a phone, with the bottom navigation bar">

## Who can do what

Relatives sign themselves up. If they match someone in the tree, they're in. If they don't, you decide.

| Person | Access |
| --- | --- |
| Registers and their name + date of birth **match a person in the tree**, age 18+ | Active immediately, **can edit** |
| Matches a person in the tree, **under 18** | Active immediately, **read-only** |
| **No match** (or an ambiguous match) | **Pending** until an admin approves, then read-only (admin can promote to editor) |
| Administrator (`ADMIN_EMAIL`, or `npm run make-admin`) | Everything, plus import, user management, delete people, activity log |

These are checked on the server for every request (`src/lib/permissions.ts`):

- Anyone under 18 is read-only **whatever their stored role is**. Age is recomputed from their date of birth each request.
  If they're linked to a person in the tree, the *younger* of the registered and in-tree birth dates is used.
- Pending and disabled accounts can read nothing.
- Name + date of birth are only used to *find your profile* at registration. Sign-in is email + password (scrypt-hashed).

> **Know the trade-off.** Anyone who knows an adult relative's exact name and birthday can register as them and, with
> `AUTO_APPROVE_MATCHED=true`, gets edit rights immediately. Set `AUTO_APPROVE_MATCHED=false` to make an admin approve every
> new account. Edits are recorded in the activity log (`/admin/activity`), and the whole tree can be downloaded as GEDCOM
> from `/export.ged` for backup.

## Run locally

```bash
npm install
ADMIN_EMAIL=you@example.com npm run dev
```

Open the site, register with `ADMIN_EMAIL`'s address (that makes you the admin), then go to **Import** and upload a
`.ged` file. Data lives in `./data/family.db`.

```bash
npm test         # GEDCOM, dates, kinship, merge, permissions, print and more
npm run check    # type check
npm run build && npm start   # the production server (server.js) on port 3000
```

## Deploy to family.example.com

You need a server with Docker and a domain. That's it.

1. Point a DNS `A`/`AAAA` record for `family.example.com` at your server, and open ports 80 and 443.
2. On the server:
   ```bash
   git clone <this repo> && cd <repo>
   cp .env.example .env     # set ADMIN_EMAIL (and DOMAIN if different)
   docker compose up -d --build
   ```
3. Caddy gets a Let's Encrypt certificate on its own. Visit `https://family.example.com`, register with
   `ADMIN_EMAIL`, and import your GEDCOM.

**Back it up.** The `family-data` Docker volume holds the database *and* every uploaded photo and video, so back up
the whole thing. Downloading `/export.ged` now and then doesn't hurt either.

Already registered but not an admin? `docker compose exec app npm run make-admin -- you@example.com`.

Already running a reverse proxy? Either keep Caddy behind it with `SITE_ADDRESS=:80` in `.env` (your proxy handles
HTTPS and sends plain http to port 80; Caddy trusts its `X-Forwarded-*` headers from private addresses), or drop the
`caddy` service and proxy to the `app` container on port 3000, with `ORIGIN`, `ADDRESS_HEADER` and `XFF_DEPTH` set
to match your proxy.

On a host like Ferrix that runs the stack behind its own HTTPS proxy, set `SITE_ADDRESS=:80` and `DOMAIN` to the
address people visit. Without it Caddy redirects every request to https, the proxy sends it back as http, and the
browser stops with "too many redirects".

## The tree map

The home page is the **whole tree** as one map you can pan and zoom, split into family branches named after their
most common surname (e.g. "Halvorsen", "Vance", "Nordby (Olaf)"). Pick a branch from the families menu to zoom
into it (`/?family=ID`), search to jump to anyone, or click a person for how they're related to you, their close
family, life events and memories. A dashed box is someone who's drawn for real in another branch; click it to go
there. "Only their ancestors & descendants" narrows the map to one person's line (`/?focus=ID`), and `/?at=ID`
opens the map at that person.

## Profiles and profile pictures

Click the big circle on a profile to add a picture, then drag and zoom it to fit. Editors can set anyone's picture;
everyone else can set their own. It shows up on the profile, on the map, next to memories, and in print.

Life events, facts and details (birth, death, burial, military, education, residence, hair and eye color, religion…)
all use the same date rules, so "about 1890", "Mar 1902" and "14 Jul 1995" all work and sort properly. Partners carry a
status: married, partners, engaged, separated, divorced, former, or unknown.

## Adoption, step-parents, fostering and guardians

Real families are complicated. Every child–parent link has a type: **birth**, **adopted**, **step**, **foster** or
**guardian**, set separately for each parent. So a child can have birth parents, adoptive parents, a stepmother and
a stepfather at once, and a step-parent adoption is recorded exactly (stepfather "adopted", mother still "birth").

- **Adding**: "Add a parent" and "Add a child" ask for the relationship. A step-parent, foster parent, guardian or
  adoptive step-parent can be marked as the *partner of* one of the child's parents, so the child hangs from that
  couple on the tree. "Stepchild" on "Add a child" means your partner's child.
- **Changing**: on a profile, each parent and child link has a small menu to change its type.
- **Wording**: adoptive mother, adopted son, stepfather, stepdaughter, stepbrother, foster sister, guardian, ward.
  Adopted children are family in every direction ("grandmother (by adoption)"); step, foster and guardian links only
  name the direct relationship, so a step-parent's parents aren't your grandparents.
- **Map**: adopted children hang from a dashed line, step/foster/guardian links from a dotted one. Someone with two
  families is drawn once (with their adoptive family, else birth, step, guardian, foster) and appears as a faded
  stand-in under the other; click it to jump.
- **GEDCOM**: read from `FAMC › PEDI`, `CHIL › _FREL/_MREL` (Ancestry, Family Tree Maker, RootsMagic) and
  `ADOP › FAMC › ADOP HUSB|WIFE|BOTH`; written back as `PEDI` and `_FREL/_MREL`. A merge adds adoptive or step
  families next to birth parents, but never a second set of birth parents.

## Memories

This is the part that matters most. Names and dates are a tree; the stories are the family.

Any approved adult can share a **story** (rich text), a **photo** or a **video** about one or more people. Members
under 18 can read but not post. Authors can edit or delete their own; admins can remove any.

**When did it happen?** is optional, and you pick how sure you are:

- **Approximate**: "1995", "Mar 1978", "about 1960", "before 1900".
- **Exact**: a real date and time, like 14 Jul 1995, 2:30 pm.
- **In words**: "summer 1978", "the winter Grandpa got the boat".

**Where was it?** is optional too. Search Google Maps for a place, an address or a town, then rename it to what the
family calls it ("Grandma's farm"); the pin stays where Google put it. Or keep your own words without a pin. The
place shows on the memory, and **Places** (from the Memories page, or "places on the map" on someone's profile)
puts every memory with a pin on one map, with a list of every place beside it.

Google Maps is off until you give it a key (see [Google Maps](#google-maps)); until then places are just names, and
the Places page is a list.

Photos are re-encoded (max 2560 px, location data removed; the original isn't kept), HEIC must be converted first,
and videos are stored as uploaded (up to 500 MB). Uploads live in `UPLOAD_DIR` (default `/data/uploads`), so back up
the whole `/data` volume.

### Google Maps

The place search and the map use Google's **Maps JavaScript API** and **Places API (New)**, which need a browser
key. Google gives a monthly free allowance that a family site is very unlikely to go past, but it needs a billing
account on file.

1. In the [Google Cloud console](https://console.cloud.google.com/), make (or pick) a project with billing set up.
2. Under **APIs & Services → Library**, enable **Maps JavaScript API** and **Places API (New)**.
3. Under **APIs & Services → Credentials**, create an **API key**. Restrict it: **Website restrictions** with your
   address (`https://family.example.com/*`, plus `http://localhost:5173/*` for development), and **API
   restrictions** to the two APIs above.
4. Put it in `.env` as `GOOGLE_MAPS_API_KEY=...` and run `docker compose up -d` again (or set it before `npm run dev`).

The key reaches the browser (that's how Google's maps work), so the website restriction is what keeps anyone else
from using it; only approved members are sent it. Google sees the searches typed into the place box and the map
being viewed, nothing else: memories, names and photos never go to Google.

## Print or save as PDF

Sometimes you want it on paper: for a reunion, a funeral, or a relative who'll never log in. Use **Print** on a
profile, **Print this branch** on the map, or **Print or save as PDF** in the account menu.

Choose who's included (one person, their family, ancestors, descendants, their whole tree, or everyone) and what
goes in (cover, chart, directory, profiles, memories). Then pick paper size and orientation. Big charts can be split
across pages. Your browser's print dialog does the rest; choose "Save as PDF" there.

## GEDCOM import notes

- Supports GEDCOM 5.5/5.5.1 (UTF-8, UTF-16, and ANSI/Windows-1252). ANSEL accents are approximated.
- Imports names, nicknames, sex, birth, death, occupation, notes, families (partners, marriage, children), every
  other life event or fact (baptism, burial, residence, military, education, custom facts…) and the file names of
  photos the file refers to (the pictures themselves aren't in a GEDCOM file). These show as a **Life** timeline on
  each profile and in the map's info card, and are included in **Export**.
- Deliberately *not* imported: social security numbers, addresses, phone numbers and emails. Sources/citations
  aren't imported yet.
- When the tree already has people, **Merge** (the default) matches people already in the tree (by name and birth
  date, then through relatives already matched, allowing spelling variants like Nickolas/Nicholas) and shows a
  review page before anything is saved. You can untick wrong matches. A merge only fills blanks and adds new people,
  relationships and events. It never overwrites, and it never gives someone a second set of parents (those
  differences are listed instead). Merging the same file twice adds nothing.
- **Add everyone as new people** appends the file as-is (for an unrelated family).

## Credits

The tour's music is J.S. Bach's Prelude No. 1 in C major (BWV 846), a [Musopen](https://musopen.org) recording
released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/) via
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:JS_Bach_-_Well_Tempered_Clavier_-_Prelude_in_Fugue_No.1_in_C_major.ogg).
No strings attached, which is exactly how family music should be.

## License

Family Tree Manager is free software: you can use it, change it and share it under the terms of the
[GNU Affero General Public License](LICENSE), version 3 or (at your option) any later version. It comes with no
warranty.

In short: run it for your family as you like. If you change it and let other people use your changed version over
the web, you have to offer them its source code under the same license (section 13 of the AGPL). A link to your fork
on the site is enough.

The tour music has its own terms (CC0, see Credits above).

## I built this because I really really really am tired of crappy family tree software.

Host it yourself. Live. Breathe. Build. Remember. Don't ever forget those you love.
