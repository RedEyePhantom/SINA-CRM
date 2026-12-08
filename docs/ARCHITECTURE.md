# System Architecture Overview — SINA LEGAL AUTOMATION

## 1. Architectural Style: Modular Monolith
The platform uses a **domain-oriented Modular Monolith** served from a single Node.js/Express entrypoint (`server.ts`) hosting both REST APIs (`/api/v1/*`) and the React + Vite frontend (`vite.middlewares` in development, static `dist/` in production) on port `3000`.

### Layer Boundaries (Strict Unidirectional Dependencies)
1. **Presentation (`src/client/`)**: React 19 UI components, RTL layout shell, theme tokens, API client, form validation. Never holds secrets or enforces security boundaries.
2. **API / Transport (`src/server/routes/`, `src/server/middleware/`)**: Express routers, Zod request/response validation, rate limiting, Firebase token verification, firm context resolution, error normalization.
3. **Application Services (`src/modules/<domain>/service.ts`)**: Use-case orchestration, RBAC/ABAC authorization checks, state-machine validation, audit event emission, transaction coordination.
4. **Domain Logic (`src/modules/<domain>/domain.ts`)**: Pure TypeScript business rules (matter state transitions, conflict-match scoring, deadline validation, monetary arithmetic) with zero UI/DB framework coupling.
5. **Infrastructure (`src/db/`, `src/server/infra/`)**: Drizzle ORM repositories (`TenantScopedRepository`), Cloud SQL `pg.Pool`, private storage adapter, DB-backed job queue, Gemini AI provider adapter, structured logger.

---

## 2. Application Module Map & Dependencies

```
[1. Core & Infra] (Config, Logger, DB Pool, Auth Middleware, Audit, BackgroundJobs)
       │
       ├──► [2. Identity & Tenancy] (Users, Firms, Memberships, Roles, Permissions, Invitations)
       │          │
       │          ├──► [3. Firm Settings & Templates] (Departments, Holidays, Financial/AI Config)
       │          │
       │          └──► [4. CRM & Consultations] (Inquiries, Clients, Opposing Parties, ConflictCheck, Consultations)
       │                     │
       │                     └──► [5. Legal Matters] (Matters, Proceedings, CaseRefs, Assignments, Timeline, Notes)
       │                                │
       │                                ├──► [6. Tasks, Deadlines & Calendar] (Tasks, Deadlines, Hearings, Jalali Calendar)
       │                                ├──► [7. Documents & OCR] (Private Storage, Versions, Permissions, OCR Jobs)
       │                                ├──► [8. Messaging & Notifications] (Conversations, Internal Notes, Alerts)
       │                                └──► [9. Finance & Ledger] (Invoices, Payments, Sandbox Adapter, Ledger)
       │                                           │
       │                                           └──► [10. AI Assistant & RAG] (Gemini Provider, Sources, Chunks, Drafts, Approvals)
       │                                                      │
       │                                                      └──► [11. Reporting & Admin] (Operational/Workload/Financial Reports)
```

*Rule: No circular dependencies. Downstream modules may read upstream services/events, never vice versa.*

---

## 3. Initial Navigation Structure (Role-Sensitive)

### A. Public Entry (`/`)
- Product identity & capability overview (Persian RTL)
- Lawyer / Staff Sign-In
- Client Sign-In & Registration
- Public Consultation / Inquiry Request form (routes to target firm workspace)

### B. Lawyer & Firm Workspace (`/app/:firmSlug/...`)
1. **نمای کلی (Overview)**: Today's priorities, upcoming hearings, urgent deadlines, pending client actions (real DB counts only; zero fabricated metrics).
2. **پرونده‌ها (Matters)**: Active/temporary matters, proceedings, parties, timeline, status transitions, internal notes.
3. **موکلین (Clients)**: Client directory, lifecycle stages, conflict checks, contact/identity records.
4. **پذیرش و مشاوره‌ها (Intake & Consultations)**: Inquiries, conflict reviews, scheduled consultations, conversion to matter.
5. **تقویم (Calendar)**: Jalali firm/lawyer calendar, hearings, appointments, conflict checks.
6. **وظایف و مهلت‌ها (Tasks & Deadlines)**: Assigned tasks, typed legal deadlines, verification status.
7. **اسناد (Documents)**: Matter documents, versions, visibility controls, OCR text review.
8. **ارتباطات (Communication)**: Client-visible matter threads vs. separated internal staff notes.
9. **امور مالی (Finance)**: Invoices, receipts, consultation fees, installments, expenses, ledger.
10. **دستیار هوش مصنوعی (AI Legal Assistant)**: Matter-scoped Q&A, source toggles, editable legal drafts with approval flow.
11. **گزارش‌ها (Reports)**: Lawyer workload, matter lifecycle, financial summaries.
12. **تیم (Team)**: Staff invitations, profiles, departments, role assignments.
13. **تنظیمات موسسه (Firm Settings)**: Branding, holidays, currency unit, templates, audit log, AI privacy policy.

### C. Client Portal (`/portal/:firmSlug/...`)
1. **نمای کلی (Overview)**: Next required client actions, recent updates.
2. **پرونده‌های من (My Legal Matters)**: Authorized matters, proceedings, public milestones.
3. **اسناد من (Documents)**: Client-visible documents & secure upload.
4. **نوبت‌ها و جلسات (Appointments)**: Upcoming consultations & hearings.
5. **پیام‌ها (Messages)**: Secure matter-based messages with assigned team.
6. **صورتحساب‌ها و پرداخت (Invoices & Payments)**: Transparent invoices, receipts, authorized payment action.
7. **حساب کاربری (Profile & Settings)**: Contact details, active sessions.

---

## 4. API Architecture (`/api/v1/...`)
- **Versioning**: All endpoints prefixed with `/api/v1/`.
- **Tenant Scoping**: Protected firm endpoints use `/api/v1/firms/:firmId/...` validated by `requireFirmMembership` middleware.
- **Validation**: Every request body, query, and param parsed via Zod schemas before reaching application services.
- **Standard Error Envelope**:
  ```json
  {
    "error": {
      "code": "FORBIDDEN_TENANT_ACCESS",
      "message": "دسترسی به این پرونده مجاز نیست.",
      "traceId": "req_..."
    }
  }
  ```
- **Pagination & Filtering**: Cursor or `page`/`pageSize` (max 100) with explicit allowlisted `sortBy`/`sortOrder`.

---

## 5. Deployment & Google AI Studio Constraints
- **Port**: Single HTTP server bound to `0.0.0.0:3000`.
- **Database Connectivity**: Cloud SQL Auth Proxy Unix domain socket via `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (runtime) and `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (Drizzle Kit migrations).
- **Stateless Compute**: No reliance on sticky sessions or persistent container local disk; all state persisted in PostgreSQL (and private storage adapter).
- **No Unapproved Paid Services**: Gemini free-tier default (`gemini-4-hydrogen`), payment gateway strictly sandboxed until explicit approval.
