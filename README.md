# Grant Tracker

A collaborative grant management web application designed to preserve institutional memory, document provenance, and workflow continuity between small-business owners and rotating consulting teams.

> This repository contains a sanitized portfolio version of an application originally developed for a small-business client through Emory Impact Investing Group. All demonstration data is fictional, and all client-identifying information has been removed.

## Problem & Motivation

Small-business owners pursuing non-dilutive grant capital often work alongside semester-based student consulting teams. While student consultants provide meaningful research and drafting capacity during a 12-to-14-week term, semester handoffs routinely break operational continuity:

- Grant eligibility assessments, funder feedback, and reasons a past application was declined disappear into personal spreadsheets and chat threads when a cohort rotates out.
- Working drafts drift across email attachments and shared folders, making it unclear which version was reviewed and which copy the owner should submit through a funder portal.
- Sensitive owner financial documents (such as tax returns or personal financial statements) are difficult to separate from shared reusable materials when everything lives in a single cloud folder.
- Access control degrades over time when former student team members retain links to shared documents after their engagement ends.

Grant Tracker addresses these failure modes by giving the business owner a single, owner-controlled system of record across grant cycles while allowing invited consultants to collaborate on drafts, checkpoints, and structured review rounds with explicit permission boundaries.

## Project Background

This application was originally designed and built through Emory Impact Investing Group (EIIG) to support a small-business client managing multi-cycle grant applications. This public repository is an independent, sanitized portfolio release containing only synthetic demonstration data for a fictional retail business ("Juniper Goods") and fictional `example.com` accounts. It does not imply official endorsement by Emory University or Emory Impact Investing Group.

Portions of the scaffolding, UI components, and OpenAPI boilerplate were developed using AI-assisted coding workflows, with manual architectural review, schema design, authorization enforcement, and end-to-end verification of all security and data-integrity paths.

## Key Features

- **Owner-controlled grant register**: Track applications across lifecycle stages (`considering`, `preparing`, `in_review`, `submitted`, `awarded`, `not_awarded`), fixed or rolling deadlines, priority levels, eligibility criteria, and funding-goal progress.
- **Structured review rounds**: Request targeted feedback on a specific working draft with a return date before internal checkpoints. Reviewers respond with status transitions (`in_progress`, `changes_suggested`, `ready`) and notes; the owner resolves rounds or opens follow-up rounds.
- **Document versioning & final-copy designation**: Upload drafts or link external/cloud documents, track version history, designate an explicit working draft, and enforce owner-only final-version and submitted-copy designation.
- **Reusable Resource Library with visibility tiers**: Store financial models, lease estimates, and narratives once and attach pinned versions across multiple applications. Financial and tax items default to `owner_only` visibility and are enforced server-side on both metadata and file download endpoints.
- **Spreadsheet import & full workbook export**: Preview and map columns from existing CSV/XLSX grant trackers with row-level duplicate detection and idempotent batch commits; owners can export the full workspace as a multi-sheet `.xlsx` workbook.
- **Activity history, checkpoints & threaded Q&A**: Preserve dated internal checkpoints, assigned questions, notifications, and an append-only per-application activity log across consulting terms.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Monorepo & Tooling | pnpm workspaces, TypeScript 5.9, esbuild, Vite 7 |
| Frontend | React 19, Tailwind CSS v4, Radix UI primitives, TanStack React Query, Wouter |
| Backend API | Node.js 24, Express 5, Zod 4, Pino structured logging, Documonster (XLSX/CSV) |
| API Contract | OpenAPI 3.1 (`packages/api-spec/openapi.yaml`) with Orval-generated React Query hooks and Zod validators |
| Database | PostgreSQL, Drizzle ORM (`packages/db`) |
| Authentication | Clerk (`@clerk/express`, `@clerk/react`) plus an explicit local `DEMO_AUTH` role-switcher for offline portfolio evaluation |
| File Storage | Local private filesystem adapter (`.local-uploads/`) with server-enforced membership and `owner_only` ACL checks |

## System Architecture

```mermaid
flowchart LR
  Browser["React + Vite Web Client\n(apps/web)"] -->|"REST JSON + Cookies\n(Orval React Query Hooks)"| API["Express 5 API Server\n(apps/api)"]
  API -->|"Auth & Live Status Check\n(Clerk or DEMO_AUTH)"| Auth["Identity & RBAC Middleware\n(requireAuthenticated / requireMember / requireOwner)"]
  Auth --> Routes["Domain Routers\n(workspace, dashboard, applications,\ndocuments, library, imports, storage)"]
  Routes -->|"Drizzle ORM"| PG[("PostgreSQL\n(16 relational tables)")]
  Routes -->|"Private File I/O\n(Visibility-Checked)"| Store[("Local Object Storage\n(.local-uploads/)")]
  Routes -.->|"Optional Per-User OAuth\n(AES-256-GCM Tokens)"| Cloud["Google Drive /\nMicrosoft 365 APIs"]
```

