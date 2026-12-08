# Permission Matrix & Authorization Model — SINA LEGAL AUTOMATION

## 1. Defense-in-Depth Authorization Rules
Every protected API route enforces three ordered checks on the server:
1. **Authentication (`requireAuth`)**: Validates Firebase ID token and resolves active `users` record (`status === 'ACTIVE'`).
2. **Tenant Context (`requireFirmMembership`)**: Validates `:firmId` against `firm_memberships` (`status === 'ACTIVE'`), loading effective roles and permission codes for that firm only.
3. **Resource & Attribute Authorization (`authorize(permission, resourceCtx)`)**:
   - **RBAC**: Checks role-granted permissions (customizable per firm within safe ceilings).
   - **ABAC / Ownership**: Checks `lawyer_assignments` for matter-restricted roles, `document_permissions` / `client_visible` flags for documents, and `CLIENT` ownership (`matter_parties.client_id === callerClientId`).

*Note: `PLATFORM_SUPER_ADMIN` can inspect tenant health, billing plans, and metadata, but **cannot** read private firm matter contents, internal notes, or privileged client documents unless an explicit, audited support-impersonation grant exists (deferred).*

---

## 2. Initial 11 Roles & Capability Matrix

| Capability / Resource | SUPER ADMIN | FIRM OWNER | FIRM ADMIN | SENIOR LAWYER | LAWYER | JUNIOR LAWYER | LEGAL ASST | INTERN | SECRETARY | FINANCE OFFICER | CLIENT |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Platform Tenant Admin** | Full | — | — | — | — | — | — | — | — | — | — |
| **Firm Settings & Roles** | — | Full | Full | — | — | — | — | — | — | — | — |
| **Staff Invitations** | — | Full | Full | — | — | — | — | — | — | — | — |
| **Audit Logs (Firm)** | Meta | Full | Read | — | — | — | — | — | — | Finance | — |
| **Client CRM & Inquiries** | — | Full | Full | Full | Assigned | Assigned | Assigned | Read* | Intake | Read | Own |
| **Conflict Check & Review** | — | Approve | Approve | Approve | Run/Approve | Run | Run | — | Run | — | — |
| **Consultations** | — | Full | Full | Full | Assigned | Assigned | Assist | — | Schedule | Fee Status | Own |
| **Matters (Create/Edit)** | — | Full | Full | Full | Full/Assigned | Assigned | Assist | Draft* | — | — | View Own |
| **Matter Status & Close** | — | Full | Full | Assigned | Assigned | Propose | — | — | — | — | — |
| **Internal Matter Notes** | — | Full | Read* | Assigned | Assigned | Assigned | Assigned | — | — | — | **NEVER** |
| **Tasks & Deadlines** | — | Full | Full | Assigned | Assigned | Assigned | Assigned | Assigned | Calendar | — | View Due* |
| **Verify Calc. Deadlines** | — | Yes | — | Yes | Yes | — | — | — | — | — | — |
| **Documents (Upload/Read)** | — | Full | Full | Assigned | Assigned | Assigned | Assigned | Assigned* | Intake Docs | Invoices | Client-Visible |
| **Toggle Client Visibility** | — | Yes | Yes | Assigned | Assigned | — | — | — | — | — | — |
| **Client Messages** | — | Full | Full | Assigned | Assigned | Assigned | Assigned | — | Intake | Billing | Own Matters |
| **Invoices & Payments** | — | Full | Full | View Assigned | View Assigned | — | — | — | — | Full | Own Invoices |
| **AI Assistant & Drafts** | — | Full | Config | Assigned | Assigned | Draft Only | Draft Only | — | — | — | — |
| **Approve Final AI Draft** | — | Yes | — | Yes | Yes | — | — | — | — | — | — |
| **Firm Reports** | — | Full | Full | Own/Team | Own | Own | — | — | Schedule | Financial | — |

*\* Restricted by explicit assignment (`lawyer_assignments`), department scope, or `client_visible = true` attribute.*

---

## 3. Multi-Firm & Conflict Rules
- A user holding memberships in **Firm A** and **Firm B** receives separate `firm_memberships` rows and separate scoped JWT/request contexts (`X-Firm-Id` / `/api/v1/firms/:firmId/...`).
- Queries never span multiple `firm_id`s in a single workspace request.
- Clients only access data where `matter_parties` links their verified `client_id` within that `firm_id`, and only fields/documents/messages marked `client_visible = true`.
