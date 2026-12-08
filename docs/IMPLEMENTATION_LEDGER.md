# SINA LEGAL AUTOMATION — Project Implementation Ledger

Last Updated: 2026-12-06
Current Phase: **PHASE 14 — PRODUCTION READINESS & DEPLOYMENT**
Current Phase Status: `PASSED` (All Phases 0–14 Complete — Ready for Production Sharing & Go-Live)

---

## 1. Phase Status Tracker

| Phase | Title | Status | Gate / Blocker Notes |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Discovery, Feasibility & Architecture | `PASSED` | All 9 architecture/security/test deliverables and ledger completed. |
| **Phase 1** | Project Foundation & Design System | `PASSED` | Express+Vite shell, Persian RTL, light/dark tokens, UI primitives, 12/12 Vitest + browser checks passed. |
| **Phase 2** | Authentication, Users & Tenants | `PASSED` | Firebase Auth + Firestore zero-trust rules deployed & ESLint-clean, multi-firm onboarding/RBAC/audit UI, 26/26 tests + CDP QA passed. |
| **Phase 3** | Firm Management & Client CRM | `PASSED` | Practice config, departments, Jalali holidays, 11-stage CRM, deterministic conflict matcher w/ mandatory human review, consultations & conversion; 34/34 tests + CDP QA passed. |
| **Phase 4** | Legal Matters & Case Workflows | `PASSED` | `Matter`, `Proceeding`, `CaseReference` separation, temp vs official cases, 10-state machine w/ reason enforcement, timeline events, staff-only `INTERNAL_STAFF_ONLY` notes & Portal view; 40/40 tests + CDP QA passed. |
| **Phase 5** | Tasks, Deadlines & Calendar | `PASSED` | Matter-linked & recurring tasks, overdue escalation, typed deadlines (`CALCULATED` requiring lawyer-only verification w/ holiday rollover), Jalali Sat–Fri calendar, conflict detector, Overview & Portal views; 47/47 tests + CDP QA passed. |
| **Phase 6** | Document Management & OCR | `PASSED` | Private chunked Firestore vault (5MB limit, MIME allowlist, immutable versions/chunks w/ parent visibility check), Portal upload requests, server-side Gemini OCR (`gemini-4-hydrogen`); 55/55 tests + CDP QA passed. |
| **Phase 7** | Messaging & Notifications | `PASSED` | Strict `INTERNAL_STAFF` vs `CLIENT_PORTAL` threads, immutable messages w/ read receipts & document attachments, recipient-scoped Notification Center, header unread badge & Email/SMS adapter (`POST /api/v1/notifications/dispatch`); 60/60 tests + CDP QA passed. |
| **Phase 8** | Finance & Payments | `PASSED` | Single-currency integer IRR/IRT ledger, invoices, installments, receipts, expenses, refunds, HMAC-signed Sandbox gateway & Portal invoice checkout; 68/68 tests + CDP QA passed. |
| **Phase 9** | AI Legal Assistant Foundation | `PASSED` | Firm AI governance policy, consent gate, source category isolation, prompt-injection sanitization, Gemini `gemini-4-hydrogen` backend endpoint, grounded citations & mandatory human lawyer approval (`PENDING_LAWYER_REVIEW`); 75/75 tests + CDP QA passed. |
| **Phase 10** | Legal Knowledge Base & RAG | `PASSED` | Persian normalization, overlapping chunking (max 25), Gemini `gemini-embedding-2` backend embed/query-embed APIs, lawyer verification ceiling (`canVerifyKnowledge`), immutable chunk vectors, matter/source-scoped hybrid RAG & provenance UI; 81/81 tests + CDP QA passed. |
| **Phase 11** | AI Document Analysis & Generation | `PASSED` | Deep document analysis (`POST /api/v1/ai/analyze-document`), structured legal drafting (`POST /api/v1/ai/draft`), immutable version history, manual revisions, two-step lawyer review -> `FINALIZED` terminal lock & zero autonomous filing; 88/88 tests + `DeployRules` + Chromium QA passed. |
| **Phase 12** | Reporting, Advanced Admin & Polish | `PASSED` | Role-scoped firm/team/own/finance/schedule/AI reports (`src/shared/reports/reportTypes.ts`, `FirmReportsSection.tsx`), audited CSV export w/ formula-injection neutralization, filterable Admin audit log console, Portal/Landing polish; 93/93 tests + Chromium QA passed. |
| **Phase 13** | Security Hardening & QA | `PASSED` | Threat-model & full-stack security audit completed: server headers & sanitized 400/413/502 error envelopes, hardened Firestore membership/deadline/visibility rules deployed via `DeployRules` (0 ESLint errors), bounded `onSnapshot` listeners, UI currency lock & `aria-describedby` accessibility, `walkthrough.md` (`# Security Summary` + `## PoC Verification`), 99/99 Vitest tests & Chromium QA passed. |
| **Phase 14** | Production Readiness & Deployment | `PASSED` | Graceful `SIGTERM`/`SIGINT` HTTP shutdown & immutable asset caching in `server.ts`, `PRODUCTION_READY` capability health probe, code-split lazy client modules (`App.tsx`, `WorkspaceShellPage.tsx`), SVG favicon, `/docs/DEPLOYMENT_RUNBOOK.md`, clean Vite 8 production build (`dist/`), `npm test`, `tsc --noEmit`, `npx eslint firestore.rules`, and live Chromium QA passed. |

---

## 2. Completed Phase Checklists

