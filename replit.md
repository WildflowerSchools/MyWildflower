# MyWildflower

## Overview

MyWildflower is the app Wildflower teacher leaders use to start and run their schools, and that Wildflower Foundation
staff use to support them: the network directory, the startup journey and open school checklist, school and personal
profiles, the knowledge library, the facilities toolkit, the board tool, and (on staging) planning, finance, families
and staff tools. It also serves a Claude connector at `/mcp`.

Read `AGENTS.md` first. Then `docs/architecture.md` (what runs where), `docs/ways-of-working.md` (pull requests and
releases) and `docs/lessons.md`.

## Rules for Replit Agent in this Repl

- **Do not write or change code here.** All code changes are pull requests on GitHub (`WildflowerSchools/MyWildflower`).
  This Repl pulls from GitHub. If something needs changing, describe it; do not edit files.
- Do only what you were asked: pull, build, run a named script, read logs, or read the database read-only.
- Pull with the recipe in `docs/ways-of-working.md` (Releasing). Never `git reset --hard` to an older commit, never
  push from here, and never merge `staging` into `main` or the reverse.
- Never run `npm run db:push` (drizzle-kit push). Platform SQL is applied with `npm run db:platform`.
- Do not publish unless the person asked for this publish.
- On the staging Repl, settings go in Secrets only (`docs/staging.md`).

## User preferences

Preferred communication style: simple, everyday language.

## Stack (short)

- Server: Node.js 20, Express, TypeScript (ES modules), one process; production runs the bundle `dist/index.js`.
- Front ends: the MyWildflower website (Next.js, `mywildflower-site/`) at the root; the platform screens (React, Vite,
  wouter, Tailwind, shadcn/ui, `client/`) at `/facilities` and `/board`.
- Database: Postgres, schemas `mywildflower`, `platform`, `wisdom` (and `public` for an older prototype at `/fullapp`).
- Outside systems: Field Guide (system of record for people and schools), SendGrid, Replit App Storage, OpenAI, Google
  Drive, and on staging QuickBooks, Stripe, Gusto and Transparent Classroom.
