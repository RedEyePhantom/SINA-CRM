# Initial Database Architecture & ERD — SINA LEGAL AUTOMATION

## 1. Core Database Conventions
- **Engine**: PostgreSQL (Cloud SQL) accessed exclusively via Drizzle ORM (`drizzle-orm/node-postgres` + `pg.Pool`).
- **Primary Keys**: `UUID` (`defaultRandom()`) on all domain entities. National IDs are stored encrypted/validated as attributes, **never** as primary keys or public identifiers.
- **Tenant Isolation Key**: `firm_id UUID NOT NULL REFERENCES firms(id)` on every firm-scoped table.
- **Auditability**: `created_at`, `updated_at`, `created_by`, and soft-archival (`archived_at`) where legally required; immutable `audit_logs` and `financial_ledger_entries`.
- **Timestamps**: Canonical UTC (`timestamp with time zone`).

---

## 2. Conceptual Entity-Relationship Diagram

```mermaid
erDiagram
    firms ||--o{ firm_memberships : "has members"
    users ||--o{ firm_memberships : "belongs to"
    firm_memberships ||--o{ user_roles : "assigned"
    roles ||--o{ user_roles : "grants"
    roles ||--o{ role_permissions : "contains"
    permissions ||--o{ role_permissions : "defines"
    firms ||--o{ invitations : "sends"

    firms ||--o{ clients : "owns"
    clients ||--o{ client_inquiries : "initiates"
    clients ||--o{ consultations : "books"
    firms ||--o{ conflict_checks : "runs"

    firms ||--o{ matters : "manages"
    clients ||--o{ matter_parties : "participates in"
    matters ||--o{ matter_parties : "involves"
    matters ||--o{ proceedings : "contains"
    proceedings ||--o{ case_references : "tracks official IDs"
    matters ||--o{ lawyer_assignments : "assigned to"
    matters ||--o{ matter_events : "timeline"
    matters ||--o{ matter_status_history : "audit transitions"
    matters ||--o{ matter_tasks : "tasks"
    matters ||--o{ matter_deadlines : "deadlines"
    matters ||--o{ matter_notes : "internal notes"

    matters ||--o{ documents : "stores"
    documents ||--o{ document_versions : "versions"
    documents ||--o{ document_permissions : "ACL"
    documents ||--o{ extracted_texts : "OCR unverified"

    matters ||--o{ conversations : "threads"
    conversations ||--o{ messages : "messages"
    messages ||--o{ message_attachments : "links docs"

    matters ||--o{ invoices : "billed via"
    invoices ||--o{ invoice_items : "lines"
    invoices ||--o{ payments : "paid by"
    firms ||--o{ financial_ledger_entries : "immutable ledger"

    matters ||--o{ ai_interactions : "assists"
    matters ||--o{ ai_drafts : "generates"
    ai_drafts ||--o{ ai_draft_versions : "versions"
    ai_drafts ||--o{ ai_approvals : "lawyer sign-off"
```

---

## 3. Phased Migration Sequence

| Migration Phase | Tables Introduced | Key Constraints |
| :--- | :--- | :--- |
| **Phase 2 (Identity & Tenancy)** | `users`, `user_sessions`, `firms`, `firm_settings`, `firm_memberships`, `roles`, `permissions`, `role_permissions`, `user_roles`, `invitations`, `audit_logs` | Unique `(users.firebase_uid)`, unique `(firms.slug)`, unique `(firm_memberships.firm_id, user_id)`. |
| **Phase 3 (CRM & Onboarding)** | `departments`, `firm_holidays`, `clients`, `client_contacts`, `client_addresses`, `client_identifiers`, `client_inquiries`, `consultations`, `conflict_checks`, `conflict_check_matches` | Explicit `lifecycle_stage` enum; conflict matches require `review_status` (`PENDING`, `CLEARED`, `CONFIRMED_CONFLICT`). |
| **Phase 4 (Legal Matters)** | `matters`, `matter_parties`, `proceedings`, `case_references`, `lawyer_assignments`, `matter_events`, `matter_status_history`, `matter_notes`, `matter_relationships` | `matters.is_temporary` boolean + unique `(firm_id, internal_ref)` distinct from `case_references.official_case_number`. |
| **Phase 5 (Tasks & Calendar)** | `matter_tasks`, `matter_deadlines`, `calendar_events`, `lawyer_availabilities` | `matter_deadlines.source_type` (`MANUAL`, `CALCULATED`, `COURT_SPECIFIED`, `INTERNAL_REMINDER`) + `is_verified` boolean. |
| **Phase 6 (Documents & OCR)** | `document_categories`, `documents`, `document_versions`, `document_blobs`, `document_permissions`, `document_processing_jobs`, `extracted_texts` | `sha256_checksum`, `client_visible` boolean (default `false`), `extracted_texts.is_verified` (always `false` until reviewed). |
| **Phase 7 (Messaging)** | `conversations`, `conversation_participants`, `messages`, `message_attachments`, `notifications`, `notification_preferences` | `messages.visibility` (`CLIENT_VISIBLE`, `INTERNAL_STAFF_ONLY`) enforced server-side. |
| **Phase 8 (Finance)** | `invoices`, `invoice_items`, `payments`, `payment_attempts`, `refunds`, `expenses`, `financial_ledger_entries` | `BIGINT` amounts + explicit `currency_code` (`IRR` \| `IRT`); `CHECK (amount >= 0)`; append-only ledger. |
| **Phase 9–11 (AI & RAG)** | `ai_sources`, `ai_source_documents`, `document_chunks`, `embedding_records`, `ai_interactions`, `retrieval_records`, `ai_usage_records`, `ai_drafts`, `ai_draft_versions`, `ai_approvals`, `background_jobs` | Tenant-scoped `firm_id` + `matter_id` permission filters on every chunk/embedding; explicit `approved_by_user_id` required. |