### Phase 0
- [x] Inspect Google AI Studio capabilities and runtime constraints
- [x] Inspect current project files and installed packages
- [x] Analyze specification as Principal Architect
- [x] Finalize technology stack, ADRs, ERD, Permission Matrix, Threat Model, PRD, Test Strategy, and Ledger

### Phase 1
- [x] Unified Express + Vite `server.ts` on port `3000` with `/api/v1/health` and `traceId` middleware
- [x] TypeScript (`tsc --noEmit`), Vite build, and Vitest test harness configured
- [x] Persian RTL (`dir="rtl"`, `lang="fa"`, `Vazirmatn`) and Tailwind v4 `@custom-variant dark` tokens
- [x] Original SVG `BrandMark`, Light/Dark `ThemeProvider`, and reusable primitives (`Button`, `Input`, `Dialog`, `DataTable`, `StatusBadge`, `ToastProvider`, `States`, `AppErrorBoundary`)
- [x] Jalali (`Asia/Tehran`), IRR/IRT integer currency, and Zod/Iranian National ID utilities
- [x] Responsive Public Entry, Lawyer Workspace (13 tabs), and Client Portal (7 tabs) shells with honest Phase-gated `EmptyState`s and interactive Design System Kit
- [x] Live headless Chromium verification (desktop `1440x900` + mobile `390x844`, zero console errors, zero overflow)

### Phase 2
- [x] Provisioned Firebase project (`gen-lang-client-0843182060`) and named Cloud Firestore database (`ai-studio-sinalegalautomat-9ab85800-7b1c-471e-8e5f-3ff2b0228b3a`)
- [x] Defined strict `/firebase-blueprint.json` IR and `/security_spec.md` (6 data invariants + Dirty Dozen attack catalog)
- [x] Authored & deployed `/firestore.rules` (0 ESLint `@firebase/eslint-plugin-security-rules` warnings/errors)
- [x] Implemented `src/shared/auth/roles.ts` (11 spec roles, permissions matrix, Zod bounds)
- [x] Implemented `src/server/lib/firebase-admin.ts` (`verifyIdToken`-only), `requireFirebaseAuth.ts`, and `GET /api/v1/auth/session`
- [x] Implemented client `AuthContext` (memory token, session verification, guarded `onSnapshot`), `AuthModal` (Google Sign-In + Email/Password/Reset), and `identityService.ts` atomic batches
- [x] Built `FirmOnboardingView`, `TeamSection`, `FirmSettingsSection`, `ProfileSecuritySection`, multi-firm switcher, unverified-email guard, and staff-vs-client separation
- [x] Verified with 26/26 Vitest tests (`roles`, `auth.api`, `firestore.rules`, Phase 1 suites), `tsc --noEmit`, `vite build`, ESLint rules check, and live Chromium CDP QA

### Phase 3
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with 8 firm-scoped CRM collections (deployed & ESLint-clean)
- [x] Implemented `src/shared/crm/crmTypes.ts` (11-stage client lifecycle, practice config, holidays, inquiries, consultations Zod schemas)
- [x] Implemented `src/shared/crm/conflictMatcher.ts` (Persian/Arabic normalization, configurable thresholds, opposing party & organization matching, strict `PENDING_HUMAN_REVIEW` invariant)
- [x] Implemented `src/client/modules/crm/crmService.ts` & `useFirmCrm.ts` (auth-guarded staff-only Firestore listeners & atomic batch conversions)
- [x] Built `PracticeSetupSection.tsx` (guided checklist, departments, specialties, working hours, Jalali holidays, default fee, conflict threshold)
- [x] Built `ClientsCrmSection.tsx` and `IntakeAndConsultationsSection.tsx` (inquiries, opposing parties, human-gated conflict review queue, consultations & client conversion)
- [x] Verified with 34/34 Vitest tests (`conflictMatcher`, `crmValidation`, `firestore.rules`, `roles`, Phase 1–2 suites), `tsc --noEmit`, `vite build`, and live Chromium CDP QA

### Phase 4
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with 6 Matter subcollections (23 total paths, deployed & ESLint-clean)
- [x] Implemented `src/shared/matters/matterTypes.ts` and `src/shared/matters/matterStateMachine.ts` (10-state strict transition machine with mandatory reason on close/suspend/archive/reopen and RBAC gates)
- [x] Implemented `src/client/modules/matters/matterService.ts` & `useFirmMatters.ts` (atomic batching, separate `Matter`, `Proceeding`, `CaseReference`, `MatterParty`, immutable `MatterEvent`, and strictly `INTERNAL_STAFF_ONLY` `MatterInternalNote`)
- [x] Built `MattersSection.tsx` (temp vs official case workflows, lawyer assignments, transition modal, court references, parties, timeline, staff-only notes) and read-only `PortalMattersSection.tsx`
- [x] Verified with 40/40 Vitest tests (`matterStateMachine`, `matterValidation`, `firestore.rules`, `roles`, Phase 1–3 suites), `tsc --noEmit`, `vite build`, and live Chromium CDP QA

