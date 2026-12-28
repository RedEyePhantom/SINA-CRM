import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { chromium, type Page } from 'playwright';
import { COMMON_EN } from '../src/shared/localization/dictionaries/common.ts';
import { SHELL_EN, SHELL_FA } from '../src/shared/localization/dictionaries/shell.ts';
import { E2E_USERS, seedAllEmulatorFixtures } from './seedEmulatorFixtures.ts';

const ARTIFACT_DIR = path.resolve(
  process.cwd(),
  process.env.E2E_ARTIFACT_DIR?.trim() || 'artifacts/e2e',
);
const CHROMIUM_EXECUTABLE = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?.trim() || undefined;
const E2E_PORT_RAW = Number(process.env.E2E_PORT ?? 3100);
if (!Number.isInteger(E2E_PORT_RAW) || E2E_PORT_RAW <= 0 || E2E_PORT_RAW > 65535) {
  throw new Error(`Invalid E2E_PORT value: ${String(process.env.E2E_PORT)}`);
}
const E2E_PORT = E2E_PORT_RAW;
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-320', width: 320, height: 700 },
] as const;

const STAFF_NAV_EN = [
  SHELL_EN['nav.overview.label'],
  SHELL_EN['nav.matters.label'],
  SHELL_EN['nav.clients.label'],
  SHELL_EN['nav.intake.label'],
  SHELL_EN['nav.calendar.label'],
  SHELL_EN['nav.tasks.label'],
  SHELL_EN['nav.documents.label'],
  SHELL_EN['nav.communication.label'],
  SHELL_EN['nav.finance.label'],
  SHELL_EN['nav.ai-assistant.label'],
  SHELL_EN['nav.reports.label'],
  SHELL_EN['nav.team.label'],
  SHELL_EN['nav.settings.label'],
  SHELL_EN['nav.profile.label'],
] as const;

const STAFF_NAV_FA_SPOT = [
  SHELL_FA['nav.overview.label'],
  SHELL_FA['nav.matters.label'],
  SHELL_FA['nav.finance.label'],
  SHELL_FA['nav.team.label'],
  SHELL_FA['nav.profile.label'],
] as const;

const PORTAL_NAV_EN = [
  SHELL_EN['nav.portal-overview.label'],
  SHELL_EN['nav.portal-matters.label'],
  SHELL_EN['nav.portal-documents.label'],
  SHELL_EN['nav.portal-appointments.label'],
  SHELL_EN['nav.portal-messages.label'],
  SHELL_EN['nav.portal-invoices.label'],
  SHELL_EN['nav.portal-profile.label'],
] as const;

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`E2E Assertion Failed: ${message}`);
  }
}

async function waitForServerReady(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/v1/health/live`);
      if (res.ok) {
        const htmlRes = await fetch(url);
        if (htmlRes.ok) {
          return;
        }
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for E2E server at ${url}`);
}

async function settleUi(page: Page, extraMs = 250): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(extraMs);
  // Wait for any visible loading placeholder to clear (up to 6s)
  await page
    .waitForFunction(
      () =>
        !document.body.innerText.includes('Loading...') &&
        !document.body.innerText.includes('در حال بارگذاری...') &&
        !document.body.innerText.includes('Preparing firm workspace') &&
        !document.body.innerText.includes('در حال آماده‌سازی'),
      undefined,
      { timeout: 10000 },
    )
    .catch(() => {
      // Some sub-views stream live listeners rapidly; do not fail if text doesn't match exact loading token
    });
}

async function getHtmlLocaleState(page: Page): Promise<{ lang: string; dir: string; lsLocale: string | null }> {
  return page.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    lsLocale: window.localStorage.getItem('sina_legal_locale'),
  }));
}

