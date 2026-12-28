import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import { encodeFirestoreFields } from '../src/server/lib/firestoreRestClient.ts';
import { createWorkflowEngine } from '../src/server/lib/workflowStore.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';
import {
  buildTestDecodedToken,
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

/**
 * Stateful Firestore REST v1 simulator enforcing optimistic concurrency control
 * (`currentDocument.exists: false` on create, `currentDocument.updateTime` CAS on update,
 * atomic multi-write commit, rollback, single-doc GET, collection list, and REQUEST_TIME).
 */
function createStatefulWorkflowFirestoreFetch() {
  interface StoredDoc {
    fields: Record<string, unknown>;
    updateTime: string;
  }

  const docs = new Map<string, StoredDoc>();
  const activeTransactions = new Map<string, true>();
  let versionCounter = 1;
  let txCounter = 1;
  let unavailable = false;

  const nextUpdateTime = () => {
    const seq = String(versionCounter++).padStart(6, '0');
    return `2026-06-21T08:00:00.${seq}Z`;
  };

  const normalizeNameToPath = (docName: string): string => {
    const marker = '/documents/';
    const idx = docName.indexOf(marker);
    return decodeURIComponent(idx >= 0 ? docName.slice(idx + marker.length) : docName);
  };

  const extractPathAndQuery = (fullUrl: string): { path: string; pageSize: number } => {
    const [rawBase, rawQuery] = fullUrl.split('?');
    const path = normalizeNameToPath(rawBase ?? fullUrl);
    const params = new URLSearchParams(rawQuery ?? '');
    const pageSize = Number(params.get('pageSize') ?? '200') || 200;
    return { path, pageSize };
  };

  const seedRawDoc = (segments: readonly string[], data: Record<string, unknown>) => {
    const path = segments.join('/');
    docs.set(path, {
      fields: encodeFirestoreFields(data),
      updateTime: nextUpdateTime(),
    });
  };

  const getRawDoc = (segments: readonly string[]) => docs.get(segments.join('/'));

  const listRawCollection = (segments: readonly string[]) => {
    const prefix = `${segments.join('/')}/`;
    const depth = segments.length + 1;
    const out: Array<{ path: string; fields: Record<string, unknown>; updateTime: string }> = [];
    for (const [path, doc] of docs.entries()) {
      if (path.startsWith(prefix) && path.split('/').length === depth) {
        out.push({ path, ...doc });
      }
    }
    return out;
  };

  const applyServerTransforms = (
    target: Record<string, unknown>,
    transforms?: Array<{ fieldPath: string; setToServerValue: string }>,
  ) => {
    const nowIso = new Date().toISOString();
    for (const t of transforms ?? []) {
      if (t.setToServerValue === 'REQUEST_TIME') {
        target[t.fieldPath] = { timestampValue: nowIso };
      }
    }
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    if (unavailable) {
      return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 });
    }
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const authHeader =
      (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: { status: 'UNAUTHENTICATED' } }), {
        status: 401,
      });
    }

    if (url.endsWith(':beginTransaction') && method === 'POST') {
      const txId = `tx_${txCounter++}`;
      activeTransactions.set(txId, true);
      return new Response(JSON.stringify({ transaction: txId }), { status: 200 });
    }

    if (url.endsWith(':rollback') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { transaction?: string };
      if (body.transaction) activeTransactions.delete(body.transaction);
      return new Response('{}', { status: 200 });
    }

    if (url.endsWith(':commit') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        transaction?: string;
        writes?: Array<{
          update?: { name: string; fields: Record<string, unknown> };
          delete?: string;
          updateMask?: { fieldPaths?: string[] };
          updateTransforms?: Array<{ fieldPath: string; setToServerValue: string }>;
          currentDocument?: { exists?: boolean; updateTime?: string };
        }>;
      };
      if (body.transaction) activeTransactions.delete(body.transaction);
      const writes = body.writes ?? [];

      // Phase 1: validate ALL preconditions atomically before mutating anything
      for (const write of writes) {
        const path = write.update
          ? normalizeNameToPath(write.update.name)
          : write.delete
            ? normalizeNameToPath(write.delete)
            : '';
        if (!path) {
          return new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT' } }), {
            status: 400,
          });
        }
        const existing = docs.get(path);
        if (write.currentDocument?.exists === false && existing) {
          return new Response(JSON.stringify({ error: { status: 'ALREADY_EXISTS' } }), {
            status: 409,
          });
        }
        if (write.currentDocument?.exists === true && !existing) {
          return new Response(JSON.stringify({ error: { status: 'FAILED_PRECONDITION' } }), {
            status: 409,
          });
        }
        if (
          write.currentDocument?.updateTime &&
          (!existing || existing.updateTime !== write.currentDocument.updateTime)
        ) {
          return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), { status: 409 });
        }
      }

      // Phase 2: apply ALL writes atomically
      const writeResults: Array<{ updateTime: string }> = [];
      for (const write of writes) {
        if (write.delete) {
          docs.delete(normalizeNameToPath(write.delete));
          writeResults.push({ updateTime: nextUpdateTime() });
          continue;
        }
        if (write.update) {
          const path = normalizeNameToPath(write.update.name);
          const existing = docs.get(path);
          let nextFields: Record<string, unknown>;
          if (write.updateMask?.fieldPaths && existing) {
            nextFields = { ...existing.fields };
            for (const fp of write.updateMask.fieldPaths) {
              if (fp in (write.update.fields ?? {})) {
                nextFields[fp] = write.update.fields[fp];
              }
            }
          } else {
            nextFields = { ...(write.update.fields ?? {}) };
          }
          applyServerTransforms(nextFields, write.updateTransforms);
          const updateTime = nextUpdateTime();
          docs.set(path, { fields: nextFields, updateTime });
          writeResults.push({ updateTime });
        }
      }

      return new Response(JSON.stringify({ writeResults }), { status: 200 });
    }

    if (method === 'GET') {
      const { path, pageSize } = extractPathAndQuery(url);
      const segs = path.split('/').filter(Boolean);
      // Even number of segments => document read; odd => collection list
      if (segs.length % 2 === 1) {
        const entries = listRawCollection(segs).slice(0, pageSize);
        const documents = entries.map((e) => ({
          name: `projects/test-project/databases/(default)/documents/${e.path}`,
          fields: e.fields,
          updateTime: e.updateTime,
        }));
        return new Response(JSON.stringify({ documents }), { status: 200 });
      }
      const existing = docs.get(path);
      if (!existing) {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          name: `projects/test-project/databases/(default)/documents/${path}`,
          fields: existing.fields,
          updateTime: existing.updateTime,
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ error: { status: 'UNIMPLEMENTED' } }), { status: 501 });
  };

  return {
    fetchImpl,
    seedRawDoc,
    getRawDoc,
    listRawCollection,
    setUnavailable: (val: boolean) => {
      unavailable = val;
    },
  };
}