### Phase 5
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `/tasks`, `/deadlines`, and `/calendarEvents` (26 total paths, deployed & ESLint-clean)
- [x] Implemented `src/shared/schedule/scheduleTypes.ts` and `src/shared/schedule/deadlineCalculator.ts` (`Asia/Tehran` Jalali calendar grid, statutory deadline holiday rollover, recurring task dates, overdue evaluation, half-open overlap conflict detector)
- [x] Enforced strict lawyer-only (`FIRM_OWNER`, `SENIOR_LAWYER`, `LAWYER`) `deadlines.verify` RBAC and Firestore rule ensuring `CALCULATED` deadlines are created unverified (`isVerified == false`)
- [x] Implemented `src/client/modules/schedule/scheduleService.ts`, `useFirmSchedule.ts`, `TasksSection.tsx`, `CalendarSection.tsx`, `WorkspaceOverviewSection.tsx`, and `PortalScheduleSection.tsx` wired into `WorkspaceShellPage.tsx`
- [x] Verified with 47/47 Vitest tests (`scheduleCalculator`, `firestore.rules`, `roles`, Phase 1–4 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, and live Chromium CDP QA

### Phase 6
- [x] Upgraded `@google/genai` to `^3.7.0` and configured server-side Gemini OCR client (`src/server/lib/gemini.ts`, `gemini-4-hydrogen`, `User-Agent: aistudio-build`) + authenticated `POST /api/v1/ocr/extract` (`src/server/routes/ocr.ts`)
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `FirmDocument`, immutable `DocumentVersion` & `<500KB` `DocumentChunk`, and staff-only `DocumentOcrRecord` (30 total paths, ESLint-clean & deployed)
- [x] Enforced strict MIME allowlist (`PDF`, `PNG`, `JPG`, `WEBP`, `TXT`), 5 MiB size limit, SHA-256 checksums, `documents.visibility.manage` ceiling (`FIRM_OWNER`/`FIRM_ADMIN`/`SENIOR_LAWYER`/`LAWYER`), and live parent visibility checks revoking portal chunk access immediately
- [x] Implemented `src/shared/documents/documentTypes.ts`, `src/client/modules/documents/{documentService.ts, useFirmDocuments.ts, DocumentsSection.tsx, PortalDocumentsSection.tsx}` wired into `WorkspaceShellPage.tsx`
- [x] Verified with 55/55 Vitest tests (`ocr.api`, `documentTypes`, `roles`, `firestore.rules`, Phase 1–5 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, and live Chromium CDP QA

### Phase 7
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `MessageThread`, immutable `ThreadMessage` (append-only `readByUids`), `FirmNotification`, and `NotificationPreference` (34 total paths, ESLint-clean & deployed)
- [x] Enforced strict channel isolation (`INTERNAL_STAFF` strictly `clientVisible == false`; `CLIENT_PORTAL` restricted to linked client and non-`INTERN` authorized staff) and thread-locked child message validation
- [x] Built Email/SMS server adapter (`src/server/lib/notificationProvider.ts`) and authenticated `POST /api/v1/notifications/dispatch` reporting sandbox mode transparently when keys are unset
- [x] Implemented `src/shared/messaging/messagingTypes.ts`, `src/client/modules/messaging/{messagingService.ts, useFirmMessaging.ts, CommunicationsSection.tsx, PortalMessagesSection.tsx}` plus header unread notification button in `WorkspaceShellPage.tsx`
- [x] Verified with 60/60 Vitest tests (`notifications.api`, `messagingTypes`, `roles`, `firestore.rules`, Phase 1–6 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, and live Chromium CDP QA

### Phase 8
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `Invoice`, `InvoiceInstallment`, immutable `PaymentRecord`, staff-only `CaseExpense`, and immutable `LedgerEntry` (39 total paths, ESLint-clean & deployed) and resolved atomic onboarding `auditLogs` creation via `existsAfter`/`getAfter`
- [x] Enforced strict firm-level single-currency lock (`IRR` or `IRT`), integer minor-unit calculations (`assertSafeIntegerAmount`, `computeInvoiceTotals`, `generateInstallmentSchedule`), and `canReadFinance`/`canManageFinance` RBAC
- [x] Built HMAC-SHA256 signed Sandbox payment adapter (`src/server/lib/paymentGateway.ts`) and authenticated `POST /api/v1/payments/sandbox/checkout` & `POST /api/v1/payments/sandbox/verify` reporting `SANDBOX` transparently unless `LIVE_PSP_MERCHANT_ID` is enabled
- [x] Implemented `src/shared/finance/financeTypes.ts` and `src/client/modules/finance/{financeService.ts, useFirmFinance.ts, FinanceSection.tsx, PortalInvoicesSection.tsx}` wired into `WorkspaceShellPage.tsx` with atomic portal sandbox settlement rules
- [x] Verified with 68/68 Vitest tests (`financeTypes`, `payments.api`, `roles`, `firestore.rules`, Phase 1–7 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, and live headless Chromium QA

### Phase 9
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `AiGovernancePolicy`, `AiAssistantSession`, `AiAssistantMessage`, and immutable `AiUsageLog` (43 total paths, ESLint-clean & deployed via `DeployRules`)
- [x] Added Phase 9 RBAC permissions (`ai.config.manage`, `ai.assistant.use`, `ai.draft.approve`) in `src/shared/auth/roles.ts` blocking `CLIENT`, `INTERN`, `SECRETARY`, and `FINANCE_OFFICER` from staff AI tools and restricting approval to `FIRM_OWNER`, `SENIOR_LAWYER`, and `LAWYER`
- [x] Implemented `src/shared/ai/aiTypes.ts` with prompt-injection delimiter isolation (`sanitizeUntrustedContextText`, `buildIsolatedLegalPrompt`) and Zod governance/request/review schemas
- [x] Added server-side Gemini 4 Hydrogen runner (`runLegalAssistantWithGemini` in `src/server/lib/gemini.ts`) and authenticated `POST /api/v1/ai/assistant` (`src/server/routes/ai.ts`) returning structured citations (`GROUNDED_FIRM` vs `UNVERIFIED_EXTERNAL`), risk caveats, and `needsHumanReview: true` (503 if `GEMINI_API_KEY` missing)
- [x] Implemented `src/client/modules/ai/{aiService.ts, useFirmAi.ts, AiAssistantSection.tsx}` wired into `WorkspaceShellPage.tsx` (`ai-assistant` active section) with governance tabs, source toggles, consent confirmation, lawyer review/approval workflow, and immutable audit table
- [x] Verified with 75/75 Vitest tests (`aiTypes`, `ai.api`, `roles`, `firestore.rules`, Phase 1–8 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, and live headless Chromium QA (`1440x900` & `390x844`)

### Phase 10
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `KnowledgeSource` and `KnowledgeChunk` (45 total paths, ESLint-clean & deployed via `DeployRules` under Firestore 256KB compiled bytecode budget)
- [x] Added Phase 10 RBAC permissions (`ai.knowledge.write`, `ai.knowledge.verify`) in `src/shared/auth/roles.ts` allowing junior staff to submit unverified sources while restricting verification/activation strictly to `FIRM_OWNER`, `FIRM_ADMIN`, `SENIOR_LAWYER`, and `LAWYER`
- [x] Implemented `src/shared/rag/ragTypes.ts` with Persian/Arabic normalization (`normalizePersianForSearch`, `extractNormalizedKeywords`), overlapping chunking (`chunkKnowledgeText`), `cosineSimilarity`, cross-matter/source-scoped `rankKnowledgeChunks`, and `buildRagContextSnippets` with explicit unverified warnings
- [x] Added server-side Gemini embedding runners (`embedKnowledgeTextWithGemini`, `embedRagQueryWithGemini` using `gemini-embedding-2`) and authenticated `POST /api/v1/rag/embed` & `POST /api/v1/rag/query-embed` (`src/server/routes/rag.ts`, returning `503 GEMINI_API_KEY_MISSING` when unset)
- [x] Implemented `src/client/modules/rag/{knowledgeService.ts, useFirmKnowledge.ts}` and integrated the `پایگاه دانش و RAG` tab, OCR-to-KB quick import, lawyer verification controls, and grounded `RAG Provenance` display into `AiAssistantSection.tsx` & `aiService.ts`
- [x] Verified with 81/81 Vitest tests (`ragTypes`, `rag.api`, `roles`, `firestore.rules`, Phase 1–9 suites), `tsc --noEmit`, `vite build`, `npx eslint firestore.rules`, unauth `401` API probes, and live headless Chromium QA (`1440x900` & `390x844`)

### Phase 11
- [x] Extended `/firebase-blueprint.json`, `/security_spec.md`, and `/firestore.rules` with `AiDraft` and immutable `AiDraftVersion` (47 total paths, ESLint-clean & deployed via `DeployRules` under Firestore 256KB compiled bytecode limit)
- [x] Enforced atomic `aiDrafts` + `versions` creation (`existsAfter`/`getAfter`), immutable `versions` (`allow update, delete: if false`), terminal `FINALIZED` immutability, revision status reset (`PENDING_LAWYER_REVIEW`), and two-step lawyer-only (`canApproveAiDraft`) `APPROVED` -> `FINALIZED` lock
- [x] Implemented `src/shared/ai/draftingTypes.ts` with isolated untrusted document/prompt wrappers (`buildIsolatedDocumentAnalysisPrompt`, `buildIsolatedLegalDraftPrompt`), `canFinalizeAiDraft`, and Zod schemas
- [x] Extended `src/server/lib/gemini.ts` (`analyzeDocumentWithGemini`, `generateLegalDraftWithGemini` on `gemini-4-hydrogen`, `503 GEMINI_API_KEY_MISSING` when unset) and `src/server/routes/ai.ts` (`POST /api/v1/ai/analyze-document`, `POST /api/v1/ai/draft` guarded by `requireFirebaseAuth`)
- [x] Implemented `src/client/modules/ai/{draftingService.ts, useFirmDrafts.ts, AiDocumentDraftingPanel.tsx}` integrated into `AiAssistantSection.tsx` (`تحلیل عمیق سند` & `پیش‌نویس‌سازی و نسخه`) and `WorkspaceShellPage.tsx`
- [x] Verified with 88/88 Vitest tests (24 files including `draftingTypes`, `drafting.api`, `firestore.rules`), `compile_applet`, `npx eslint firestore.rules`, unauthenticated `401` API probes, and live headless Chromium QA (`1440x900` & `390x844`)

### Phase 12
- [x] Added Phase 12 RBAC reporting permissions (`reports.firm.read`, `reports.team.read`, `reports.own.read`, `reports.finance.read`, `reports.schedule.read`) in `src/shared/auth/roles.ts` strictly aligned with `/docs/PERMISSION_MATRIX.md`
- [x] Implemented `src/shared/reports/reportTypes.ts` with role-scoped report tab gating (`getAllowedReportTabs`), timeframe filtering, matter/CRM, lawyer operational workload (zero public ratings or outcome rankings), schedule compliance, integer finance cashflow, AI governance metrics, and CSV formula-injection neutralization (`buildCsvDocument` w/ UTF-8 BOM)
- [x] Built `src/client/modules/reports/{reportService.ts, FirmReportsSection.tsx}` with audited CSV exports (`REPORT_CSV_EXPORTED`), print view, and interactive filterable Security Audit Console
- [x] Enhanced `FirmSettingsSection.tsx` audit log viewer with search, outcome filter, and audited CSV export, and polished `WorkspaceShellPage.tsx`, `WorkspaceOverviewSection.tsx` (Portal open invoices KPI card), and `PublicEntryPage.tsx`
- [x] Verified with 93/93 Vitest tests (25 files including `reportTypes` and updated `roles`), `compile_applet`, `lint_applet`, `npx eslint firestore.rules`, and live headless Chromium QA (`1440x900` & `390x844`)

### Phase 13
- [x] Audited server routes, middleware, body limits, secret isolation, and upstream error handling (`src/server/*`)
- [x] Added iframe-compatible HTTP security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`), explicit `400 INVALID_JSON_BODY` / `413 PAYLOAD_TOO_LARGE` envelopes, and sanitized `502` responses across AI, OCR, and RAG routes
- [x] Hardened `/firestore.rules` (membership `FIRM_OWNER` escalation/self-lockout protection, deadline verification metadata immutability, `canManageDocumentVisibility` locks on `matters`, `proceedings`, `deadlines`, and `calendarEvents`) and deployed live via `DeployRules` (`npx eslint firestore.rules`: 0 errors)
- [x] Bounded all realtime `onSnapshot` queries (`AuthContext` + 8 module hooks) with explicit `limit(...)`, enforced UI currency lock after financial activity in `FirmSettingsSection.tsx`, cleaned stale phase fallback text in `WorkspaceShellPage.tsx`, and added `aria-describedby` bindings in `Input.tsx` & `Dialog.tsx`
- [x] Updated `/security_spec.md` (§21–22), generated `/walkthrough.md` (`# Security Summary` + `## PoC Verification`), added `tests/security.audit.test.ts` + Phase 13 assertions in `tests/firestore.rules.test.ts`, and verified 99/99 Vitest tests across 26 suites + `compile_applet` + `lint_applet` + live headless Chromium QA (`1440x900` & `390x844`)

### Phase 14
- [x] Hardened `server.ts` production static asset cache headers (`1y immutable` for hashed `/assets`, `no-store` for `index.html`), missing-build guard, and graceful `SIGTERM`/`SIGINT` server shutdown
- [x] Upgraded `GET /api/v1/health` (`src/server/routes/health.ts`) to report `phase: "PRODUCTION_READY"`, runtime environment, and non-secret operational capability flags (`aiConfigured`, `emailConfigured`, `smsConfigured`, `paymentGatewayMode`)
- [x] Code-split `WorkspaceShellPage` and all 20 module views with `React.lazy` + `<Suspense>`, modernized `vite.config.ts` (`import.meta.dirname` with zero config warnings), added SVG favicon (`/public/favicon.svg`), and replaced legacy roadmap sample rows with active production module showcases
- [x] Created `/docs/DEPLOYMENT_RUNBOOK.md` covering environment secrets, build/start pipeline, health monitoring, Firebase Auth domain/provider setup, and Firestore PITR backup/recovery procedures
- [x] Verified full production build (`npm run build`), `npm test` (99/99 across 26 suites), `tsc --noEmit`, `npx eslint firestore.rules`, `compile_applet`, `lint_applet`, and live headless Chromium QA (`1440x900` & `390x844`)

---

## 3. Implemented Modules & Artifacts

| Artifact / Module | Phase | Status | Notes |
| :--- | :--- | :--- | :--- |
| Phase 0–14 Architecture, Security & Deployment Docs (`/docs/*`) | Phase 0, 14 | `DONE` | Complete baseline architecture/PRD/ERD/threat model + `/docs/DEPLOYMENT_RUNBOOK.md`. |
| `server.ts`, `src/server/*` | Phase 1–2, 6–14 | `DONE` | Express API + Vite/static production server w/ graceful shutdown & cache headers, security headers, `traceId`, `PRODUCTION_READY` health check, `400`/`413`/`502` envelopes, `requireFirebaseAuth`, OCR, AI, RAG, Notifications, and Sandbox Payments. |
| `src/shared/localization/*`, `src/shared/validation/*`, `src/shared/auth/*`, `src/shared/crm/*`, `src/shared/matters/*`, `src/shared/schedule/*`, `src/shared/documents/*`, `src/shared/messaging/*`, `src/shared/finance/*`, `src/shared/ai/*`, `src/shared/rag/*`, `src/shared/reports/*` | Phase 1–12 | `DONE` | Jalali dates, IRR/IRT formatting, National ID checksum, 11-role RBAC, CRM types, conflict matcher, 10-state matter machine, Jalali calendar & deadline calculator, document validation, messaging & notifications schemas, integer finance math, AI prompt-injection isolator, document analysis/drafting schemas, RAG chunking/normalization/ranking, and role-scoped reporting/CSV engine. |
| `src/client/design-system/*`, `src/client/theme/*` | Phase 1–3, 13 | `DONE` | Reusable RTL primitives with `aria-describedby`/`aria-invalid` accessibility bindings, brand mark, light/dark themes, warning toast support. |
| `firebase-blueprint.json`, `firestore.rules`, `eslint.config.mjs`, `security_spec.md`, `walkthrough.md` | Phase 2–13 | `DONE` | Zero-trust 47-path schema, hardened & deployed security rules, ESLint security plugin, Security Summary & PoC Verification report. |
| `src/client/auth/*`, `src/client/components/AuthModal.tsx`, `src/client/modules/identity/*` | Phase 2, 12 | `DONE` | Auth modal, firm onboarding, team & invitations, firm settings w/ filterable audit export, profile & sessions, audit logs. |
| `src/client/modules/crm/*` | Phase 3 | `DONE` | Practice setup, departments, Jalali holidays, 11-stage client CRM, inquiries, conflict review, consultations. |
| `src/client/modules/matters/*` | Phase 4 | `DONE` | Matter workspace, temporary vs official matters, proceedings, case references, parties, timeline events, internal notes & Client Portal view. |
| `src/client/modules/schedule/*` | Phase 5, 12 | `DONE` | Recurring tasks, overdue escalation, statutory deadline calculator w/ lawyer-only verification, Jalali calendar w/ conflict detection, Workspace & Portal Overview views. |
| `src/client/modules/documents/*` | Phase 6 | `DONE` | Private chunked document vault, version history, client portal visibility & upload requests, server-side OCR extractor & inspector UI. |
| `src/client/modules/messaging/*` | Phase 7 | `DONE` | Channel-isolated staff/client messaging, read receipts, document attachments, in-app notification center, preferences & server dispatch UI. |
| `src/client/modules/finance/*` | Phase 8 | `DONE` | Integer IRR/IRT invoices, installment plans, manual payments, refunds, case expenses, immutable ledger & client portal sandbox payment checkout. |
| `src/client/modules/ai/*`, `src/client/modules/rag/*` | Phase 9–11 | `DONE` | Firm AI governance policy, session workspace, Legal Knowledge Base ingestion & verification, semantic RAG retrieval (`gemini-embedding-2`), deep document analysis, persistent legal drafting with immutable version history, two-step lawyer approval/finalization & usage audit log. |
| `src/client/modules/reports/*` | Phase 12 | `DONE` | Role-scoped executive, matter, lawyer workload, schedule, finance, AI governance & audit reports with print & formula-safe CSV export. |

---

## 4. Database Schema Registry (Cloud Firestore)

- `/users/{userId}` (`UserProfile` — non-PII profile & workspace preference)
- `/users/{userId}/private/info` (`UserPrivateInfo` — owner-only email, mobile, nationalId)
- `/users/{userId}/sessions/{sessionId}` (`UserSession` — device sessions & revocation)
- `/users/{userId}/memberships/{firmId}` (`UserFirmLink` — user-owned firm index)
- `/users/{userId}/auditLogs/{logId}` (`AuditLog` — append-only personal security log)
- `/firms/{firmId}` (`Firm` — tenant workspace root)
- `/firms/{firmId}/memberships/{memberUid}` (`FirmMembership` — authoritative firm roles & status)
- `/firms/{firmId}/auditLogs/{logId}` (`AuditLog` — append-only firm security audit trail)
- `/firms/{firmId}/settings/practice` (`FirmPracticeConfig` — hours, specialties, default fee, conflict threshold)
- `/firms/{firmId}/departments/{departmentId}` (`FirmDepartment` — practice departments)
- `/firms/{firmId}/holidays/{holidayId}` (`FirmHoliday` — Jalali non-working holidays)
- `/firms/{firmId}/clients/{clientId}` (`ClientRecord` — staff-only CRM & 11-stage lifecycle)
- `/firms/{firmId}/inquiries/{inquiryId}` (`ClientInquiry` — intake requests)
- `/firms/{firmId}/opposingParties/{partyId}` (`OpposingParty` — adverse parties/orgs for conflict checks)
- `/firms/{firmId}/conflictChecks/{checkId}` (`ConflictCheck` — human-reviewed conflict runs)
- `/firms/{firmId}/consultations/{consultationId}` (`Consultation` — consultations & conversion)
- `/firms/{firmId}/matters/{matterId}` (`Matter` — temporary vs formal legal cases & 10-state status machine)
- `/firms/{firmId}/matters/{matterId}/proceedings/{proceedingId}` (`MatterProceeding` — court/tribunal proceeding stages)
- `/firms/{firmId}/matters/{matterId}/caseReferences/{referenceId}` (`CaseReference` — official judiciary & archive numbers)
- `/firms/{firmId}/matters/{matterId}/parties/{partyId}` (`MatterParty` — staff-only parties, opposing parties & witnesses)
- `/firms/{firmId}/matters/{matterId}/events/{eventId}` (`MatterEvent` — immutable timeline & status transition log)
- `/firms/{firmId}/matters/{matterId}/notes/{noteId}` (`MatterInternalNote` — strictly `INTERNAL_STAFF_ONLY` attorney notes)
- `/firms/{firmId}/tasks/{taskId}` (`MatterTask` — staff-only tasks, recurrence, overdue tracking)
- `/firms/{firmId}/deadlines/{deadlineId}` (`LegalDeadline` — typed legal deadlines w/ source attribution & lawyer verification)
- `/firms/{firmId}/calendarEvents/{eventId}` (`CalendarEvent` — Jalali hearings, meetings, filing appointments, lawyer blocks)
- `/firms/{firmId}/documents/{docId}` (`FirmDocument` — private document metadata, confidentiality tier, OCR summary, portal upload requests)
- `/firms/{firmId}/documents/{docId}/versions/{versionId}` (`DocumentVersion` — immutable file version metadata w/ SHA-256 & chunk count)
- `/firms/{firmId}/documents/{docId}/versions/{versionId}/chunks/{chunkId}` (`DocumentChunk` — immutable `<500KB` base64 payload slices)
- `/firms/{firmId}/documents/{docId}/ocrRecords/{ocrId}` (`DocumentOcrRecord` — staff-only OCR extraction output)
- `/firms/{firmId}/threads/{threadId}` (`MessageThread` — channel-isolated `INTERNAL_STAFF` vs `CLIENT_PORTAL` threads)
- `/firms/{firmId}/threads/{threadId}/messages/{messageId}` (`ThreadMessage` — immutable messages w/ read receipts & document links)
- `/firms/{firmId}/notifications/{notificationId}` (`FirmNotification` — recipient-scoped in-app alerts)
- `/firms/{firmId}/notificationPrefs/{prefUid}` (`NotificationPreference` — per-member channel toggles)
- `/firms/{firmId}/invoices/{invoiceId}` (`Invoice` — single-currency IRR/IRT invoices with integer totals & portal visibility)
- `/firms/{firmId}/installments/{installmentId}` (`InvoiceInstallment` — installment schedule & due dates)
- `/firms/{firmId}/payments/{paymentId}` (`PaymentRecord` — immutable payment and refund receipts)
- `/firms/{firmId}/expenses/{expenseId}` (`CaseExpense` — staff-only operational & matter expenses)
- `/firms/{firmId}/ledger/{entryId}` (`LedgerEntry` — immutable append-only firm accounting journal)
- `/firms/{firmId}/aiPolicies/{policyId}` (`AiGovernancePolicy` — firm-level AI consent, source allowlist, retention & mandatory review controls)
- `/firms/{firmId}/aiSessions/{sessionId}` (`AiAssistantSession` — staff-only legal AI interaction sessions)
- `/firms/{firmId}/aiSessions/{sessionId}/messages/{messageId}` (`AiAssistantMessage` — AI turns with citations & mandatory lawyer verification state)
- `/firms/{firmId}/aiUsageLogs/{logId}` (`AiUsageLog` — immutable append-only AI assistant invocation audit logs)
- `/firms/{firmId}/knowledgeSources/{sourceId}` (`KnowledgeSource` — legal knowledge base sources with category & lawyer verification status)
- `/firms/{firmId}/knowledgeChunks/{chunkId}` (`KnowledgeChunk` — immutable chunked legal segments with `gemini-embedding-2` vectors for grounded RAG)
- `/firms/{firmId}/aiDrafts/{draftId}` (`AiDraft` — structured legal drafts with human review status & terminal `FINALIZED` lock)
- `/firms/{firmId}/aiDrafts/{draftId}/versions/{versionId}` (`AiDraftVersion` — immutable snapshot history of AI generations & manual lawyer edits)
- `/invitations/{invitationId}` (`Invitation` — email-verified staff/client invitations)

---

## 5. API Endpoints Registry

| Method & Path | Phase | Auth | Notes |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/health` | Phase 1 | Public | Returns service status, phase, `Asia/Tehran`, and `traceId`. |
| `GET /api/v1/auth/session` | Phase 2 | Bearer ID Token | Verifies Firebase ID token (`email_verified == true`), returns `uid`, `email`, `traceId`. |
| `POST /api/v1/ocr/extract` | Phase 6 | Bearer ID Token | Server-side Gemini OCR (`gemini-4-hydrogen`), MIME-validated, returns structured Persian text/summary/dates/parties; 503 if `GEMINI_API_KEY` missing. |
| `POST /api/v1/notifications/dispatch` | Phase 7 | Bearer ID Token | External Email/SMS adapter reporting `DISPATCHED` or `NOT_CONFIGURED_SANDBOX` transparently. |
| `POST /api/v1/payments/sandbox/checkout` | Phase 8 | Bearer ID Token | Creates an HMAC-SHA256 signed sandbox payment checkout token; reports `SANDBOX` mode unless live PSP is configured. |
| `POST /api/v1/payments/sandbox/verify` | Phase 8 | Bearer ID Token | Verifies HMAC token signature, expiry, and caller UID, simulating `VERIFIED_SANDBOX` or `FAILED_SANDBOX`. |
| `POST /api/v1/ai/assistant` | Phase 9 | Bearer ID Token | Server-side Gemini 4 Hydrogen legal assistant with prompt-injection delimiter isolation, source gating & `needsHumanReview: true`; 503 if `GEMINI_API_KEY` missing. |
| `POST /api/v1/rag/embed` | Phase 10 | Bearer ID Token | Server-side overlapping Persian chunking & `gemini-embedding-2` embedding generation for legal knowledge sources; 503 if `GEMINI_API_KEY` missing. |
| `POST /api/v1/rag/query-embed` | Phase 10 | Bearer ID Token | Server-side `gemini-embedding-2` query vector generator for semantic RAG retrieval; 503 if `GEMINI_API_KEY` missing. |
| `POST /api/v1/ai/analyze-document` | Phase 11 | Bearer ID Token | Server-side Gemini 4 Hydrogen deep document analyzer extracting executive summary, timeline, clause risks, inconsistencies, and citations; 503 if `GEMINI_API_KEY` missing. |
| `POST /api/v1/ai/draft` | Phase 11 | Bearer ID Token | Server-side Gemini 4 Hydrogen structured legal draft generator with prompt isolation, citations, and `needsHumanReview: true`; 503 if `GEMINI_API_KEY` missing. |

---

## 6. Test Results Registry

- `tests/jalali.test.ts`: 3/3 passed (Vitest)
- `tests/currency.test.ts`: 3/3 passed (Vitest)
- `tests/validation.test.ts`: 3/3 passed (Vitest)
- `tests/health.api.test.ts`: 3/3 passed (Vitest + Supertest — `PRODUCTION_READY` status, `capabilities`, `traceId`, localized `404`)
- `tests/roles.test.ts`: 5/5 passed (Vitest — 11 roles, Phase 2–12 permission boundaries, schemas)
- `tests/auth.api.test.ts`: 5/5 passed (Vitest + Supertest — bearer auth & verified email checks)
- `tests/conflictMatcher.test.ts`: 4/4 passed (Vitest — Persian normalization, threshold matching, human review invariant)
- `tests/crmValidation.test.ts`: 4/4 passed (Vitest — 11 stages, practice config, holidays, inquiries, consultations)
- `tests/matterStateMachine.test.ts`: 4/4 passed (Vitest — 10-state transition rules, mandatory reasons, role gates)
- `tests/matterValidation.test.ts`: 2/2 passed (Vitest — temporary/formal matters, proceedings, case references, Jalali events, notes)
- `tests/scheduleCalculator.test.ts`: 7/7 passed (Vitest — Jalali month grid, holiday deadline rollover, recurring tasks, overlap conflict detector, schemas)
- `tests/documentTypes.test.ts`: 4/4 passed (Vitest — MIME allowlist, path sanitization, base64 chunking, 5MB limit)
- `tests/ocr.api.test.ts`: 4/4 passed (Vitest + Supertest — authenticated OCR endpoint, MIME rejection, missing-key 503 behavior)
- `tests/messagingTypes.test.ts`: 2/2 passed (Vitest — messaging thread, reply, preference & dispatch schemas)
- `tests/notifications.api.test.ts`: 3/3 passed (Vitest + Supertest — auth gate, payload validation, transparent sandbox response)
- `tests/financeTypes.test.ts`: 5/5 passed (Vitest — integer currency calculations, installment remainder split, summary metrics, Zod schemas)
- `tests/payments.api.test.ts`: 3/3 passed (Vitest + Supertest — auth gate, HMAC signature/UID checks, VERIFIED_SANDBOX / FAILED_SANDBOX)
- `tests/aiTypes.test.ts`: 3/3 passed (Vitest — prompt-injection delimiter isolation, mandatory lawyer review policy, request/review schemas)
- `tests/ai.api.test.ts`: 4/4 passed (Vitest + Supertest — auth gate, consent enforcement, structured citations, 503 when `GEMINI_API_KEY` missing)
- `tests/ragTypes.test.ts`: 3/3 passed (Vitest — Persian normalization, overlapping chunking & sanitization, hybrid cosine/lexical ranking, matter isolation & unverified RAG labels)
- `tests/rag.api.test.ts`: 3/3 passed (Vitest + Supertest — auth/email-verified gate, 400 validation, structured `gemini-embedding-2` embeddings, 503 when `GEMINI_API_KEY` missing)
- `tests/draftingTypes.test.ts`: 3/3 passed (Vitest — isolated document/drafting prompt sanitization, two-step finalization policy, Zod bounds)
- `tests/drafting.api.test.ts`: 4/4 passed (Vitest + Supertest — auth gate, consent enforcement, structured document analysis & legal drafting, 503 when `GEMINI_API_KEY` missing)
- `tests/reportTypes.test.ts`: 5/5 passed (Vitest — role-scoped report tab gating, matter/workload/schedule/finance/AI analytics, CSV formula-injection neutralization & UTF-8 BOM)
- `tests/firestore.rules.test.ts`: 4/4 passed (Vitest — 47-path blueprint sync, Pillar 8 list isolation, Dirty Dozen + Phase 3–13 security invariants)
- `tests/security.audit.test.ts`: 6/6 passed (Vitest + Supertest — HTTP security headers, `400`/`413` JSON parser error envelopes, `502` upstream error sanitization, fail-closed `401`/`403` across all 10 protected routes, prompt-injection & CSV formula neutralization)
- `npx eslint firestore.rules`: 0 errors, 0 warnings
- Headless Chromium live check (`1440x900` & `390x844`): Passed (RTL, zero console/page errors, zero horizontal overflow)

---

## 7. Known Architectural Notes

1. **Email/Password Sign-In Enablement**: Google Sign-In works immediately via Firebase Auth. If firm administrators or users wish to sign in with Email/Password in addition to Google Sign-In, enable the **Email/Password** sign-in provider in Firebase Authentication Console.
2. **Private Chunked Document Storage**: Documents use chunked private Firestore payloads (`<500KB` per chunk, 5 MiB max per version, SHA-256 verified) with live parent `clientVisible` rule checks and zero public URLs.
3. **Server-Side Gemini OCR, AI Assistant, Document Drafting & RAG Embeddings**: `POST /api/v1/ocr/extract`, `POST /api/v1/ai/{assistant,analyze-document,draft}`, `POST /api/v1/rag/embed`, and `POST /api/v1/rag/query-embed` use `@google/genai` (`^3.7.0`, `gemini-4-hydrogen` + `gemini-embedding-2`) strictly on the Express server with `GEMINI_API_KEY` from environment secrets (`503 GEMINI_API_KEY_MISSING` when unset).
4. **Notification Channel Adapter**: `POST /api/v1/notifications/dispatch` checks server-side `EMAIL_PROVIDER_API_KEY` and `SMS_PROVIDER_API_KEY`; when unset, it reports `NOT_CONFIGURED_SANDBOX` honestly without claiming real external delivery.
5. **Sandbox Payment Gateway**: `POST /api/v1/payments/sandbox/checkout` and `/verify` operate transparently in `SANDBOX` mode unless `LIVE_PSP_MERCHANT_ID` and production PSP verification are explicitly configured and approved.

---

## 8. Final Project Delivery Status

- **All Phases (Phase 0 through Phase 14) Completed & Verified (`PASSED`)**: Refer to `/docs/DEPLOYMENT_RUNBOOK.md` and `/walkthrough.md` for pre-launch environment secrets (`GEMINI_API_KEY`, optional Email/SMS/PSP keys), Firebase Email/Password provider toggle, and Firestore PITR backup configuration.