### Workspace Layout

```text
grant-tracker/
├── apps/
│   ├── api/                 # Express 5 REST API, RBAC middleware, XLSX import/export, storage routes
│   └── web/                 # React + Vite frontend with owner dashboard, register, detail view, library
├── packages/
│   ├── api-spec/            # OpenAPI 3.1 contract (source of truth)
│   ├── api-zod/             # Generated Zod request/response schemas
│   ├── api-client-react/    # Generated typed React Query hooks
│   └── db/                  # Drizzle ORM schema and synthetic seed script (src/seed.ts)
├── tests/
│   └── api.test.ts          # Automated API integration and authorization test suite
└── docs/screenshots/        # Sanitized screenshots captured from synthetic demo data
```

## Database Structure

The PostgreSQL schema (`packages/db/src/schema/`) consists of 16 normalized tables grouped into three domains:

- **Workspace & Access (`workspace.ts`)**: `workspace_settings`, `workspace_members`, `workspace_invitations`, `cloud_connections`.
- **Grant Applications & Collaboration (`applications.ts`)**: `applications` (with `version` column for optimistic concurrency control), `checkpoints`, `application_documents`, `document_versions`, `reviews`, `comments` (supports threaded replies via `parent_id`), `application_activity`.
- **Reusable Assets & Operations (`library.ts`)**: `library_items` (with `visibility`: `owner_only` | `workspace`), `library_versions`, `application_library_attachments` (supports `pinned_version_number` and `is_pinned_to_submission`), `notifications`, `import_batches` (unique `idempotency_key`).

Key relational constraints:
- Deleting an application cascades to its `checkpoints`, `application_documents`, `reviews`, `comments`, `application_activity`, and `application_library_attachments`.
- Member references on historical records (`lead_member_id`, `created_by_member_id`, `actor_member_id`, `uploaded_by_member_id`) use `ON DELETE SET NULL` alongside preserved `actor_name` text so historical audit trails remain intact across team rotations.
- `cloud_connections` enforces a unique index on `(member_id, provider)` so OAuth tokens are strictly scoped per individual user.

## Authentication & Permission Design

Access control is enforced on the server for every API and file-download route (`apps/api/src/lib/auth.ts`):

1. **Private by default**: Workspaces start unclaimed. The first owner claim can be locked to a verified email via `WORKSPACE_OWNER_EMAIL`. Subsequent consultants join only through single-use, email-bound, 7-day expiring invitation tokens.
2. **Immediate revocation**: `requireMember` queries `workspace_members.status === "active"` on every request rather than trusting long-lived JWT claims alone. Revoking a departing consultant at semester end immediately blocks API and file access (`403 REVOKED`).
3. **Role-based boundaries**:
   - **Owner (`requireOwner`)**: Manage team memberships and invitations, configure funding goals, designate final document versions, record portal submissions and financial outcomes, archive/restore applications, export full workbooks, and access `owner_only` Resource Library items.
   - **Consultant (`requireMember`)**: View shared applications and library items, create/edit grant records, upload/link drafts, manage checkpoints, respond to assigned review rounds, and participate in threaded Q&A.
4. **Local Demo Mode**: Setting `DEMO_AUTH=true` and `VITE_DEMO_AUTH=true` enables a role switcher (`Owner` / `Consultant`) backed by the synthetic seeded members (`maya@junipergoods.example.com` and `devon@consulting.example.com`) so reviewers can evaluate all RBAC boundaries locally without configuring external Clerk credentials.

## Technical Decisions & Tradeoffs