async function getNoOverflowMetrics(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

async function assertNoOverflow(page: Page, contextLabel: string): Promise<void> {
  const { scrollWidth, innerWidth } = await getNoOverflowMetrics(page);
  assert(
    scrollWidth <= innerWidth + 1,
    `Horizontal overflow in "${contextLabel}": scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
  );
}

async function assertZeroPersianInEnglishDom(page: Page, contextLabel: string): Promise<void> {
  const offenders = await page.evaluate(() => {
    const raw = document.body.innerText || '';
    const cleanedLines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      // Exclude the intentional language switcher visible/sr-only label ('فارسی', 'Switch language to Persian')
      .map((line) => line.replace(/فارسی(\s*\(RTL\))?/g, '').trim())
      .filter((line) => !/^(تغییر به فارسی|تغییر زبان|\(تغییر زبان.*\))$/.test(line))
      .filter(Boolean);
    return cleanedLines.filter((line) => /[\u0600-\u06FF]/.test(line));
  });

  assert(
    offenders.length === 0,
    `Found hardcoded/leaked Persian text in English mode at "${contextLabel}":\n${offenders.slice(0, 8).join('\n')}`,
  );
}

async function runAxeAudit(page: Page, contextLabel: string): Promise<{ passes: number; criticalOrSerious: number }> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  if (severe.length > 0) {
    const summary = severe
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes, e.g. ${v.nodes[0]?.html?.slice(0, 120) ?? ''})`,
      )
      .join('\n');
    throw new Error(`Axe WCAG AA violations in "${contextLabel}":\n${summary}`);
  }
  return {
    passes: results.passes.length,
    criticalOrSerious: severe.length,
  };
}

async function toggleLocaleViaButton(page: Page, targetLocale: 'en' | 'fa'): Promise<void> {
  const expectedName =
    targetLocale === 'en' ? /تغییر زبان به انگلیسی/i : /Switch language to Persian/i;
  const btn = page.getByRole('button', { name: expectedName }).filter({ visible: true }).first();
  if ((await btn.count()) > 0) {
    await btn.click();
  } else {
    const menuBtn = page.locator('header button[aria-expanded]').first();
    if ((await menuBtn.count()) > 0) {
      await menuBtn.click();
    }
    await page.getByRole('button', { name: expectedName }).filter({ visible: true }).first().click();
  }
  await page.waitForFunction(
    (lang) => document.documentElement.lang === lang,
    targetLocale,
    { timeout: 5000 },
  );
  await settleUi(page, 200);
}

async function signInViaAuthModal(page: Page, email: string, password: string): Promise<void> {
  const dialog = page.locator('[role="dialog"]').first();
  if ((await dialog.count()) === 0) {
    const signInBtn = page
      .locator('button:visible')
      .filter({
        hasText: /^(Sign In|Sign In to Account|ورود|ورود به حساب|ورود به حساب کاربری)$/i,
      })
      .first();
    await signInBtn.click();
  }

  await page.waitForSelector('[role="dialog"]', { timeout: 8000 });
  const emailTab = page.locator('[role="tab"]').filter({ hasText: /^(Email|ورود ایمیلی)$/ }).first();
  await emailTab.click();

  await page.locator('[role="dialog"] input[type="email"]').fill(email);
  await page.locator('[role="dialog"] input[type="password"]').fill(password);
  await page.locator('[role="dialog"] button[type="submit"]').click();

  // Wait for modal close and sidebar / portal load
  await page.waitForSelector('[role="dialog"]', { state: 'detached', timeout: 15_000 }).catch(() => {});
  await settleUi(page, 800);
}

async function signOutFromShell(page: Page): Promise<void> {
  const signOutBtn = page
    .getByRole('button', { name: /Sign out of account|خروج از حساب کاربری/i })
    .filter({ visible: true })
    .first();
  await signOutBtn.click();
  await page.waitForFunction(
    () => !document.querySelector('#firm-switcher'),
    undefined,
    { timeout: 10_000 },
  );
  await settleUi(page, 400);
}

async function openSidebarSection(page: Page, labelText: string): Promise<void> {
  const desktopNavBtn = page.locator('aside:visible nav button').filter({ hasText: labelText }).first();
  if ((await desktopNavBtn.count()) > 0) {
    await desktopNavBtn.click();
  } else {
    const openDrawer = page
      .locator('header button[aria-label="Open navigation menu"], header button[aria-label="باز کردن منوی ناوبری"]')
      .first();
    if ((await openDrawer.count()) > 0) {
      await openDrawer.click();
    }
    await page.locator('[role="dialog"] nav button').filter({ hasText: labelText }).first().click();
  }
  await settleUi(page, 350);
}

