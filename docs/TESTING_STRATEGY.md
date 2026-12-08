# Initial Testing Strategy & Phase 1 Implementation Plan

## 1. Testing Pyramid & Tooling (Verified Compatible with Environment)

| Layer | Tooling | Scope & Execution Gate |
| :--- | :--- | :--- |
| **Static Analysis** | `tsc --noEmit` (`npm run lint`) + `vite build` | Mandatory on every phase before completion. Zero `any` shortcuts. |
| **Unit Tests** | **Vitest** | Domain rules: matter status state machine, conflict scoring, Jalali date conversions, monetary integer math, permission evaluator, prompt-sanitizer. |
| **Integration Tests** | **Vitest + Supertest** | Express REST routes + Zod validation + Firebase auth mock/verifier + Drizzle PostgreSQL queries + **Cross-Tenant Isolation Tests** (Firm A token vs. Firm B resource MUST return `403`/`404`). |
| **End-to-End (E2E) & Visual/RTL** | **Playwright** (binaries available in env) | Desktop (`1440x900`) and Mobile (`390x844`) RTL rendering, Light/Dark contrast, keyboard accessibility, and the 18 mandatory business journeys. |
| **Performance & Security** | Node benchmark / Playwright + Threat Checklist | Measure P95 API latency (`< 500ms` target on CRUD in Phase 13), verify `401`/`403` on unauthenticated/cross-tenant calls, verify zero leaked secrets in client bundle (`dist/`). |

### 18 Mandatory E2E Journeys (Introduced Incrementally Across Phases)
1. Firm registration & initial setup (Ph 2–3)
2. Staff invitation (Ph 2)
3. Lawyer login (Ph 2)
4. Client registration (Ph 2–3)
5. Client inquiry (Ph 3)
6. Conflict review (Ph 3)
7. Consultation booking (Ph 3)
8. Matter creation (Ph 4)
9. Temporary matter finalization (Ph 4)
10. Document upload (Ph 6)
11. Document retrieval (Ph 6)
12. Matter communication (Ph 7)
13. Invoice generation (Ph 8)
14. Payment sandbox workflow (Ph 8)
15. AI-assisted analysis (Ph 9–11)
16. Legal draft creation (Ph 11)
17. Lawyer approval (Ph 11)
18. Matter closure (Ph 4)

---

## 2. Phase 1 Implementation Plan — Project Foundation & Design System

**Objective**: Build a production-grade Persian RTL application shell, original visual identity, reusable design system primitives, responsive navigation skeleton, light/dark themes, Express+Vite `server.ts` foundation (`/api/v1/health`), and Vitest test harness — with **zero fake business data or stubbed dashboards**.

### Planned Tasks for Phase 1
1. **Server & Tooling Foundation**:
   - Create `server.ts` running Express + `vite.middlewares` in dev and static `dist/` in prod on port `3000`.
   - Add `/api/v1/health` endpoint with correlation `traceId` middleware and structured JSON error handler.
   - Update `package.json` scripts (`dev`, `start`, `test`) and install `zod` + `vitest` (plus `@testing-library/react` / `jsdom` if needed for UI unit tests).
2. **Modular Folder Structure**:
   - `src/client/` (components, design-system, layouts, i18n/jalali, pages)
   - `src/server/` (middleware, routes, infra)
   - `src/shared/` (types, schemas, constants)
3. **Visual Identity & Typography**:
   - Configure `html[lang="fa"][dir="rtl"]`, load `Vazirmatn` font, configure Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));` and semantic CSS tokens (Midnight Navy `#0F1E36`, Warm Brass `#B8893A`, Neutral Canvas `#F8F9FB` / `#0B111B`, Emerald/Teal positive `#0F766E`).
   - Craft original SVG primary logo + simplified emblem mark for **اتوماسیون حقوقی سینا (Sina Legal Automation)**.
4. **Core Reusable Design System Components**:
   - `Button`, `Input`, `Textarea`, `Select`, `FormField`, `Modal/Dialog`, `DataTable`, `StatusBadge`, `Toast/Notification`, `EmptyState`, `LoadingState`, `ErrorBoundary`.
   - All using logical CSS properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`), `tabular-nums`, accessible focus rings, and 40px+ touch targets.
5. **Application Shell & Navigation**:
   - Public Landing Entry (authentic product overview, sign-in/register entry points clearly marked as Phase 2 onboarding pending).
   - Responsive Workspace Shell previewing the role-sensitive navigation architecture with honest empty/roadmap states (no fabricated KPI numbers or fake cases).
   - Light / Dark theme switcher synced to `document.documentElement.classList`.
6. **Phase 1 Verification**:
   - `npm run lint` (`tsc --noEmit`), `npm run build`, Vitest unit tests (Jalali date formatter, monetary unit formatter, theme/UI tests), and live browser verification at `http://localhost:3000` (RTL, Light/Dark, Desktop 1440px & Mobile 390px, zero console errors).
