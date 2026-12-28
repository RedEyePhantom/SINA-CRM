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

    // Seed a legitimately bound, complete, authorized CLEARED conflictCheck doc and convert cleanly
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_cleared_1'], {
      checkId: 'cnf_cleared_1',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedConsultationId: rebookId,
      subjectName: 'متقاضی جایگزین',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'عدم تعارض منافع توسط وکیل بررسی و تایید شد.',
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
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_cli_cleared'], {
      checkId: 'cnf_cli_cleared',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_cleared',
      subjectName: 'موکل تاییدشده',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'سوابق بررسی و عدم تعارض تایید شد.',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_cleared'], {
      clientId: 'cli_cleared',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل تاییدشده',
      conflictCheckId: 'cnf_cli_cleared',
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
        primaryClientId: 'cli_any',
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

describe('Block 08 Remediation 01 — Conflict-of-Interest Authorization Regressions', () => {
  it('A. rejects client lifecycle transitions that rely solely on client.conflictCheckStatus === CLEARED', async () => {
    const { app, fs } = createWorkflowHarness();

    // 1. Forged/stale client status CLEARED with NO conflictChecks doc
    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_forged'], {
      clientId: 'cli_forged',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل با وضعیت جعلی',
      lifecycleStage: 'CONSULTATION_COMPLETED',
      conflictCheckStatus: 'CLEARED',
    });
    for (const nextStage of ['ENGAGEMENT_PENDING', 'ACTIVE_CLIENT'] as const) {
      const res = await request(app)
        .post('/api/v1/workflows/clients/cli_forged/transition')
        .set('Authorization', 'Bearer tok_owner')
        .send({ firmId: 'firm_1', nextStage });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT_CHECK_REQUIRED');
    }

    // 2. PENDING_HUMAN_REVIEW check doc
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_pending_a'], {
      checkId: 'cnf_pending_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_forged',
      subjectName: 'موکل با وضعیت جعلی',
      reviewStatus: 'PENDING_HUMAN_REVIEW',
    });
    const pendingRes = await request(app)
      .post('/api/v1/workflows/clients/cli_forged/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_pending_a' });
    expect(pendingRes.status).toBe(409);
    expect(pendingRes.body.error.code).toBe('CONFLICT_CHECK_REQUIRED');

    // 3. CONFIRMED_CONFLICT check doc
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_confirmed_a'], {
      checkId: 'cnf_confirmed_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_forged',
      subjectName: 'موکل با وضعیت جعلی',
      reviewStatus: 'CONFIRMED_CONFLICT',
    });
    const confirmedRes = await request(app)
      .post('/api/v1/workflows/clients/cli_forged/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ACTIVE_CLIENT', conflictCheckId: 'cnf_confirmed_a' });
    expect(confirmedRes.status).toBe(409);
    expect(confirmedRes.body.error.code).toBe('CONFLICT_CONFIRMED');

    // 4. Incomplete review metadata (missing reviewNotes / reviewedAt)
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_incomplete'], {
      checkId: 'cnf_incomplete',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_forged',
      subjectName: 'موکل با وضعیت جعلی',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewNotes: 'ok',
    });
    const incompleteRes = await request(app)
      .post('/api/v1/workflows/clients/cli_forged/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_incomplete' });
    expect(incompleteRes.status).toBe(409);
    expect(incompleteRes.body.error.code).toBe('CONFLICT_CHECK_INCOMPLETE_REVIEW');

    // 5. Unauthorized reviewer (SECRETARY lacks crm.conflicts.review)
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_unauth_rev'], {
      checkId: 'cnf_unauth_rev',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_forged',
      subjectName: 'موکل با وضعیت جعلی',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_secretary',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'تایید غیرمجاز دبیرخانه',
    });
    const unauthRevRes = await request(app)
      .post('/api/v1/workflows/clients/cli_forged/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_unauth_rev' });
    expect(unauthRevRes.status).toBe(409);
    expect(unauthRevRes.body.error.code).toBe('CONFLICT_CHECK_UNAUTHORIZED_REVIEWER');
  });

  it('B. enforces strict entity binding, subject identity match, and cross-firm isolation', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_a'], {
      clientId: 'cli_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل الف',
      nationalId: '0011223344',
      lifecycleStage: 'CONSULTATION_COMPLETED',
      conflictCheckStatus: 'CLEARED',
      conflictCheckId: 'cnf_for_a',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_b'], {
      clientId: 'cli_b',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل ب',
      nationalId: '5566778899',
      lifecycleStage: 'CONSULTATION_COMPLETED',
      conflictCheckStatus: 'NOT_RUN',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_for_a'], {
      checkId: 'cnf_for_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_a',
      subjectName: 'موکل الف',
      subjectNationalId: '0011223344',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'بررسی موکل الف تکمیل و تایید شد.',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_unbound'], {
      checkId: 'cnf_unbound',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      subjectName: 'موکل ب',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'گزارش بدون لینک به موجودیت',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_wrong_identity'], {
      checkId: 'cnf_wrong_identity',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_b',
      subjectName: 'شخص کاملاً متفاوت',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'هویت نامرتبط با موکل ب',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_wrong_firm'], {
      checkId: 'cnf_wrong_firm',
      firmId: 'firm_2',
      firmOwnerUid: 'usr_other_owner',
      linkedClientId: 'cli_b',
      subjectName: 'موکل ب',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_other_owner',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'متعلق به موسسه دیگر',
    });

    // Client A's check MUST NOT authorize Client B
    const crossClient = await request(app)
      .post('/api/v1/workflows/clients/cli_b/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_for_a' });
    expect(crossClient.status).toBe(409);
    expect(crossClient.body.error.code).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

    // Unbound check MUST NOT authorize Client B
    const unbound = await request(app)
      .post('/api/v1/workflows/clients/cli_b/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_unbound' });
    expect(unbound.status).toBe(409);
    expect(unbound.body.error.code).toBe('CONFLICT_CHECK_UNBOUND');

    // Identity mismatch MUST NOT authorize Client B
    const wrongId = await request(app)
      .post('/api/v1/workflows/clients/cli_b/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_wrong_identity' });
    expect(wrongId.status).toBe(409);
    expect(wrongId.body.error.code).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');

    // Cross-firm tampered doc MUST be rejected with 403
    const wrongFirm = await request(app)
      .post('/api/v1/workflows/clients/cli_b/transition')
      .set('Authorization', 'Bearer tok_owner')
      .send({ firmId: 'firm_1', nextStage: 'ENGAGEMENT_PENDING', conflictCheckId: 'cnf_wrong_firm' });
    expect(wrongFirm.status).toBe(403);
    expect(wrongFirm.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');
  });

  it('C. closes matter creation bypasses and enforces temporary internal matter controls & audit', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_stale_flag'], {
      clientId: 'cli_stale_flag',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل بدون سند تعارض',
      conflictCheckStatus: 'CLEARED',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_other'], {
      clientId: 'cli_other',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل دیگر',
      conflictCheckStatus: 'CLEARED',
      conflictCheckId: 'cnf_other_ok',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_other_ok'], {
      checkId: 'cnf_other_ok',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_other',
      subjectName: 'موکل دیگر',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'عدم تعارض موکل دیگر تایید شد.',
    });

    // Normal matter without primaryClientId rejected (400)
    const noClient = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'پرونده بدون موکل',
        category: 'CIVIL',
        isTemporary: false,
        primaryClientName: 'نامشخص',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(noClient.status).toBe(400);

    // Client with conflictCheckStatus=CLEARED but NO check doc rejected (409)
    const noCheckDoc = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'پرونده بدون سند بررسی تعارض',
        category: 'CIVIL',
        primaryClientId: 'cli_stale_flag',
        primaryClientName: 'موکل بدون سند تعارض',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(noCheckDoc.status).toBe(409);

    // Client A's cleared check rejected for Client B matter (409)
    const wrongCheck = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'تلاش برای استفاده از گزارش موکل دیگر',
        category: 'CIVIL',
        primaryClientId: 'cli_stale_flag',
        primaryClientName: 'موکل بدون سند تعارض',
        conflictCheckId: 'cnf_other_ok',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(wrongCheck.status).toBe(409);
    expect(wrongCheck.body.error.code).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

    // isTemporary: true WITH primaryClientId still MUST pass conflict screening (409)
    const tempWithClient = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'دور زدن با پرچم موقت',
        category: 'CIVIL',
        isTemporary: true,
        primaryClientId: 'cli_stale_flag',
        primaryClientName: 'موکل بدون سند تعارض',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(tempWithClient.status).toBe(409);

    // Client-less temporary matter denied for LAWYER without matter.temporary.create (403)
    const lawyerTemp = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_lawyer')
      .send({
        firmId: 'firm_1',
        title: 'پرونده داخلی بدون مجوز',
        category: 'CIVIL',
        isTemporary: true,
        internalMatterReason: 'مطالعه داخلی پیش از تشکیل پرونده رسمی',
        primaryClientName: 'داخلی موسسه',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      });
    expect(lawyerTemp.status).toBe(403);
    expect(lawyerTemp.body.error.code).toBe('FORBIDDEN_TEMPORARY_MATTER');

    // Client-less temporary matter with clientPortalVisible=true rejected (400)
    const tempPortal = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'پرونده موقت با پورتال',
        category: 'CIVIL',
        isTemporary: true,
        internalMatterReason: 'مطالعه داخلی پیش از تشکیل پرونده رسمی',
        primaryClientName: 'داخلی موسسه',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
        clientPortalVisible: true,
      });
    expect(tempPortal.status).toBe(400);

    // Authorized FIRM_OWNER client-less temporary matter succeeds with audit log and portal hidden
    const ownerTemp = await request(app)
      .post('/api/v1/workflows/matters')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        title: 'پرونده تحقیقاتی داخلی موسسه',
        category: 'COMMERCIAL',
        isTemporary: true,
        internalMatterReason: 'تحقیقات حقوقی و ارزیابی اولیه داخلی موسسه',
        primaryClientName: 'داخلی موسسه',
        leadLawyerUid: 'usr_owner',
        leadLawyerName: 'مالک موسسه',
      });
    expect(ownerTemp.status).toBe(201);
    expect(ownerTemp.body.isTemporary).toBe(true);
    expect(ownerTemp.body.clientPortalVisible).toBe(false);

    const audits = fs.listRawCollection(['firms', 'firm_1', 'auditLogs']);
    expect(
      audits.some((a) => {
        const actionField = a.fields.action as { stringValue?: string } | undefined;
        return actionField?.stringValue === 'TEMPORARY_INTERNAL_MATTER_CREATED';
      }),
    ).toBe(true);
  });

  it('D. enforces consultation conversion binding, identity match, mismatch rejection, and duplicate/concurrent safety', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'inquiries', 'inq_conv_a'], {
      inquiryId: 'inq_conv_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      applicantName: 'سارا محمدی',
      applicantMobile: '09123334455',
      conflictCheckId: 'cnf_conv_a',
      status: 'CONSULTATION_SCHEDULED',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_conv_a'], {
      checkId: 'cnf_conv_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedInquiryId: 'inq_conv_a',
      subjectName: 'سارا محمدی',
      subjectMobile: '09123334455',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'بررسی تعارض سارا محمدی تایید شد.',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_conv_b'], {
      checkId: 'cnf_conv_b',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedInquiryId: 'inq_conv_b',
      subjectName: 'شخص دیگر',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'متعلق به تقاضای دیگر است.',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'consultations', 'con_conv_a'], {
      consultationId: 'con_conv_a',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      inquiryId: 'inq_conv_a',
      clientName: 'سارا محمدی',
      assignedLawyerUid: 'usr_lawyer',
      assignedLawyerName: 'وکیل پرونده',
      status: 'SCHEDULED',
      postConsultationAction: 'NONE',
    });

    // Supplying unrelated conflictCheckId that conflicts with linked inquiry MUST fail (409)
    const spoofed = await request(app)
      .post('/api/v1/workflows/consultations/con_conv_a/convert')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        action: 'CONVERTED_TO_CLIENT',
        conflictCheckId: 'cnf_conv_b',
      });
    expect(spoofed.status).toBe(409);
    expect(spoofed.body.error.code).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

    // Concurrent conversion race using legitimate linked inquiry check -> exactly ONE succeeds
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/workflows/consultations/con_conv_a/convert')
        .set('Authorization', 'Bearer tok_owner')
        .send({ firmId: 'firm_1', action: 'CONVERTED_TO_CLIENT' }),
      request(app)
        .post('/api/v1/workflows/consultations/con_conv_a/convert')
        .set('Authorization', 'Bearer tok_owner')
        .send({ firmId: 'firm_1', action: 'CONVERTED_TO_CLIENT' }),
    ]);
    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const winning = c1.status === 200 ? c1.body : c2.body;
    expect(winning.conflictCheckId).toBe('cnf_conv_a');
    const createdClient = fs.getRawDoc(['firms', 'firm_1', 'clients', winning.clientId]);
    expect((createdClient?.fields.conflictCheckId as { stringValue?: string })?.stringValue).toBe('cnf_conv_a');

    // Identity mismatch against consultation.clientName rejected
    fs.seedRawDoc(['firms', 'firm_1', 'consultations', 'con_mismatch_name'], {
      consultationId: 'con_mismatch_name',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      clientName: 'نام متفاوت در مشاوره',
      assignedLawyerUid: 'usr_lawyer',
      assignedLawyerName: 'وکیل پرونده',
      status: 'SCHEDULED',
      postConsultationAction: 'NONE',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_mismatch_name'], {
      checkId: 'cnf_mismatch_name',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedConsultationId: 'con_mismatch_name',
      subjectName: 'هویت قدیمی',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'عدم تطابق نام با مشاوره',
    });
    const mismatchNameRes = await request(app)
      .post('/api/v1/workflows/consultations/con_mismatch_name/convert')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        action: 'CONVERTED_TO_CLIENT',
        conflictCheckId: 'cnf_mismatch_name',
      });
    expect(mismatchNameRes.status).toBe(409);
    expect(mismatchNameRes.body.error.code).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');
  });

  it('E. audits explicit conflict override and never regresses already ACTIVE_CLIENT lifecycle stage on re-review', async () => {
    const { app, fs } = createWorkflowHarness();

    fs.seedRawDoc(['firms', 'firm_1', 'clients', 'cli_active_keep'], {
      clientId: 'cli_active_keep',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      fullName: 'موکل فعال پایدار',
      lifecycleStage: 'ACTIVE_CLIENT',
      conflictCheckStatus: 'CLEARED',
      conflictCheckId: 'cnf_active_rev',
    });
    fs.seedRawDoc(['firms', 'firm_1', 'conflictChecks', 'cnf_active_rev'], {
      checkId: 'cnf_active_rev',
      firmId: 'firm_1',
      firmOwnerUid: 'usr_owner',
      linkedClientId: 'cli_active_keep',
      subjectName: 'موکل فعال پایدار',
      reviewStatus: 'CLEARED',
      reviewedByUid: 'usr_lawyer',
      reviewedAt: '2026-06-21T08:00:00.000Z',
      reviewNotes: 'تایید اولیه بدون تعارض',
    });

    // Short reviewNotes rejected (400)
    const shortNote = await request(app)
      .post('/api/v1/workflows/conflicts/cnf_active_rev/review')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        decision: 'CONFIRMED_CONFLICT',
        reviewNotes: 'no',
        overrideExisting: true,
      });
    expect(shortNote.status).toBe(400);

    // Explicit FIRM_OWNER override emits CONFLICT_CHECK_OVERRIDDEN and preserves ACTIVE_CLIENT stage
    const overrideRes = await request(app)
      .post('/api/v1/workflows/conflicts/cnf_active_rev/review')
      .set('Authorization', 'Bearer tok_owner')
      .send({
        firmId: 'firm_1',
        decision: 'CONFIRMED_CONFLICT',
        reviewNotes: 'کشف سند مرتبط جدید نیازمند بررسی حقوقی فوری بدون تغییر مرحله فعلی موکل',
        overrideExisting: true,
      });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.overridden).toBe(true);

    const updatedClient = fs.getRawDoc(['firms', 'firm_1', 'clients', 'cli_active_keep']);
    expect((updatedClient?.fields.lifecycleStage as { stringValue?: string })?.stringValue).toBe('ACTIVE_CLIENT');
    expect((updatedClient?.fields.conflictCheckStatus as { stringValue?: string })?.stringValue).toBe('CONFIRMED_CONFLICT');
    expect((updatedClient?.fields.conflictCheckId as { stringValue?: string })?.stringValue).toBe('cnf_active_rev');

    const audits = fs.listRawCollection(['firms', 'firm_1', 'auditLogs']);
    expect(
      audits.some((a) => (a.fields.action as { stringValue?: string })?.stringValue === 'CONFLICT_CHECK_OVERRIDDEN'),
    ).toBe(true);
  });
});
