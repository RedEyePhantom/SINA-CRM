# Phase 0 — Environment Feasibility Audit & Principal Architect Analysis

## 1. Google AI Studio Environment Inspection

Inspection of the live workspace and runtime (`/app/applet`) established the following concrete facts:

| Dimension | Verified State | Architectural Implication |
| :--- | :--- | :--- |
| **Runtime** | Node.js `v22.23.5`, npm `10.9.9`, `bun.lock` present | Modern ESM (`"type": "module"`), native `Intl.DateTimeFormat` Persian calendar support, native `crypto.scrypt` / WebCrypto. |
| **Frontend Stack** | React `19.0.1`, Vite `8.3.0`, Tailwind CSS `v4.3.3` (`@tailwindcss/vite`), `lucide-react`, `motion` | Fast SPA + full-stack SSR/API proxy; Tailwind v4 requires `@custom-variant dark` for manual theme toggling. |
| **Backend Server** | Express `4.21.2`, `tsx` `4.21.0`, `dotenv` `17.2.3` | Supports unified `server.ts` entrypoint on port `3000` mounting `vite.middlewares` in dev and `dist/` in production. |
| **Preview & iFrame** | Runs on port `3000` inside an iframe; `DISABLE_HMR` active | Avoid `window.alert`/`window.open`, avoid `signInWithRedirect`, use `HttpOnly; Secure; SameSite=None; Partitioned` if cookies are ever used (prefer Bearer tokens in memory). |
| **Database Option** | Managed **Cloud SQL (PostgreSQL)** Developer Edition via `cloudsql-setup` + **Drizzle ORM** | Real PostgreSQL relational DB available via Unix domain socket (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`). Requires explicit user consent UI gate in Phase 2 (`CheckFeatureEligibility` -> `show_aistudio_ui`). |
| **Authentication** | **Firebase Authentication** (Google Sign-In via `set_up_oauth`) paired with Cloud SQL | Server-side verification via `firebase-admin`. Email/Password & MFA are **not** auto-provisioned by `set_up_oauth`; requires user enabling in Firebase Console or explicit secondary credential design. |
| **AI SDK** | `@google/genai` `^2.4.0` installed; `GEMINI_API_KEY` injected server-side | Must upgrade to `>= 2.29.1` before Phase 9 to use `gemini-4-hydrogen` / `gemini-embedding-2`. All calls MUST stay server-side. |
| **Browser Testing** | `PLAYWRIGHT_BROWSERS_PATH` and `PLAYWRIGHT_CLI_VERSION` present in env | End-to-end browser tests via Playwright + unit/integration tests via Vitest are feasible inside the workspace. |
| **Missing Infrastructure** | No Redis, no BullMQ, no MinIO/GCS/S3 bucket, no SMTP/SMS gateway | Must avoid Redis/MinIO dependencies; replace with PostgreSQL-backed job queue, private storage abstraction, and notification provider interfaces. |

---

## 2. Principal Architect Critique of the Specification

### A. Missing Requirements
1. **Persian Calendar & Legal Date Rules**: Spec requires Jalali display and legal deadline distinction, but lacks explicit specification of Iranian vs. configurable judicial holiday calendars, weekend rules (Thursday/Friday vs. Friday-only), and exact date-storage canonicalization (recommendation: store all timestamps in UTC `timestamptz` and calendar dates in ISO `DATE`, convert to `Asia/Tehran` Jalali strictly at presentation/rule boundaries).
2. **Data Residency & External AI Consent**: Section 7.6 requires an explicit data-handling policy before sending confidential legal documents to an external AI provider (Gemini API), but does not specify per-firm opt-in toggles, PII redaction/minimization options, or client-consent flags. We will add `firm_settings.ai_enabled` and `matters.ai_processing_allowed` flags.
3. **Document Size & Storage Quota Limits**: No maximum file size, firm storage quota, or retention duration defaults are specified. We will enforce strict defaults (e.g., 20 MB per file, strict MIME + magic-byte validation, SHA-256 checksums) configurable per plan.
4. **Multi-Firm Session Context**: Section 4.2 states a lawyer can belong to more than one firm, but lacks a firm-switching protocol. Every authenticated API request must carry an explicit active firm context (`X-Firm-Id` header or scoped path `/api/v1/firms/:firmId/...`) validated against `firm_memberships`.
5. **First-Admin / Platform Bootstrapping**: No bootstrap workflow exists for creating the initial `PLATFORM_SUPER_ADMIN` or onboarding the first firm cleanly.

### B. Contradictions
1. **Authentication Methods vs. AI Studio Cloud SQL Standard**: Spec §6.1/8.1 assumes username/password + password reset + Argon2id + refresh tokens + MFA, whereas AI Studio's mandatory Cloud SQL integration pattern mandates Firebase Auth (Google Sign-In only by default) with memory-held ID tokens.
   - **Resolution**: Support Firebase Auth as the primary identity layer (cleanest security & zero credential-storage liability), while designing the `users` and `user_credentials` schema so Email/Password (once enabled in Firebase Console) or optional firm-scoped TOTP MFA can be layered cleanly without breaking tenant authorization.
2. **PostgreSQL Row-Level Security (RLS) vs. Shared Connection Pool**: Spec §5.4 encourages RLS, while warning about pooling/context leakage. With a single `pg.Pool` and `SQL_USER` app role, forgetting to reset `SET LOCAL app.current_firm_id` on an error or using non-transactional queries causes silent bugs or leakage.
   - **Resolution**: Primary enforcement via **mandatory server-side `TenantContext` repository wrappers** (every query requires `firmId` in `WHERE` + join ownership checks), optionally reinforced by transaction-scoped `SET LOCAL` RLS in PostgreSQL once core workflows are stable.
3. **14-Phase Enterprise Scope vs. MVP Reality**: Spec demands both strict incremental verification ("a small, complete, tested, secure, and functioning feature is more valuable than ten unfinished modules") and 60+ domain entities spanning CRM, full OCR with perspective correction, payments, and RAG.
   - **Resolution**: Strict phased execution where Phases 1–5 deliver the core working legal practice MVP, Phases 6–8 deliver Documents/Messaging/Finance, and Phases 9–11 deliver AI/RAG safely on top of verified data.

### C. Security Risks
1. **Cross-Tenant IDOR**: With multi-firm lawyers and shared `clients`/`matters` tables, any endpoint accepting `:matterId` or `:documentId` without verifying `firm_id` AND user role/assignment risks catastrophic confidentiality breaches.
2. **Client vs. Staff Note Leakage**: Mixing internal lawyer notes and client-visible messages in one unguarded query could expose privileged strategy to a client. Must separate `internal_only` visibility at both schema and serializer/DTO levels.
3. **Prompt Injection in Legal Documents**: Uploaded opposing-party contracts or scraped web pages could contain hidden instructions trying to exfiltrate system prompts or cross-matter data. Must wrap all untrusted content in strict XML/delimiter data blocks, separate system instructions, and pass **only** authorized matter-scoped context.
4. **File Upload & XSS via Previews**: Uploading malicious SVG/HTML disguised as images or PDFs can trigger stored XSS if served inline from the same origin. Must validate magic bytes, block active content (`text/html`, `image/svg+xml` served inline), set `Content-Security-Policy: sandbox` and `Content-Disposition: attachment` on raw downloads, and never expose public file URLs.
5. **Client-Side Payment Spoofing**: Any client-reported payment success must be ignored; ledger entries and invoice balances may only mutate after server-side verification.

### D. Technical Limitations in This Environment
1. **No Persistent Local Filesystem in Cloud Run**: Ephemeral container disk resets on redeploy/scale. For Phase 6, private file bytes will be abstracted behind `StorageProvider` (`DatabaseBlobStorage` / `LocalEncryptedDevStorage` / `S3CompatibleStorage` when configured), keeping metadata & SHA-256 checksums in PostgreSQL.
2. **No Native `tesseract` / `opencv` Binaries**: Perspective correction, edge detection, and heavy OCR cannot rely on missing native C++ binaries. Client-side canvas crop/rotate/contrast enhancement (with user review) + server-side Gemini multimodal OCR extraction (explicitly marked `unverified_ocr_text` and gated by firm AI policy) is practical and reliable.
3. **No Redis**: Background jobs & reminders must run via PostgreSQL `background_jobs` with `FOR UPDATE SKIP LOCKED` polling or request-triggered/scheduled ticks.

### E. Unnecessary Complexity (To Simplify / Defer)
- Premature microservices, Kubernetes, Redis/BullMQ, MinIO, GraphQL + REST dual APIs, complex multi-currency FX engines (explicit single-currency IRR/IRT minor-unit integer storage per firm is safer and clearer), and automated court e-filing.

### F. Better Architectural Alternatives
1. **Modular Monolith (`server.ts` + `src/modules/*`)** with strict domain boundaries and Drizzle schema split cleanly by domain module.
2. **Unified `TenantScopedRepository` Pattern** instead of ad-hoc raw SQL across routes.
3. **URL-Driven / Path-Scoped Firm Context (`/api/v1/firms/:firmId/...`)** for all firm operations so tenant boundaries are explicit in logs, rate limits, and middleware.
4. **Native `Intl` + Lightweight Deterministic Jalali Helper** instead of bloated moment-jalaali legacy libraries.

### G. MVP Priorities vs. Potential Blockers
- **MVP Core (Phases 1–5)**: Design system + Persian RTL shell -> Auth & Multi-Tenant Firms -> Client CRM + Conflict Check -> Matters + Proceedings + State Machine -> Tasks, Deadlines & Jalali Calendar.
- **Potential Blockers**:
  1. Cloud SQL user consent (`show_aistudio_ui`) and quota (max 2 Cloud SQL apps per project). If quota is hit or declined, fallback path must be confirmed (Firebase Firestore or local SQLite only if approved).
  2. Firebase Auth Email/Password enablement if users require non-Google sign-in.
  3. Paid API key requirement if `gemini-4-neon` or `gemini-4-carbon` is selected in Phase 9+ (free tier supports `gemini-4-hydrogen`).
