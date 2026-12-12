# Torray Student

**Satu ruang. Banyak kemungkinan.** A complete student directory and academic planner built with Vite and vanilla JavaScript. The workspace works immediately with fictional local data, while preserving the existing optional Supabase account integration.

## What you can do

- **Overview:** student and task totals, completion progress, upcoming work, interactive deadline calendar, and recent records. All figures come from the current workspace.
- **Student directory:** create, edit, delete with confirmation; search names, NIM, email, and department; combine department and status filters. NIM is unique per workspace, case-insensitively.
- **Academic planner:** create and edit tasks, course notes, optional deadlines, and the existing three statuses. Complete/reopen work, filter overdue tasks, and inspect deadlines from the calendar and notification panel.
- **CSV import:** preview and validate up to 500 rows before importing. Duplicate NIMs, malformed columns, invalid email/status, and invalid departments block the import. A downloadable template is included.
- **CSV export:** export the filtered directory or all students. Spreadsheet formula prefixes are neutralized.
- **Profile and programs:** edit the workspace identity and inspect student counts by program. Program cards open the matching directory filter.
- **JSON backup and recovery:** export students, tasks, and profile. In local mode, import a validated JSON backup, preview counts, then confirm replacement. Cloud records are never modified by local recovery.
- **Quick search:** `Ctrl+K` / `⌘K` searches students and tasks. `Escape` closes the dialog.
- **Accessible interaction:** labeled controls, native keyboard-accessible dialogs, skip link, focus states, reduced-motion support, responsive mobile navigation, and readable text contrast.
- **Account access:** email/password sign-in, registration, password reset, session restoration, and sign-out. Cloud data clears from the UI on a sign-out from another tab.

The visual design uses an ink and lavender palette, self-hosted variable fonts, purpose-built SVG icons, and a CSS notebook illustration. It does not depend on Google Fonts, an icon CDN, or a remotely imported JavaScript SDK.

## Run

Use Node.js **20.19+** (Node 22 recommended).

```bash
npm ci
npm run dev
```

```bash
npm test       # validation, deadlines, CSV, backup, storage failure behavior
npm run build # production build, including legacy route redirects
npm run preview
```

The output is `dist/`. The relative Vite base supports a static host or a repository subpath. Deploy `dist/`, not the source root. Existing `home.html` links continue to the current app. `preview.html` opens an isolated fictional demo (`?demo=1`) instead of automatically resuming a cloud session.

## Local mode

A first visit opens a usable workspace with **six fictional student records and five illustrative tasks**. All identifiers start with `DEMO-`; example email addresses use `example.com`. Task courses and descriptions are examples, not real lecturer instructions. No real name or NIM is hard-coded into the interface or public preview.

Local data persists in this browser through `localStorage`. It is not encrypted or synchronized across devices. Export a backup before clearing browser data. You can load fresh examples or start empty from **Pengaturan**; both require confirmation. Corrupt stored data is preserved until the user explicitly restores or resets it. Storage/quota failures display an error instead of pretending the save succeeded.

The normal workspace and public demo have different localStorage keys. Logging in does not upload local data. Logging out returns to the unchanged local workspace. CSV can move a student directory between modes after review; JSON recovery is intentionally local-only.

## Supabase configuration and compatibility

The original deployment's **browser-safe project URL and publishable key** remain as defaults in `src/lib/supabase.js` so existing accounts continue to point to the same project. These public values are not service-role credentials. Application data protection must be enforced by PostgreSQL Row Level Security.

To use a different project, copy `.env.example` to `.env` and set **both** values:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-browser-publishable-key
VITE_DISABLE_CLOUD=false
```

For a local-only deployment, set `VITE_DISABLE_CLOUD=true` before building. Do not put a service-role key in a `VITE_*` variable: Vite client variables are public.

The frontend preserves these existing tables and field names:

| Table              | Fields used by the UI                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `student_records`  | `id`, `user_id`, `nim`, `full_name`, `department`, `email`, `status`, `created_at`                    |
| `student_profiles` | `user_id` (unique), `full_name`, `nim`, `study_program`, `email`                                      |
| `academic_tasks`   | `id`, `user_id`, `title`, `course_name`, `description`, `status`, `is_demo`, `due_date`, `created_at` |

Student status values remain `Aktif`, `Cuti`, and `Lulus`. Task status values remain `Belum dikerjakan`, `Sedang dikerjakan`, and `Selesai`. Writes include the authenticated `user_id`. Profile updates use an upsert on `user_id`.

`supabase/migrations/001_student_workspace.sql` is a **reference schema for a new project**, with ownership policies, constraints, indexes, and an optional database audit trigger. **It has not been applied to the existing live project.** Existing schemas and policies must be compared before adapting it; do not assume that a newly supplied migration has already changed production. Other permissive policies must be reviewed because PostgreSQL policies can combine with OR.

In Supabase Auth, configure the application's site URL and allowed redirect URLs for email confirmation and password recovery. If email confirmations are enabled, registration requires the user to open the confirmation email. Cloud errors remain visible with a retry action. Cloud table CRUD and cross-account isolation require authenticated integration testing against the target project; local verification does not prove production RLS configuration.

## Scope and practical limits

- Deadline reminders are shown **inside the app**. There is no background scheduler, push notification service, or email reminder delivery.
- Local history records the latest 30 actions. The cloud notification panel does not pretend to display a database audit history; server-side audit logs can be queried by their owner if the schema's trigger is installed.
- A local JSON restore is limited to 5 MB and 5,000 student/task records per collection. CSV import is limited to 1 MB and 500 rows.
- Cloud rows load in owner-scoped pages with exact row counts, so Supabase's response cap does not silently truncate the directory. The workspace supports up to 5,000 records per collection; larger datasets show an explicit error rather than partial totals.
- Custom programs are not accepted silently. The supported five programs are defined centrally in `src/lib/domain.js`.

## Structure

```text
src/
  main.js             UI, navigation, dialogs, user flows and cloud operations
  styles.css          responsive design system and layouts
  lib/
    domain.js         pure validation, search, dates, CSV and backup contracts
    store.js          local persistence and downloads
    supabase.js       SDK configuration
    icons.js          consistent SVG icons
  assets/fonts/       self-hosted DM Sans and Manrope variable fonts
public/
  favicon.svg
  fonts/              original font licenses
supabase/migrations/  reference SQL, never run by the client
tests/                meaningful domain and persistence tests
```

## Validation

`npm test` includes student validation/duplicate protection, compound filtering, real calendar dates, deadline states/order, quoted CSV parsing, import errors, formula-safe exports, JSON round-trips and corrupt data, demo privacy, persistence, and quota failures. CI runs these tests and a production build with `npm ci` and uploads the build artifact.

Vite is pinned to patched **6.4.6**. The dependency audit performed for this release reported **zero known vulnerabilities**. Browser review covers desktop/mobile navigation and the student/task lifecycle; authenticated production mutations were not performed as part of that review.

Fonts: DM Sans by Colophon Foundry and Manrope by Mikhail Sharanda, distributed under the SIL Open Font License. Original license texts are included under `public/fonts/`.