async function saveShot(page: Page, filename: string): Promise<string> {
  const fullPath = path.join(ARTIFACT_DIR, filename);
  await page.screenshot({ path: fullPath, fullPage: false });
  return fullPath;
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);

  const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
  const serverProc: ChildProcess = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(E2E_PORT),
      NODE_ENV: 'development',
      DISABLE_HMR: 'true',
      VITE_USE_FIREBASE_EMULATORS: 'true',
      FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:18080',
      FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:19099',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const serverLogs: string[] = [];
  serverProc.stdout?.on('data', (chunk) => serverLogs.push(String(chunk)));
  serverProc.stderr?.on('data', (chunk) => serverLogs.push(String(chunk)));

  let serverCleanedUp = false;
  const terminateServerProcess = async (forceImmediately = false): Promise<void> => {
    if (serverCleanedUp || !serverProc.pid) {
      return;
    }
    serverCleanedUp = true;
    try {
      process.kill(-serverProc.pid, forceImmediately ? 'SIGKILL' : 'SIGTERM');
    } catch {
      // Already exited
    }
    if (!forceImmediately) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        process.kill(-serverProc.pid, 'SIGKILL');
      } catch {
        // Already exited
      }
    }
  };

  let interrupted = false;
  const handleSignal = (signal: NodeJS.Signals): void => {
    if (interrupted) {
      return;
    }
    interrupted = true;
    serverLogs.push(`[e2e] Received ${signal}, terminating E2E server process group.`);
    void terminateServerProcess(false).finally(() => {
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  };
  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const verifiedScreenshots: string[] = [];
  const axeReports: Array<{ screen: string; passes: number; severe: number }> = [];
  const viewportChecks: Array<{ screen: string; viewport: string; scrollWidth: number; innerWidth: number }> = [];

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let failureMessage: string | null = null;

  try {
    await waitForServerReady(BASE_URL);
    await seedAllEmulatorFixtures({ reset: true });

    browser = await chromium.launch({
      ...(CHROMIUM_EXECUTABLE ? { executablePath: CHROMIUM_EXECUTABLE } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      const txt = msg.text();
      if (txt.includes('[vite]') || msg.type() === 'error' || msg.type() === 'warning') {
        serverLogs.push(`[browser:${msg.type()}] ${txt}`);
      }
      if (msg.type() === 'error') {
        if (
          !txt.includes('fonts.googleapis') &&
          !txt.includes('WebSocket') &&
          !txt.includes(':24678')
        ) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        serverLogs.push(`[browser:navigated] ${frame.url()}`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        serverLogs.push(`[browser:http_${res.status()}] ${res.request().method()} ${res.url()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    // ---------------------------------------------------------
    // 1. Public Landing (FA RTL -> EN LTR -> Reload + Design System)
    // ---------------------------------------------------------
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await settleUi(page, 400);

    const faState = await getHtmlLocaleState(page);
    assert(faState.lang === 'fa' && faState.dir === 'rtl', `Expected default FA RTL, got ${JSON.stringify(faState)}`);
    await assertNoOverflow(page, 'Public Landing FA (1440x900)');
    const pubFaAxe = await runAxeAudit(page, 'Public Landing FA (1440x900)');
    axeReports.push({ screen: 'Public Landing FA (1440)', passes: pubFaAxe.passes, severe: pubFaAxe.criticalOrSerious });
    verifiedScreenshots.push(await saveShot(page, 'e2e_public_fa_desktop.png'));

    // Toggle to English
    await toggleLocaleViaButton(page, 'en');
    const enState = await getHtmlLocaleState(page);
    assert(
      enState.lang === 'en' && enState.dir === 'ltr' && enState.lsLocale === 'en',
      `Expected EN LTR persisted in localStorage, got ${JSON.stringify(enState)}`,
    );

    // Reload and verify persistence
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settleUi(page, 400);
    const reloadedState = await getHtmlLocaleState(page);
    assert(
      reloadedState.lang === 'en' && reloadedState.dir === 'ltr' && reloadedState.lsLocale === 'en',
      `Locale did not persist after reload: ${JSON.stringify(reloadedState)}`,
    );
    await assertZeroPersianInEnglishDom(page, 'Public Landing EN (1440x900)');
    await assertNoOverflow(page, 'Public Landing EN (1440x900)');
    const pubEnAxe = await runAxeAudit(page, 'Public Landing EN (1440x900)');
    axeReports.push({ screen: 'Public Landing EN (1440)', passes: pubEnAxe.passes, severe: pubEnAxe.criticalOrSerious });
    verifiedScreenshots.push(await saveShot(page, 'e2e_public_en_desktop.png'));

    // Design System Kit
    await page.locator('header nav button').filter({ hasText: 'Design System' }).first().click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes('Active & Ready') ||
        document.body.innerText.includes('Degraded Infrastructure'),
      undefined,
      { timeout: 10_000 },
    );
    await settleUi(page, 300);
    const healthText = await page.locator('main').innerText();
    assert(
      healthText.includes('/api/v1/health') &&
        (healthText.includes('Active & Ready') || healthText.includes('Degraded Infrastructure')),
      'Design System Kit did not render live /api/v1/health panel.',
    );
    await assertZeroPersianInEnglishDom(page, 'Design System Kit EN');
    await assertNoOverflow(page, 'Design System Kit EN');
    verifiedScreenshots.push(await saveShot(page, 'e2e_design_kit_en.png'));

    // ---------------------------------------------------------
    // 2. Staff Workspace (Firm Owner) — All 14 Modules (EN + FA)
    // ---------------------------------------------------------
    await signInViaAuthModal(page, E2E_USERS.owner.email, E2E_USERS.owner.password);
    // Navigate to Overview if signIn happened on design-kit
    await openSidebarSection(page, SHELL_EN['nav.overview.label']);
    await page.waitForSelector('#firm-switcher', { timeout: 12_000 });
    const firmSwitcherText = await page.locator('#firm-switcher').innerText();
    assert(
      firmSwitcherText.includes('Sina Chambers International'),
      `Expected active firm Sina Chambers International in switcher, got: ${firmSwitcherText}`,
    );

    for (const label of STAFF_NAV_EN) {
      await openSidebarSection(page, label);
      await assertZeroPersianInEnglishDom(page, `Staff Workspace EN :: ${label}`);
      await assertNoOverflow(page, `Staff Workspace EN :: ${label}`);
      if (label === SHELL_EN['nav.overview.label']) {
        verifiedScreenshots.push(await saveShot(page, 'e2e_staff_overview_en.png'));
        const staffAxe = await runAxeAudit(page, 'Staff Overview EN (1440x900)');
        axeReports.push({ screen: 'Staff Overview EN (1440)', passes: staffAxe.passes, severe: staffAxe.criticalOrSerious });
      } else if (label === SHELL_EN['nav.finance.label']) {
        verifiedScreenshots.push(await saveShot(page, 'e2e_staff_finance_en.png'));
      } else if (label === SHELL_EN['nav.reports.label']) {
        verifiedScreenshots.push(await saveShot(page, 'e2e_staff_reports_en.png'));
      }
    }

    // Spot-check Staff Workspace in FA RTL
    await toggleLocaleViaButton(page, 'fa');
    const staffFaState = await getHtmlLocaleState(page);
    assert(staffFaState.lang === 'fa' && staffFaState.dir === 'rtl', 'Staff Workspace did not switch to FA RTL.');
    for (const faLabel of STAFF_NAV_FA_SPOT) {
      await openSidebarSection(page, faLabel);
      await assertNoOverflow(page, `Staff Workspace FA :: ${faLabel}`);
      if (faLabel === SHELL_FA['nav.overview.label']) {
        verifiedScreenshots.push(await saveShot(page, 'e2e_staff_overview_fa.png'));
      }
    }

    // ---------------------------------------------------------
    // 3. Viewports check for Public + Staff EN (all 5 viewports)
    // ---------------------------------------------------------
    await toggleLocaleViaButton(page, 'en');
    await openSidebarSection(page, SHELL_EN['nav.overview.label']);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await settleUi(page, 250);
      const metrics = await getNoOverflowMetrics(page);
      viewportChecks.push({ screen: 'Staff Overview EN', viewport: vp.name, ...metrics });
      await assertNoOverflow(page, `Staff Overview EN (${vp.name})`);
      if (vp.name === 'mobile-390') {
        const mobStaffAxe = await runAxeAudit(page, 'Staff Overview EN (390x844)');
        axeReports.push({ screen: 'Staff Overview EN (390)', passes: mobStaffAxe.passes, severe: mobStaffAxe.criticalOrSerious });
        verifiedScreenshots.push(await saveShot(page, 'e2e_staff_en_390.png'));
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleUi(page, 250);

    await signOutFromShell(page);

    // ---------------------------------------------------------
    // 4. Client Portal (client@sina-e2e.test) — 7 Views, Boundary, Checkout, Revocation
    // ---------------------------------------------------------
    await signInViaAuthModal(page, E2E_USERS.client.email, E2E_USERS.client.password);
    // Client role on /workspace sees restricted banner or Portal button -> click Go to Client Portal if shown
    const goToPortalBtn = page.locator('main button:visible').filter({ hasText: COMMON_EN['shell.goToPortal'] }).first();
    if ((await goToPortalBtn.count()) > 0) {
      await goToPortalBtn.click();
      await settleUi(page, 500);
    }

    for (const label of PORTAL_NAV_EN) {
      await openSidebarSection(page, label);
      await assertZeroPersianInEnglishDom(page, `Client Portal EN :: ${label}`);
      await assertNoOverflow(page, `Client Portal EN :: ${label}`);

      const portalBody = await page.locator('main').innerText();
      // Security Isolation: confidential documents, internal notes, and Alborz firm must never leak to Client Portal
      assert(!portalBody.includes('Alborz Legal Group'), `Cross-tenant leak in Portal (${label})`);
      assert(!portalBody.includes('Confidential Counsel Trial Strategy'), `Confidential doc leaked in Portal (${label})`);
      assert(!portalBody.includes('Arbitration Seat Negotiation Strategy'), `Internal attorney note leaked in Portal (${label})`);

      if (label === SHELL_EN['nav.portal-overview.label']) {
        verifiedScreenshots.push(await saveShot(page, 'e2e_portal_overview_en.png'));
        const portalAxe = await runAxeAudit(page, 'Client Portal Overview EN (1440x900)');
        axeReports.push({ screen: 'Client Portal Overview EN (1440)', passes: portalAxe.passes, severe: portalAxe.criticalOrSerious });
      } else if (label === SHELL_EN['nav.portal-invoices.label']) {
        // Test Sandbox Gateway Checkout flow
        const payRemainingBtn = page
          .locator('main button:visible')
          .filter({ hasText: 'Pay Balance via Sandbox' })
          .first();
        if ((await payRemainingBtn.count()) > 0) {
          await payRemainingBtn.click();
          await settleUi(page, 250);
          const confirmBtn = page
            .locator('[role="dialog"] button:visible')
            .filter({ hasText: /Confirm/i })
            .first();
          await confirmBtn.click();
          await page.waitForSelector('[role="dialog"]', { state: 'detached', timeout: 12_000 }).catch(() => {});
          await settleUi(page, 700);
        }
        verifiedScreenshots.push(await saveShot(page, 'e2e_portal_invoices_en.png'));
      }
    }

    // Viewports audit on Client Portal & Public Landing
    await openSidebarSection(page, SHELL_EN['nav.portal-overview.label']);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await settleUi(page, 250);
      const metrics = await getNoOverflowMetrics(page);
      viewportChecks.push({ screen: 'Client Portal EN', viewport: vp.name, ...metrics });
      await assertNoOverflow(page, `Client Portal EN (${vp.name})`);
      if (vp.name === 'mobile-390') {
        const mobPortalAxe = await runAxeAudit(page, 'Client Portal EN (390x844)');
        axeReports.push({ screen: 'Client Portal EN (390)', passes: mobPortalAxe.passes, severe: mobPortalAxe.criticalOrSerious });
      }
    }

    // Account Security & Session Revocation check
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSidebarSection(page, SHELL_EN['nav.portal-profile.label']);
    const revokeBtn = page.locator('main button:visible').filter({ hasText: /^Revoke$/ }).first();
    if ((await revokeBtn.count()) > 0) {
      await revokeBtn.click();
      await settleUi(page, 500);
    }
    await signOutFromShell(page);

    // Public Landing viewports audit (EN & mobile-320 screenshot)
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await settleUi(page, 400);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await settleUi(page, 250);
      const metrics = await getNoOverflowMetrics(page);
      viewportChecks.push({ screen: 'Public Landing EN', viewport: vp.name, ...metrics });
      await assertNoOverflow(page, `Public Landing EN (${vp.name})`);
      if (vp.name === 'mobile-390') {
        const mobPubAxe = await runAxeAudit(page, 'Public Landing EN (390x844)');
        axeReports.push({ screen: 'Public Landing EN (390)', passes: mobPubAxe.passes, severe: mobPubAxe.criticalOrSerious });
        verifiedScreenshots.push(await saveShot(page, 'e2e_public_en_390.png'));
      } else if (vp.name === 'mobile-320') {
        verifiedScreenshots.push(await saveShot(page, 'e2e_public_en_320.png'));
      }
    }

    assert(consoleErrors.length === 0, `Browser console.error entries detected:\n${consoleErrors.join('\n')}`);
    assert(pageErrors.length === 0, `Uncaught pageerror events detected:\n${pageErrors.join('\n')}`);

    const report = {
      ok: true,
      baseUrl: BASE_URL,
      artifactDir: ARTIFACT_DIR,
      chromiumExecutable: CHROMIUM_EXECUTABLE ?? 'playwright-managed',
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      staffModulesTestedEn: STAFF_NAV_EN.length,
      staffModulesSpotTestedFa: STAFF_NAV_FA_SPOT.length,
      portalModulesTestedEn: PORTAL_NAV_EN.length,
      axeReports,
      viewportChecks,
      screenshots: verifiedScreenshots,
    };
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'e2e_report.json'), JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify(report, null, 2));
  } catch (err) {
    failureMessage = err instanceof Error ? err.message : String(err);
    const failureReport = {
      ok: false,
      error: failureMessage,
      baseUrl: BASE_URL,
      artifactDir: ARTIFACT_DIR,
      chromiumExecutable: CHROMIUM_EXECUTABLE ?? 'playwright-managed',
      consoleErrors,
      pageErrors,
      axeReports,
      viewportChecks,
      screenshots: verifiedScreenshots,
      diagnosticLogsTail: serverLogs.slice(-50),
    };
    try {
      ensureDir(ARTIFACT_DIR);
      fs.writeFileSync(
        path.join(ARTIFACT_DIR, 'e2e_report.json'),
        JSON.stringify(failureReport, null, 2),
        'utf8',
      );
    } catch {
      // Best-effort failure artifact write
    }
    if (serverLogs.length > 0) {
      console.error('--- Diagnostic Logs ---\n' + serverLogs.slice(-50).join('\n'));
    }
    throw err;
  } finally {
    process.off('SIGINT', handleSignal);
    process.off('SIGTERM', handleSignal);
    if (browser) {
      await browser.close().catch(() => {});
    }
    await terminateServerProcess(false);
    if ((failureMessage || process.exitCode) && serverLogs.length > 0) {
      console.error('--- E2E Server Logs ---\n' + serverLogs.slice(-30).join(''));
    }
  }
}

main().catch((err) => {
  console.error('E2E RUN FAILED:', err);
  process.exit(1);
});