- **Optimistic concurrency control (`expectedVersion`) over pessimistic locking**: Grant records are edited infrequently by small teams, so row-level locks add unnecessary complexity. Instead, `applications.version` increments on every update and `PATCH /api/applications/:id` returns `409 Conflict` when a client submits a stale `expectedVersion`, allowing the UI to surface a conflict-resolution prompt rather than silently overwriting a teammate's edit.
- **Server-side RBAC on private file downloads**: Instead of exposing direct public bucket URLs, all uploaded files are served through `GET /api/storage/objects/*objectPath`, which checks active workspace membership and verifies that neither the `library_items` record nor any parent of a `library_versions` record is marked `owner_only` before streaming bytes. The tradeoff is slightly higher API bandwidth in exchange for strict revocation and visibility enforcement.
- **Per-user encrypted OAuth tokens**: Optional Google Drive and Microsoft 365 connections encrypt access and refresh tokens with AES-256-GCM (`encryptSecret`/`decryptSecret`) using a key derived from `TOKEN_ENCRYPTION_KEY` (falling back to `SESSION_SECRET`). Each user's token is only ever used for their own requests, preventing privilege escalation across shared cloud drives.
- **OpenAPI-first code generation**: Maintaining `packages/api-spec/openapi.yaml` as the contract between Express routes and the React frontend keeps request validation (`@workspace/api-zod`) and client hooks (`@workspace/api-client-react`) aligned at compile time, at the cost of a codegen step when endpoints change.
- **Local filesystem storage adapter for portability**: The production deployment used managed object storage; this portfolio release uses a path-traversal-safe local filesystem adapter (`.local-uploads/`) so anyone cloning the repository can run uploads and downloads locally with zero cloud provisioning.

## Screenshots (Synthetic Data)

All screenshots below show synthetic demonstration data for the fictional business **Juniper Goods**.

### Owner Dashboard
![Owner Dashboard](docs/screenshots/dashboard.png)

### Grant Register (Applications)
![Applications Register](docs/screenshots/applications.png)

### Application Detail, Working Draft & Deadlines
![Application Detail](docs/screenshots/application-detail.png)

### Resource Library & Visibility Controls
![Resource Library](docs/screenshots/resource-library.png)

## Local Installation & Running

### Prerequisites
- Node.js 22+ (tested on Node.js 24)
- pnpm 10+
- PostgreSQL 15+

### Setup

1. Clone the repository and install dependencies:
   ```bash
   git clone https://github.com/justinjang11/grant-tracker.git
   cd grant-tracker
   pnpm install
   ```

2. Create your local environment file from the template:
   ```bash
   cp .env.example .env
   ```
   Update `DATABASE_URL` in `.env` to point to a local PostgreSQL database (for example, `postgresql://postgres:postgres@localhost:5432/grant_tracker_demo`). Keep `DEMO_AUTH=true` and `VITE_DEMO_AUTH=true` to run immediately without external Clerk credentials, or set both to `false` and supply your own Clerk keys.

3. Push the Drizzle schema and seed synthetic Juniper Goods demonstration data:
   ```bash
   pnpm db:push
   pnpm db:seed
   ```
   To wipe and re-seed the synthetic demo dataset at any time:
   ```bash
   pnpm db:seed -- --reset
   ```

4. Start the API server and web frontend:
   ```bash
   pnpm dev
   ```
   - Web application: `http://localhost:5173`
   - API server: `http://localhost:4000/api/healthz`

## Testing & Verification

Run full TypeScript type checks and production builds across all workspace packages:
```bash
pnpm typecheck
pnpm build
```

With the API server running against a seeded demo database (`DEMO_AUTH=true`), run the automated API integration and RBAC test suite:
```bash
API_BASE_URL=http://localhost:4000 pnpm test
```

The test suite verifies:
- Health endpoint availability
- `401` rejection of unauthenticated requests
- `403 REVOKED` immediate blocking of revoked prior-semester consultants
- Full owner access to synthetic grants and `owner_only` library records
- `403 OWNER_ONLY` enforcement preventing consultants from mutating settings, exporting workbooks, or viewing `owner_only` library files
- `409 Conflict` optimistic concurrency enforcement on stale `expectedVersion` updates
- Dashboard funding-goal aggregation and reviewer queue counts
- Multi-sheet `.xlsx` workbook export

## Potential Future Improvements

- **Automated deadline and checkpoint reminders**: Add scheduled email or calendar digest jobs for upcoming funder deadlines, overdue checkpoints, and pending review return dates.
- **Pluggable S3-compatible object storage driver**: Abstract `ObjectStorageService` behind an environment-selected provider interface supporting local disk, S3, and GCS.
- **Full-text search across uploaded drafts**: Index extracted `.docx` and `.pdf` text in PostgreSQL (`tsvector`) so teams can search prior grant narratives for reusable language across cycles.
- **Multi-workspace tenancy**: Scope tables by `workspace_id` so a consulting organization can onboard multiple small-business clients into isolated workspaces from a single deployment.
- **End-to-end browser test coverage**: Add Playwright specs exercising multi-step UI flows (upload, review round, final designation, submission recording) in CI.
