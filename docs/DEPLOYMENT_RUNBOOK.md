# Sina Legal Automation — Production Deployment & Operations Runbook

## 1. Runtime Architecture & Prerequisites
- **Runtime**: Node.js `v22+` (`type: "module"`, native TypeScript execution via `node server.ts`), Express `4.x`, Vite `8.x` static client bundle (`dist/`).
- **Database & Auth**: Firebase Authentication + Cloud Firestore Enterprise Edition
  - Project ID: `gen-lang-client-0843182060`
  - Firestore Database ID: `ai-studio-sinalegalautomat-9ab85800-7b1c-471e-8e5f-3ff2b0228b3a`
  - Timezone baseline: `Asia/Tehran` (Jalali calendar calculations and financial reporting)

---

## 2. Environment Configuration (Secrets Panel / Cloud Env)
Define secrets strictly on the server runtime environment (never prefix with `VITE_`). Reference `.env.example`:

| Variable | Required | Purpose | Behavior When Unset |
| :--- | :--- | :--- | :--- |
| `PORT` | Optional (default `3000`) | Listening HTTP port (`0.0.0.0`) | Defaults to `3000` |
| `NODE_ENV` | Production (`production`) | Enables `dist/` static serving w/ immutable asset cache | Runs Vite dev middleware |
| `GEMINI_API_KEY` | Recommended for AI/OCR/RAG | Server-side Gemini (`gemini-4-hydrogen`, `gemini-embedding-2`) calls | AI/OCR/RAG endpoints return `503 GEMINI_API_KEY_MISSING` cleanly |
| `APP_URL` | Platform-injected | Canonical Cloud Run deployment URL | — |
| `EMAIL_PROVIDER_API_KEY` | Optional | Production transactional email notifications | Reports `NOT_CONFIGURED_SANDBOX` transparently |
| `SMS_PROVIDER_API_KEY` | Optional | Production SMS notifications | Reports `NOT_CONFIGURED_SANDBOX` transparently |
| `LIVE_PSP_MERCHANT_ID` | Optional | Live Iranian PSP settlement toggle | Sandbox gateway stays active transparently (`SANDBOX`) |

> Note: Server-side sandbox payment HMAC signing uses an in-memory `crypto.randomBytes(32)` key fallback when `PAYMENT_SANDBOX_SECRET` is omitted; configure a stable secret in multi-instance production deployments if sandbox checkout tokens must survive container restarts.

---

## 3. Build, Verification & Deployment Sequence
1. **Run Automated Test Suite**:
   ```bash
   npm test
   ```
   Confirms all unit, RBAC, state machine, schedule, finance, AI isolation, RAG, CSV safety, API endpoint, Firestore rules, and security audit tests pass.
2. **Validate TypeScript & Firestore Security Rules**:
   ```bash
   npm run lint
   npx eslint firestore.rules
   ```
3. **Build Production Client Bundle**:
   ```bash
   npm run build
   ```
   Generates hashed, code-split chunks in `dist/assets/` and copies static assets cleanly.
4. **Deploy Hardened Firestore Rules**:
   Deploy `/firestore.rules` via AI Studio `DeployRules` or Firebase CLI targeting database `ai-studio-sinalegalautomat-9ab85800-7b1c-471e-8e5f-3ff2b0228b3a`.
5. **Start Production Server**:
   ```bash
   NODE_ENV=production npm start
   ```
   Serves immutable static assets (`maxAge: 1y`), `Cache-Control: no-store` for `index.html`, API routes under `/api/v1/*`, and graceful shutdown on `SIGTERM`/`SIGINT`.

---

## 4. Health Monitoring & Readiness Probes
- **Endpoint**: `GET /api/v1/health` (public, no secrets exposed)
- **Expected HTTP 200 Payload**:
  - `status: "ok"`
  - `phase: "PRODUCTION_READY"`
  - `timezone: "Asia/Tehran"`
  - `capabilities`: safe booleans (`aiConfigured`, `emailConfigured`, `smsConfigured`, `paymentGatewayMode`)
  - `traceId`: matches `X-Trace-Id` response header for log correlation.

---

## 5. Firebase Auth & Data Backup / Recovery Checklist
1. **Authentication Providers**:
   - Google Sign-In is provisioned by default.
   - To enable Email/Password login in production, activate the **Email/Password** provider inside **Firebase Console -> Authentication -> Sign-in method**.
   - Ensure authorized production domains (`*.run.app` and any custom legal firm domain) are listed under **Authentication -> Settings -> Authorized domains**.
2. **Backup & Point-in-Time Recovery (PITR)**:
   - Enable Cloud Firestore **Point-in-Time Recovery (PITR)** and daily automated scheduled exports to a restricted Cloud Storage bucket (`gs://<project>-firestore-backups`) in the **Firebase / Google Cloud Console** before onboarding live client firms.
   - Verify restore drills quarterly into an isolated staging database ID and validate `firms/{firmId}`, `matters`, `documents/versions/chunks`, `invoices`, and `auditLogs` integrity before switching production traffic.
3. **Incident Response & Token Revocation**:
   - Every firm action writes append-only `auditLogs` entries (`firms/{firmId}/auditLogs` and `users/{uid}/auditLogs`).
   - Suspected account compromise can be mitigated immediately by suspending membership (`status: 'SUSPENDED'`) in **Team & Permissions** or revoking sessions in **Profile & Sessions**, enforced immediately by `firestore.rules` (`isActiveFirmMember`).
   - All AI assistant outputs, document analyses, and generated legal drafts remain human-gated (`PENDING_LAWYER_REVIEW` -> two-step lawyer `FINALIZED` lock) with zero autonomous external judicial filings.
