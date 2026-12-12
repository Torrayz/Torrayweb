# Release verification — Torray Student 3.0

Verified on 12 December 2026. Testing used fictional local data and mocked cloud responses. No live Supabase record was created, edited, or deleted, and the reference SQL migration was not applied to the existing project.

## Automated checks

- **18/18 Node tests passed** (`npm test`). These cover validated student/task input, compound directory search, duplicate NIMs, calendar date validation, deadline ordering/status, CSV parsing and import validation, spreadsheet formula safety, JSON backup validation, fictional seed data, corrupt storage preservation, quota failures, and owner-scoped cloud pagination.
- **Production build passed** (`npm run build`), including `home.html` and `preview.html` redirects, bundled Supabase SDK, and self-hosted WOFF2 fonts.
- **Dependency audit passed:** zero known vulnerabilities from `npm audit` at verification time. Vite was updated from 6.3.5 to the patched 6.4.6 release.
- **Whitespace check passed:** `git diff --check`.

## Independent browser verification

Chromium was used at **1440 × 1000** and **390 × 844**. The overview has no horizontal document overflow, broken images, unlabeled controls, page exceptions, failed network requests, or automated WCAG A/AA violations in the tested state. Student directory, tasks, departments, settings, and profile interaction were also inspected on desktop and mobile. The final task-header contrast issue was corrected and rechecked.

The local browser lifecycle suite passed **10 groups** covering:

1. Creating, finding, and editing a student.
2. Rejecting a duplicate NIM.
3. Exporting the currently filtered directory as CSV.
4. Rejecting invalid CSV, previewing valid CSV, and importing it.
5. Canceling and confirming student deletion.
6. Creating a task and marking it complete.
7. Preserving task state after reload.
8. Editing and deleting a task.
9. Editing the profile.
10. Global search and closing its dialog with Escape.

A separate browser suite passed **6 cloud boundary scenarios using mocked responses**, including preserving unreadable local storage, empty cloud state on failed initialization, refusing a write when no affected row is returned, clearing cached cloud data on sign-out, and ignoring a profile response that finishes after the session changes. Mocked tests verify the frontend's behavior; they do not prove the live project's authentication delivery or Row Level Security configuration.

## Preview assets

The committed screenshots use fictional seed data and show the actual application:

- [Desktop overview](docs/previews/desktop.jpg)
- [Mobile overview](docs/previews/mobile.jpg)

They are viewport captures, not invented mockups. Screenshots do not contain a real NIM, user email, or personal profile.

## Remaining deployment-dependent verification

Existing browser-safe project defaults are preserved. To validate the connected production service, use authorized test accounts to verify email confirmation/recovery, actual CRUD permissions, and two-account ownership isolation. The migration is a reference for new projects and requires comparison before applying to an existing database.

Reminders in this release are in-app deadline indicators. No push notification or email reminder delivery is claimed. Static output can be deployed from `dist/`; publishing and merging are separate from this code verification.