function createWorkflowHarness() {
  const fs = createStatefulWorkflowFirestoreFetch();

  const authStore = new InMemoryAuthorizationStore({
    users: [
      { uid: 'usr_owner', accountStatus: 'ACTIVE' },
      { uid: 'usr_lawyer', accountStatus: 'ACTIVE' },
      { uid: 'usr_secretary', accountStatus: 'ACTIVE' },
      { uid: 'usr_client', accountStatus: 'ACTIVE' },
      { uid: 'usr_client_2', accountStatus: 'ACTIVE' },
      { uid: 'usr_other_owner', accountStatus: 'ACTIVE' },
    ],
    firms: [
      { firmId: 'firm_1', ownerUid: 'usr_owner', status: 'ACTIVE', currencyUnit: 'IRT' },
      { firmId: 'firm_2', ownerUid: 'usr_other_owner', status: 'ACTIVE', currencyUnit: 'IRT' },
    ],
    memberships: [
      { uid: 'usr_owner', firmId: 'firm_1', firmOwnerUid: 'usr_owner', roles: ['FIRM_OWNER'], status: 'ACTIVE' },
      { uid: 'usr_lawyer', firmId: 'firm_1', firmOwnerUid: 'usr_owner', roles: ['LAWYER'], status: 'ACTIVE' },
      { uid: 'usr_secretary', firmId: 'firm_1', firmOwnerUid: 'usr_owner', roles: ['SECRETARY'], status: 'ACTIVE' },
      { uid: 'usr_client', firmId: 'firm_1', firmOwnerUid: 'usr_owner', roles: ['CLIENT'], status: 'ACTIVE' },
      { uid: 'usr_client_2', firmId: 'firm_1', firmOwnerUid: 'usr_owner', roles: ['CLIENT'], status: 'ACTIVE' },
      { uid: 'usr_other_owner', firmId: 'firm_2', firmOwnerUid: 'usr_other_owner', roles: ['FIRM_OWNER'], status: 'ACTIVE' },
    ],
  });

  // Mirror active memberships into simulated Firestore so notification & access list lookups match real state
  for (const m of authStore.memberships.values()) {
    fs.seedRawDoc(['firms', m.firmId, 'memberships', m.uid], {
      uid: m.uid,
      firmId: m.firmId,
      firmOwnerUid: m.firmOwnerUid,
      roles: m.roles,
      status: m.status,
      memberDisplayName: m.uid,
    });
  }

  fs.seedRawDoc(['firms', 'firm_1', 'settings', 'practice'], {
    firmId: 'firm_1',
    startHour: '08:00',
    endHour: '19:00',
    workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
    conflictMatchThreshold: 65,
  });

  const tokenMap: Record<string, DecodedIdToken> = {
    tok_owner: buildTestDecodedToken('usr_owner', { email: 'owner@firm1.ir', name: 'مالک موسسه' }),
    tok_lawyer: buildTestDecodedToken('usr_lawyer', { email: 'lawyer@firm1.ir', name: 'وکیل پرونده' }),
    tok_secretary: buildTestDecodedToken('usr_secretary', { email: 'sec@firm1.ir', name: 'دبیرخانه' }),
    tok_client: buildTestDecodedToken('usr_client', { email: 'client@firm1.ir', name: 'موکل یک' }),
    tok_client_2: buildTestDecodedToken('usr_client_2', { email: 'client2@firm1.ir', name: 'موکل دو' }),
    tok_other_owner: buildTestDecodedToken('usr_other_owner', { email: 'owner@firm2.ir', name: 'مالک موسسه دو' }),
  };

  const verifyToken: TokenVerifier = async (rawToken) => {
    const found = tokenMap[rawToken];
    if (!found) throw new Error('Invalid token');
    return found;
  };

  const workflowEngine = createWorkflowEngine({
    projectId: 'test-project',
    databaseId: '(default)',
    fetchImpl: fs.fetchImpl,
  });

  const app = createApiApp({
    verifyToken,
    revocationStore: new InMemoryPersistentSessionRevocationStore(),
    authorizationStore: authStore,
    workflowEngine,
  });

  return { app, fs, authStore };
}

