# Architecture Decision Records (ADRs) — SINA LEGAL AUTOMATION

## ADR-001: Modular Monolith with Express + React/Vite on Port 3000
- **Status**: Accepted
- **Context**: Google AI Studio runs a single-container Node.js process on port 3000 with Vite middlewares in development and static `dist/` serving in production.
- **Decision**: Implement a domain-modular monolith (`server.ts` + `src/modules/*` + `src/client/*`) rather than Next.js, NestJS, or distributed microservices.
- **Consequences**: Zero inter-service network latency, atomic DB transactions across modules, simple deployment, and clean internal boundaries enabling future service extraction if ever needed.

## ADR-002: PostgreSQL via Cloud SQL + Drizzle ORM
- **Status**: Accepted (Pending Phase 2 User Consent Gate)
- **Context**: Spec mandates PostgreSQL, UUID primary keys, strict relational integrity, transactions, and controlled migrations. AI Studio natively provisions Cloud SQL (PostgreSQL) with Drizzle ORM (`drizzle-orm`, `drizzle-kit`, `pg`) using object-method `pg.Pool` over `SQL_*` environment variables.
- **Decision**: Use Cloud SQL PostgreSQL + Drizzle ORM exclusively. Prohibit `DATABASE_URL` strings, prohibit raw SQL for standard CRUD, and keep `src/db/schema.ts` modularly organized by domain.
- **Consequences**: Full type safety between schema and queries; requires `cloudsql_setup` user approval in Phase 2 (fallback to Firebase/Firestore only if Cloud SQL is unavailable or declined).

## ADR-003: Multi-Tenant Isolation via Mandatory `firm_id` + Server-Side Scoped Repositories
- **Status**: Accepted
- **Context**: Lawyers may belong to multiple firms, and a single `pg.Pool` serves all tenants. Relying solely on PostgreSQL session variables (`SET LOCAL`) in a pooled environment risks cross-tenant leakage if used outside strict transactions.
- **Decision**: Enforce tenant isolation through two reinforcing layers:
  1. Every tenant-owned table includes `firm_id UUID NOT NULL REFERENCES firms(id)` and composite foreign keys/indexes.
  2. All data access passes through `TenantScopedRepository` functions requiring an authenticated `TenantContext { userId, firmId, roles, permissions }`. Optional PostgreSQL RLS policies may reinforce transaction-scoped queries in Phase 13.
- **Consequences**: Cross-tenant IDOR is structurally prevented at the repository boundary; every endpoint explicitly validates firm membership.

## ADR-004: Hybrid Identity Architecture (Firebase Auth Primary + Firm Membership RBAC/ABAC)
- **Status**: Accepted
- **Context**: AI Studio's Cloud SQL setup provisions Firebase Authentication (Google Sign-In via `signInWithPopup` + `firebase-admin` server verification), whereas the spec also lists password/MFA/invitation flows.
- **Decision**: Use Firebase Auth ID tokens (stored in React memory, sent via `Authorization: Bearer`) as the authoritative authentication mechanism, synchronized via upsert to `users` (`firebase_uid` unique + `id UUID PK`). Layer firm invitations, role assignments, and ABAC resource policies inside PostgreSQL (`firm_memberships`, `user_roles`, `invitations`). Document Email/Password & MFA enablement in Firebase Console as an optional administrative configuration.
- **Consequences**: Eliminates password-storage breach risk, works seamlessly inside AI Studio's iframe environment, and supports multi-firm memberships cleanly.

