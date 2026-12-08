# Product Requirements Document (PRD) — SINA LEGAL AUTOMATION

## 1. Product Vision & Target Users
**Sina Legal Automation** (`اتوماسیون حقوقی سینا`) is a multi-tenant legal practice management, client portal, and AI-assisted legal operations platform designed in Persian (full RTL) with internal English engineering conventions.

### Target Personas
1. **Law Firm Owners & Administrators**: Configure firm workspaces, manage staff, permissions, departments, holidays, financial settings, templates, and audit logs.
2. **Lawyers (Senior, Practicing, Junior) & Support Staff (Legal Assistant, Intern, Secretary)**: Manage inquiries, conflict checks, consultations, legal matters, court proceedings, deadlines, tasks, calendars, documents, client messages, and AI-assisted drafting/research.
3. **Finance Officers**: Issue invoices, track consultation fees, installments, receipts, expenses, refunds, and financial ledgers.
4. **Clients**: Submit inquiries, book consultations, view authorized matters, upload documents, communicate securely, and track/pay invoices.
5. **Platform Super Admin**: Oversee tenant health and platform-level governance without unauthorized exposure of private firm case files.

---

## 2. Core Functional Requirements (Phased Delivery)

### Release Horizon A — Core Legal Practice MVP (Phases 1–5)
- **Design System & Persian RTL Shell (Phase 1)**: Original legal identity (deep navy `#0F1E36`, warm brass gold `#B8893A`, crisp neutral surfaces, teal positive states), `Vazirmatn` typography, light/dark themes, logical CSS RTL, responsive desktop/tablet/mobile navigation, accessible reusable primitives.
- **Identity, Auth & Multi-Tenancy (Phase 2)**: Firebase Authentication + server-verified tokens, firm workspace creation, multi-firm user membership, invitation onboarding, 11 initial roles + granular RBAC/ABAC permissions, session & audit trails, strict tenant isolation.
- **Firm Onboarding & Client CRM (Phase 3)**: Guided firm setup (departments, specialties, working hours, holidays, currency unit), client inquiry capture, 11-stage client lifecycle (`LEAD` -> `ACTIVE_CLIENT` / `DECLINED` / `ARCHIVED`), configurable conflict-of-interest matching across clients/opposing parties/matters with mandatory human review, consultation scheduling & conversion to client/matter.
- **Matters & Case Workflows (Phase 4)**: Explicit separation of `Client`, `Matter`, `Proceeding`, and `CaseReference`. Support for temporary matters vs. official court matters, 10-state strict matter lifecycle state machine (`DRAFT` -> `INTAKE` -> `ACTIVE` -> `CLOSED`/`ARCHIVED`) with transition reasons, parties/opposing parties, lawyer assignments, chronological timelines, and internal notes.
- **Tasks, Deadlines & Jalali Calendar (Phase 5)**: Tasks, priorities, recurring tasks, overdue escalation, typed legal deadlines (`MANUAL`, `CALCULATED`, `COURT_SPECIFIED`, `INTERNAL_REMINDER`) with explicit rule/holiday/verification metadata, lawyer & firm calendars, hearing scheduling, conflict detection, and `Asia/Tehran` Jalali date presentation.

### Release Horizon B — Documents, Communication & Finance (Phases 6–8)
- **Document Management & OCR (Phase 6)**: Private file storage (no public URLs), MIME + magic-byte validation, SHA-256 checksums, versioning, document categories, client-visibility toggles, client-side photo cleanup preview (crop/rotate/contrast) preserving original files, and server-side OCR marked strictly as unverified extracted text.
- **Secure Messaging & Notifications (Phase 7)**: Matter-scoped conversations, strict separation of client-visible messages vs. internal staff notes, read receipts, attachments, in-app notification center, and email/SMS provider abstraction.
- **Financial Management (Phase 8)**: Integer minor-unit accounting (`IRR` or `IRT` explicitly configured per firm, never mixed), invoices, line items, consultation fees, installments, expenses, refunds, server-verified payment provider abstraction (sandbox mode by default; live gateway gated behind explicit approval), and immutable financial ledger entries.

### Release Horizon C — AI Legal Assistant & Governance (Phases 9–14)
- **AI Legal Assistant Foundation (Phase 9)**: Server-side Gemini integration via provider abstraction, firm/matter AI consent gates, explicit source category toggles (Internet, Official Legal, Private Firm), prompt-injection isolation, usage logging.
- **Legal Knowledge Base & RAG (Phase 10)**: Ingestion, chunking, embeddings, tenant-aware and permission-aware retrieval, explicit citations, unverified-source labeling.
- **AI Analysis & Drafting (Phase 11)**: Matter/document summarization, fact/timeline/inconsistency extraction, editable draft generation with mandatory lawyer approval and version history; zero autonomous filing.
- **Reporting, QA & Production Readiness (Phases 12–14)**: Role-scoped operational/financial dashboards, full security/tenant-isolation/accessibility/performance verification, backup/recovery testing, and deployment documentation.

---

## 3. Non-Functional Requirements
- **Localization**: Primary UI in Persian (`fa-IR`, `dir="rtl"`, Jalali calendar, `Asia/Tehran`, localized errors). Internal codebase/schema/APIs in English.
- **Security & Privacy**: Server-side authz on every endpoint, zero cross-tenant data leakage, tamper-evident audit logs without credential/content leakage, private document access via signed/authorized endpoints.
- **Performance Targets** (to be measured in Phase 13): P95 `< 500ms` for standard DB CRUD endpoints under baseline test load; async job execution for heavy document/AI tasks.
- **Accessibility**: Target WCAG 2.2 AA contrast, keyboard navigation, semantic landmarks, and focus indicators.

---

## 4. Explicitly Deferred Scope
- Native iOS/Android mobile apps.
- Public lawyer ratings or automated "success-rate" rankings.
- Automated legal outcome prediction or autonomous court filing.
- Unverified automatic statutory deadline calculation.
- Microservices, Kubernetes, Redis/BullMQ, blockchain, and multi-PSP live billing prior to explicit approval.