describe('Block 08 — Workflow Automation API & Transaction Integrity', () => {
  it('handles inquiry intake with duplicate detection, idempotent replay, and mandatory PENDING_HUMAN_REVIEW conflict queue', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_existing'], {
      clientId: 'cli_existing',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'علی رضایی',
      nationalId: '0012345678',
      mobile: '09123456789',
      lifecycleStage: 'ACTIVE_CLIENT',
      conflictCheckStatus: 'CLEARED',
    });

    const payload = {
      firmId: 'firm_1',
      applicantName: 'علی رضائی',
      applicantMobile: '۰۹۱۲۳۴۵۶۷۸۹',
      applicantNationalId: '۰۰۱۲۳۴۵۶۷۸',
      subject: 'دعوای مطالبه خسارت قراردادی',
      summary: 'درخواست بررسی قرارداد تامین تجهیزات و طرح دعوای مطالبه خسارت.',
      autoQueueConflictCheck: true,
    };

    const first = await request(app)
      .post('/api/v1/workflows/inquiries')
      .set('Authorization', 'Bearer tok_owner')
      .set('Idempotency-Key', 'inq-key-0001')
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.duplicateCount).toBe(1);
    expect(first.body.conflictReviewStatus).toBe('PENDING_HUMAN_REVIEW');
    expect(first.body.autoDeclaredConflict).toBe(false);
    expect(first.body.conflictCheckId).toBeTruthy();

    // Idempotent replay returns 200 and does NOT create a second inquiry doc
    const replay = await request(app)
      .post('/api/v1/workflows/inquiries')
      .set('Authorization', 'Bearer tok_owner')
      .set('Idempotency-Key', 'inq-key-0001')
      .send(payload);

    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.inquiryId).toBe(first.body.inquiryId);
    expect(fs.listRawCollection(['firms', 'firm_1', 'inquiries'])).toHaveLength(1);
  });

  it('enforces human conflict review permissions, blocks silent overrides, and gates client lifecycle transitions', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_pending'], {
      clientId: 'cli_pending',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'محمد کریمی',
      lifecycleStage: 'CONSULTATION_COMPLETED',
      conflictCheckStatus: 'NOT_RUN',
    });

    // Run conflict check (secretary allowed to run? check crm.conflicts.run — test with lawyer)
    const runRes = await request(app)
      .post('/api/v1/workflows/conflicts/run')
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        subjectName: 'محمد کریمی',
        linkedClientId: 'cli_pending',
      });
    expect(runRes.status).toBe(201);
    expect(runRes.body.reviewStatus).toBe('PENDING_HUMAN_REVIEW');
    const checkId = runRes.body.checkId as string;

    // Lifecycle transition MUST fail before human clearance
    const blockedTransition = await request(app)
      .post('/api/v1/workflows/clients/cli_pending/transition')
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        nextStage: 'ENGAGEMENT_PENDING',
        conflictCheckId: checkId,
      });
    expect(blockedTransition.status).toBe(409);

    // SECRETARY and CLIENT denied on crm.conflicts.review
    const secReview = await request(app)
      .post(`/api/v1/workflows/conflicts/${checkId}/review`)
      .set('Authorization', 'Bearer tok_secretary')
      .send({ firmId: 'firm_1', decision: 'CLEARED', reviewNotes: 'بررسی غیرمجاز دبیرخانه' });
    expect(secReview.status).toBe(403);

    const cliReview = await request(app)
      .post(`/api/v1/workflows/conflicts/${checkId}/review`)
      .set('Authorization', 'Bearer tok_client')
      .send({ firmId: 'firm_1', decision: 'CLEARED', reviewNotes: 'تلاش موکل برای تایید تعارض' });
    expect(cliReview.status).toBe(403);

    // Authorized lawyer clears conflict
    const clearRes = await request(app)
      .post(`/api/v1/workflows/conflicts/${checkId}/review`)
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        decision: 'CLEARED',
        reviewNotes: 'پس از بررسی سوابق، هیچ تعارض منافعی احراز نشد.',
      });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.reviewStatus).toBe('CLEARED');

    // Silent override by lawyer rejected with 409
    const silentOverride = await request(app)
      .post(`/api/v1/workflows/conflicts/${checkId}/review`)
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        decision: 'CONFIRMED_CONFLICT',
        reviewNotes: 'تغییر بی‌اجازه تصمیم قبلی',
      });
    expect(silentOverride.status).toBe(409);

    // Explicit override by FIRM_OWNER succeeds
    const adminOverride = await request(app)
      .post(`/api/v1/workflows/conflicts/${checkId}/review`)
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        decision: 'CLEARED',
        reviewNotes: 'تایید مجدد مالک موسسه پس از تکمیل مستندات.',
        overrideExisting: true,
      });
    expect(adminOverride.status).toBe(200);

    // Now ENGAGEMENT_PENDING succeeds because actual conflictChecks doc is CLEARED
    const okTransition = await request(app)
      .post('/api/v1/workflows/clients/cli_pending/transition')
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        nextStage: 'ENGAGEMENT_PENDING',
        conflictCheckId: checkId,
      });
    expect(okTransition.status).toBe(200);
    expect(okTransition.body.toStage).toBe('ENGAGEMENT_PENDING');
  });

  it('prevents concurrent overlapping consultation bookings, handles holiday/hours, reschedule, cancel release, and conflict-gated conversion', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'holidays', 'hol_1'], {
      holidayId: 'hol_1',
      firmId: 'firm_1',
      title: 'تعطیل رسمی تست',
      jalaliDate: '1405/04/01',
      gregorianDate: '2026-06-22',
      isRecurringAnnual: false,
    });

    // Reject holiday date
    const holidayBooking = await request(app)
      .post('/api/v1/workflows/consultations')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        clientName: 'سرکار خانم احمدی',
        consultationType: 'IN_PERSON',
        consultationStage: 'INITIAL',
        scheduledAtIso: '2026-06-22T07:00:00.000Z',
        durationMinutes: 45,
        assignedLawyerUid: 'usr_lawyer',
        assignedLawyerName: 'وکیل پرونده',
        feeAmount: 2000000,
      });
    expect(holidayBooking.status).toBe(400);

    // Concurrent overlapping booking race — exactly ONE must succeed (201) and ONE fail (409)
    const [bookA, bookB] = await Promise.all([
      request(app)
        .post('/api/v1/workflows/consultations')
        .set('Authorization', 'Bearer tok_owner')
        .send({
          firmId: 'firm_1',
          clientName: 'متقاضی اول',
          consultationType: 'ONLINE',
          consultationStage: 'INITIAL',
          scheduledAtIso: '2026-06-21T07:00:00.000Z', // 10:30 Tehran
          durationMinutes: 45,
          assignedLawyerUid: 'usr_lawyer',
          assignedLawyerName: 'وکیل پرونده',
          feeAmount: 1500000,
        }),
      request(app)
        .post('/api/v1/workflows/consultations')
        .set('Authorization', 'Bearer tok_owner')
        .send({
          firmId: 'firm_1',
          clientName: 'متقاضی دوم',
          consultationType: 'TELEPHONE',
          consultationStage: 'INITIAL',
          scheduledAtIso: '2026-06-21T07:30:00.000Z', // overlaps 11:00–11:15 Tehran
          durationMinutes: 30,
          assignedLawyerUid: 'usr_lawyer',
          assignedLawyerName: 'وکیل پرونده',
          feeAmount: 1500000,
        }),
    ]);

    const statuses = [bookA.status, bookB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winningId = (bookA.status === 201 ? bookA.body.consultationId : bookB.body.consultationId) as string;

    // Reschedule releases old slots and locks new slots
    const resched = await request(app)
      .post(`/api/v1/workflows/consultations/${winningId}/reschedule`)
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        scheduledAtIso: '2026-06-21T09:00:00.000Z',
        durationMinutes: 45,
        reason: 'هماهنگی با دادگاه',
      });
    expect(resched.status).toBe(200);
    expect(resched.body.releasedSlots).toBeGreaterThan(0);

    // Cancel releases new slots so that slot can be booked again
    const cancel = await request(app)
      .post(`/api/v1/workflows/consultations/${winningId}/status`)
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', status: 'CANCELLED' });
    expect(cancel.status).toBe(200);

    const rebook = await request(app)
      .post('/api/v1/workflows/consultations')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        clientName: 'متقاضی جایگزین',
        consultationType: 'IN_PERSON',
        consultationStage: 'INITIAL',
        scheduledAtIso: '2026-06-21T09:00:00.000Z',
        durationMinutes: 45,
        assignedLawyerUid: 'usr_lawyer',
        assignedLawyerName: 'وکیل پرونده',
        feeAmount: 1500000,
      });
    expect(rebook.status).toBe(201);
    const rebookId = rebook.body.consultationId as string;

    // Conversion without cleared conflict check MUST fail (409)
    const blockedConvert = await request(app)
      .post(`/api/v1/workflows/consultations/${rebookId}/convert`)
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', action: 'CONVERTED_TO_CLIENT' });
    expect(blockedConvert.status).toBe(409);

    // Seed a CLEARED conflictCheck doc and convert cleanly
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_cleared_1'], {
      checkId: 'cnf_cleared_1',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      subjectName: 'متقاضی جایگزین',
      reviewStatus: 'CLEARED',
    });
    const okConvert = await request(app)
      .post(`/api/v1/workflows/consultations/${rebookId}/convert`)
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        action: 'CONVERTED_TO_CLIENT',
        conflictCheckId: 'cnf_cleared_1',
      });
    expect(okConvert.status).toBe(200);
    expect(okConvert.body.conflictCheckStatus).toBe('CLEARED');
    expect(okConvert.body.clientId).toBeTruthy();
  });

  it('allocates unique sequential firm-scoped matter refs under concurrency and enforces conflict gate + state transitions', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_uncleared'], {
      clientId: 'cli_uncleared',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل بررسی‌نشده',
      conflictCheckStatus: 'PENDING_HUMAN_REVIEW',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_cleared'], {
      clientId: 'cli_cleared',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل تاییدشده',
      conflictCheckStatus: 'CLEARED',
    });

    // Reject uncleared client
    const blockedMatter = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'پرونده غیرمجاز بدون تایید تعارض',
        category: 'CIVIL',
        primaryClientId: 'cli_uncleared',
        primaryClientName: 'موکل بررسی‌نشده',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(blockedMatter.status).toBe(409);

    // Concurrent creations produce unique sequential refs
    const [m1, m2] = await Promise.all([
      request(app)
        .post('/api/v1/workflows/matters')
        .set('Authorization', 'Bearer tok_owner')
        .send({
          firmId: 'firm_1',
          title: 'دعوای مطالبه وجه اول',
          category: 'COMMERCIAL',
          primaryClientId: 'cli_cleared',
          primaryClientName: 'موکل تاییدشده',
          leadLawyerUid: 'usr_lawyer',
          leadLawyerName: 'وکیل پرونده',
          clientPortalVisible: true,
          linkedClientPortalUid: 'usr_client',
        }),
      request(app)
        .post('/api/v1/workflows/matters')
        .set('Authorization', 'Bearer tok_owner')
        .send({
          firmId: 'firm_1',
          title: 'دعوای مطالبه وجه دوم',
          category: 'CIVIL',
          primaryClientId: 'cli_cleared',
          primaryClientName: 'موکل تاییدشده',
          leadLawyerUid: 'usr_lawyer',
          leadLawyerName: 'وکیل پرونده',
        }),
    ]);

    expect(m1.status).toBe(201);
    expect(m2.status).toBe(201);
    const refs = [m1.body.internalRef, m2.body.internalRef].sort();
    expect(refs[0]).not.toBe(refs[1]);
    expect(refs[0]).toMatch(/^MAT-\d{4}-0001$/);
    expect(refs[1]).toMatch(/^MAT-\d{4}-0002$/);

    // Transition matter from DRAFT -> ACTIVE (internal only)
    const transRes = await request(app)
      .post(`/api/v1/workflows/matters/${m1.body.matterId}/transition`)
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        nextStatus: 'ACTIVE',
        reason: 'تکمیل قرارداد وکالت و ابلاغ اولیه',
        clientVisible: false,
      });
    expect(transRes.status).toBe(200);
    expect(transRes.body.toStatus).toBe('ACTIVE');
    expect(transRes.body.clientVisible).toBe(false);
  });

  it('creates unverified deadlines requiring lawyer verification, handles idempotent recurring tasks & overdue escalation, and deduplicates notifications', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'matters', 'mat_dln'], {
      matterId: 'mat_dln',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      internalRef: 'MAT-1405-0010',
      title: 'پرونده تجدیدنظر',
      leadLawyerUid: 'usr_lawyer',
      leadLawyerName: 'وکیل پرونده',
      clientPortalVisible: true,
      linkedClientPortalUid: 'usr_client',
    });

    const dlnRes = await request(app)
      .post('/api/v1/workflows/deadlines')
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        matterId: 'mat_dln',
        sourceType: 'CALCULATED',
        title: 'مهلت تجدیدنظرخواهی',
        baseDateGregorian: '2026-06-21',
        statutoryDays: 20,
        ruleDescription: 'ماده ۳۳۶ قانون آیین دادرسی مدنی (محاسبه اولیه نیازمند تایید وکیل)',
        reminderDaysBefore: 3,
      });
    expect(dlnRes.status).toBe(201);
    expect(dlnRes.body.isVerified).toBe(false);
    expect(dlnRes.body.verificationStatus).toBe('CALCULATED_UNVERIFIED');
    expect(dlnRes.body.reminderTaskId).toBeTruthy();

    const deadlineId = dlnRes.body.deadlineId as string;

    // Secretary & client denied on deadlines.verify
    const secVerify = await request(app)
      .post(`/api/v1/workflows/deadlines/${deadlineId}/verify`)
      .set('Authorization', 'Bearer tok_secretary')
      .send({ firmId: 'firm_1' });
    expect(secVerify.status).toBe(403);

    const lawyerVerify = await request(app)
      .post(`/api/v1/workflows/deadlines/${deadlineId}/verify`)
      .set('Authorization', 'Bearer tok_lawyer')
      .send({ firmId: 'firm_1', verificationNote: 'تاریخ ابلاغ واقعی با ابلاغیه ثنا تطبیق داده شد.' });
    expect(lawyerVerify.status).toBe(200);
    expect(lawyerVerify.body.isVerified).toBe(true);
    expect(lawyerVerify.body.verificationStatus).toBe('HUMAN_VERIFIED');

    // Create recurring task & complete twice — only ONE next occurrence created
    const taskRes = await request(app)
      .post('/api/v1/workflows/tasks')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        matterId: 'mat_dln',
        title: 'گزارش هفتگی وضعیت پرونده',
        priority: 'HIGH',
        recurrence: 'WEEKLY',
        dueDateGregorian: '2026-06-20',
        assigneeUid: 'usr_lawyer',
        assigneeName: 'وکیل پرونده',
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.taskId as string;

    const complete1 = await request(app)
      .post(`/api/v1/workflows/tasks/${taskId}/complete`)
      .set('Authorization', 'Bearer tok_lawyer')
      .send({ firmId: 'firm_1' });
    const complete2 = await request(app)
      .post(`/api/v1/workflows/tasks/${taskId}/complete`)
      .set('Authorization', 'Bearer tok_lawyer')
      .send({ firmId: 'firm_1' });
    expect(complete1.status).toBe(200);
    expect(complete2.status).toBe(200);
    expect(complete1.body.nextRecurrenceTaskId).toMatch(/^tsk_rec_/);
    expect(complete2.body.nextRecurrenceTaskId).toBeNull();

    // Overdue escalation deduplicates notifications
    const esc1 = await request(app)
      .post(`/api/v1/workflows/tasks/${taskId}/escalate`)
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', note: 'نیازمند اقدام فوری' });
    const esc2 = await request(app)
      .post(`/api/v1/workflows/tasks/${taskId}/escalate`)
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', note: 'ارجاع مجدد' });
    expect(esc1.status).toBe(200);
    expect(esc2.status).toBe(200);
    const escalatedNotifs = fs
      .listRawCollection(['firms', 'firm_1', 'notifications'])
      .filter((d) => d.path.includes('ntf_'));
    expect(escalatedNotifs.length).toBeGreaterThanOrEqual(1);

    // Deterministic notification endpoint deduplicates and reports honest IN_APP delivery
    const n1 = await request(app)
      .post('/api/v1/workflows/notifications/emit')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        eventKey: 'evt-unique-001',
        recipientUid: 'usr_lawyer',
        category: 'SYSTEM_ALERT',
        title: 'اعلان تستی',
        body: 'متن اعلان تستی داخلی',
        targetSection: 'tasks',
      });
    const n2 = await request(app)
      .post('/api/v1/workflows/notifications/emit')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        eventKey: 'evt-unique-001',
        recipientUid: 'usr_lawyer',
        category: 'SYSTEM_ALERT',
        title: 'اعلان تستی',
        body: 'متن اعلان تستی داخلی',
        targetSection: 'tasks',
      });
    expect(n1.status).toBe(201);
    expect(n1.body.deduplicated).toBe(false);
    expect(n1.body.deliveryChannel).toBe('IN_APP');
    expect(n1.body.externalEmailSent).toBe(false);
    expect(n1.body.externalSmsSent).toBe(false);
    expect(n2.status).toBe(200);
    expect(n2.body.deduplicated).toBe(true);
    expect(n2.body.notificationId).toBe(n1.body.notificationId);

    // Non-member recipient rejected
    const badRecipient = await request(app)
      .post('/api/v1/workflows/notifications/emit')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        eventKey: 'evt-cross-firm-001',
        recipientUid: 'usr_other_owner',
        category: 'SYSTEM_ALERT',
        title: 'اعلان غیرمجاز',
        body: 'تلاش برای ارسال به موسسه دیگر',
        targetSection: 'tasks',
      });
    expect(badRecipient.status).toBe(403);
  });

  it('enforces tenant isolation, denies CLIENT on staff routes, strictly filters portal-summary, and fails closed on Firestore UNAVAILABLE', async () => {
    const { app, fs } = createWorkflowHarness();

    // Seed mixed internal & client-visible records
    fs.seedRawDoc(['firms', 'firm_1', 'matters', 'mat_shared'], {
      matterId: 'mat_shared',
      firmId: 'firm_1',
      title: 'پرونده قابل مشاهده موکل',
      internalRef: 'MAT-1405-0020',
      category: 'CIVIL',
      status: 'ACTIVE',
      priority: 'NORMAL',
      clientPortalVisible: true,
      linkedClientPortalUid: 'usr_client',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'matters', 'mat_secret'], {
      matterId: 'mat_secret',
      firmId: 'firm_1',
      title: 'پرونده محرمانه داخلی',
      internalRef: 'MAT-1405-0021',
      category: 'CIVIL',
      status: 'ACTIVE',
      priority: 'HIGH',
      clientPortalVisible: false,
      linkedClientPortalUid: 'usr_client',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'matters', 'mat_other_client'], {
      matterId: 'mat_other_client',
      firmId: 'firm_1',
      title: 'پرونده موکل دیگر',
      internalRef: 'MAT-1405-0022',
      category: 'CIVIL',
      status: 'ACTIVE',
      priority: 'NORMAL',
      clientPortalVisible: true,
      linkedClientPortalUid: 'usr_client_2',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'documents', 'doc_shared'], {
      docId: 'doc_shared',
      firmId: 'firm_1',
      matterId: 'mat_shared',
      title: 'سند عمومی پورتال',
      category: 'CONTRACT',
      status: 'FINAL',
      clientVisible: true,
      linkedClientPortalUid: 'usr_client',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'documents', 'doc_internal'], {
      docId: 'doc_internal',
      firmId: 'firm_1',
      matterId: 'mat_shared',
      title: 'یادداشت محرمانه داخلی',
      category: 'INTERNAL',
      status: 'DRAFT',
      clientVisible: false,
      linkedClientPortalUid: 'usr_client',
    });

    // Cross-firm denied
    const crossFirm = await request(app)
      .get('/api/v1/workflows/queues?firmId=firm_1')
      .set('Authorization', 'Bearer tok_other_owner');
    expect(crossFirm.status).toBe(403);

    // CLIENT denied on ALL staff workflow routes
    const [qRes, inqRes, cnfRes, matRes] = await Promise.all([
      request(app).get('/api/v1/workflows/queues?firmId=firm_1').set('Authorization', 'Bearer tok_client'),
      request(app).post('/api/v1/workflows/inquiries').set('Authorization', 'Bearer tok_client').send({
        firmId: 'firm_1',
        applicantName: 'تست',
        applicantMobile: '09120000000',
        subject: 'تست دسترسی',
        summary: 'تست عدم دسترسی موکل',
      }),
      request(app).post('/api/v1/workflows/conflicts/run').set('Authorization', 'Bearer tok_client').send({
        firmId: 'firm_1',
        subjectName: 'تست',
      }),
      request(app).post('/api/v1/workflows/matters').set('Authorization', 'Bearer tok_client').send({
        firmId: 'firm_1',
        title: 'تست پرونده',
        category: 'CIVIL',
        primaryClientName: 'تست',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل',
      }),
    ]);
    expect(qRes.status).toBe(403);
    expect(inqRes.status).toBe(403);
    expect(cnfRes.status).toBe(403);
    expect(matRes.status).toBe(403);

    // CLIENT requesting another client's portal summary denied
    const otherPortal = await request(app)
      .get('/api/v1/workflows/portal-summary?firmId=firm_1&clientUid=usr_client_2')
      .set('Authorization', 'Bearer tok_client');
    expect(otherPortal.status).toBe(403);

    // CLIENT portal summary returns ONLY strictly visible records linked to usr_client
    const ownPortal = await request(app)
      .get('/api/v1/workflows/portal-summary?firmId=firm_1')
      .set('Authorization', 'Bearer tok_client');
    expect(ownPortal.status).toBe(200);
    expect(ownPortal.body.matters.map((m: { matterId: string }) => m.matterId)).toEqual(['mat_shared']);
    expect(ownPortal.body.documents.map((d: { docId: string }) => d.docId)).toEqual(['doc_shared']);
    expect(ownPortal.body.conflictChecks).toBeUndefined();
    expect(ownPortal.body.inquiries).toBeUndefined();
    expect(ownPortal.body.auditLogs).toBeUndefined();

    // Staff work queues returns real counts
    const staffQueues = await request(app)
      .get('/api/v1/workflows/queues?firmId=firm_1')
      .set('Authorization', 'Bearer tok_owner');
    expect(staffQueues.status).toBe(200);
    expect(staffQueues.body.workQueues.unassignedMattersCount).toBe(3);

    // Firestore UNAVAILABLE fails closed with 503
    fs.setUnavailable(true);
    const unavailableRes = await request(app)
      .post('/api/v1/workflows/tasks')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'وظیفه حین قطعی دیتابیس',
        dueDateGregorian: '2026-06-25',
        assigneeUid: 'usr_lawyer',
        assigneeName: 'وکیل پرونده',
      });
    expect(unavailableRes.status).toBe(503);
    fs.setUnavailable(false);
  });
});