## ADR-005: Private Storage Provider Abstraction (No Public Document URLs)
- **Status**: Accepted
- **Context**: Cloud Run containers have ephemeral filesystems and no auto-provisioned GCS/S3 bucket. Legal documents must never be exposed via static/public URLs.
- **Decision**: Define a `StorageProvider` interface (`putObject`, `getObjectStream`, `deleteObject`) with:
  - Phase 6 default: encrypted private PostgreSQL blob table (`document_blobs` up to size cap) or configured external S3/GCS bucket via env vars.
  - All downloads streamed through authenticated Express endpoints with authorization + audit logging + `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.
- **Consequences**: Works reliably across stateless Cloud Run restarts with zero public file exposure, while remaining swappable to GCS/S3 without touching business logic.

## ADR-006: PostgreSQL-Backed Background Jobs (No Redis / BullMQ)
- **Status**: Accepted
- **Context**: Redis is not available in the AI Studio container.
- **Decision**: Implement `background_jobs` in PostgreSQL using `FOR UPDATE SKIP LOCKED` with bounded in-process workers for reminders, OCR extraction jobs, and notification dispatch.
- **Consequences**: Transactional job enqueueing alongside business writes, zero external broker operational burden.

## ADR-007: Server-Side Gemini AI Provider Abstraction
- **Status**: Accepted
- **Context**: `@google/genai` is available server-side (`process.env.GEMINI_API_KEY`). Confidential legal files require explicit firm/matter opt-in and prompt-injection defenses.
- **Decision**: Wrap `@google/genai` (upgraded to `>= 2.29.1` in Phase 9, default `gemini-4-hydrogen`) behind `AIProvider` in `server/` with mandatory `User-Agent: aistudio-build`, strict source-category tagging (`INTERNET`, `OFFICIAL_LEGAL`, `PRIVATE_FIRM`), and explicit lawyer approval records before saving final drafts.
- **Consequences**: Zero API keys in frontend; easy future swap or multi-model routing.

## ADR-008: Integer Minor-Unit Monetary Representation
- **Status**: Accepted
- **Context**: Mixing Rial (`IRR`) and Toman (`IRT`) or floating-point arithmetic causes severe legal billing errors.
- **Decision**: Store all monetary values as `BIGINT` minor units alongside explicit `currency_code` (`'IRR'` or `'IRT'`) configured at the firm level, formatted strictly in Persian UI with explicit unit labels.
- **Consequences**: Exact arithmetic, zero rounding drift, auditable immutable `financial_ledger_entries`.

## ADR-009: Persian RTL & Native Jalali Calendar Utilities
- **Status**: Accepted
- **Context**: Legal deadlines and appointments require accurate `Asia/Tehran` Jalali display without risking unverified deadline calculations.
- **Decision**: Use `Vazirmatn` + Tailwind v4 logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), store canonical UTC timestamps in PostgreSQL, and use deterministic Jalali conversion + `Intl.DateTimeFormat('fa-IR-u-ca-persian')` for display. Calculated deadlines require explicit rule metadata and human lawyer verification before becoming authoritative.
- **Consequences**: Reliable RTL/bidirectional layout and legally safe deadline tracking.

## ADR-010: Test Stack (Vitest + Supertest + Playwright)
- **Status**: Accepted
- **Context**: Node 22 and Playwright browser binaries are present in the environment.
- **Decision**: Use Vitest for unit/domain/integration tests, Supertest for Express API + authz + tenant-isolation tests, and Playwright for E2E critical user journeys and RTL/accessibility checks.
- **Consequences**: Fast CI-ready verification of every phase before advancing.

## ADR-011: Cloud Firestore Multi-Tenant Persistence + `verifyIdToken`-Only Server Auth
- **Status**: Accepted (Supersedes Cloud SQL assumption in ADR-002)
- **Context**: Firebase (Authentication + Cloud Firestore database `ai-studio-sinalegalautomat-9ab85800-7b1c-471e-8e5f-3ff2b0228b3a`) is provisioned for persistent storage, while starter-tier server environments restrict GCP IAM credentials for server-side `firebase-admin` Firestore reads/writes.
- **Decision**:
  1. Perform authenticated data reads and atomic `writeBatch` mutations via the client Firebase SDK protected by strict Zero-Trust `firestore.rules` (enforcing `email_verified == true`, `keys().hasOnly`, `request.time`, immutable audit logs, and atomic `existsAfter`/`getAfter` membership checks).
  2. Denormalize immutable `firmOwnerUid` onto firm subcollections and invitations so `allow list` rules remain free of `get()`/`exists()` lookups.
  3. Restrict `firebase-admin` on Express `/api/v1/*` routes to `adminAuth.verifyIdToken(token)` (which requires zero IAM permissions) for verifying server requests (`/api/v1/auth/session` and upcoming AI/OCR endpoints in Phases 6 & 9).
- **Consequences**: Full tenant isolation, PII segregation (`/users/{uid}/private/info`), and reliable multi-firm operations across all phases without server IAM blockers.

