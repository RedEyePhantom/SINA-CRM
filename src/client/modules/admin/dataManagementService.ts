import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import {
  BACKUP_FORMAT_VERSION,
  buildVerifiedBackupEnvelope,
  checkDeletionDependencies,
  computeSha256Hex,
  deserializeBackupValue,
  getTrashResourceLabel,
  isTestDataId,
  parseAndVerifyBackupEnvelope,
  reassembleChunks,
  serializeBackupRecord,
  splitStringIntoChunks,
  TEST_DATA_ID_PREFIX,
  TRASH_RESOURCE_LABELS_FA,
  validateFactoryResetConfirmation,
  type BackupCollectionDump,
  type DependencyContext,
  type FirmBackupBundle,
  type TrashEntryRecord,
  type TrashResourceType,
} from '../../../shared/admin/dataLifecycle.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
import { getJalaliPartsFromGregorian, addGregorianDays } from '../../../shared/schedule/deadlineCalculator.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import {
  assertFirmScopeContext,
  assertSafeCollectionSegments,
  assertValidResourceId,
  MAX_FIRM_QUERY_LIMIT,
} from '../../lib/firestoreRepository.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';

function genId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function uniqueStaffUids(
  firm: FirmDoc,
  actorUid: string,
  existing?: unknown,
  memberships?: readonly FirmMembershipDoc[],
): string[] {
  const list = Array.isArray(existing)
    ? existing.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  const memberUids = Array.isArray(memberships)
    ? memberships
        .filter((m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles))
        .map((m) => m.uid)
    : [];
  return Array.from(new Set([firm.ownerUid, actorUid, ...memberUids, ...list])).slice(0, 25);
}

function getTodayGregorianYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

async function writeFirmAuditLog(
  firm: FirmDoc,
  actorUid: string,
  action: string,
  resourceType: string,
  resourceId: string,
  summary: string,
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE' = 'SUCCESS',
): Promise<void> {
  const auditId = genId('aud');
  await setDoc(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action,
    resourceType,
    resourceId,
    outcome,
    summary: summary.slice(0, 240),
    createdAt: serverTimestamp(),
  });
}

async function commitBatchedDeletes(refs: DocumentReference[], onChunkDone?: (doneCount: number) => void): Promise<number> {
  const CHUNK_SIZE = 340;
  let totalDeleted = 0;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const slice = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const ref of slice) {
      batch.delete(ref);
    }
    await batch.commit();
    totalDeleted += slice.length;
    onChunkDone?.(totalDeleted);
  }
  return totalDeleted;
}

async function commitBatchedSets(
  items: Array<{ ref: DocumentReference; data: Record<string, unknown> }>,
  onChunkDone?: (doneCount: number) => void,
): Promise<number> {
  const CHUNK_SIZE = 320;
  let totalWritten = 0;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const slice = items.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(item.ref, item.data);
    }
    await batch.commit();
    totalWritten += slice.length;
    onChunkDone?.(totalWritten);
  }
  return totalWritten;
}

async function queryFirmCollectionDocs(
  collectionSegments: string[],
  actorUid: string,
  firmOwnerUid?: string,
): Promise<Array<{ id: string; ref: DocumentReference; data: Record<string, unknown> }>> {
  assertSafeCollectionSegments(collectionSegments);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  const colRef = collection(db, collectionSegments[0]!, ...collectionSegments.slice(1));
  const lastSeg = collectionSegments[collectionSegments.length - 1];
  const q =
    lastSeg === 'notifications'
      ? query(colRef, where('recipientUid', '==', actorUid), limit(MAX_FIRM_QUERY_LIMIT))
      : firmOwnerUid && firmOwnerUid === actorUid
        ? query(colRef, where('firmOwnerUid', '==', firmOwnerUid), limit(MAX_FIRM_QUERY_LIMIT))
        : query(colRef, where('staffAccessUids', 'array-contains', actorUid), limit(MAX_FIRM_QUERY_LIMIT));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({
    id: d.id,
    ref: d.ref,
    data: d.data() as Record<string, unknown>,
  }));
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limitCount = Math.max(1, Math.min(items.length, Math.floor(concurrency)));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(Array.from({ length: limitCount }, () => runWorker()));
  return results;
}

function hydrateTimestampForRestore(
  raw: Record<string, unknown>,
  firm: FirmDoc,
  actorUid: string,
  options: { createdAtIsServer?: boolean; updatedAtIsServer?: boolean; uploadedAtIsServer?: boolean },
): Record<string, unknown> {
  const deserialized = deserializeBackupValue(
    raw,
    (seconds, nanoseconds) => new Timestamp(seconds, nanoseconds),
  ) as Record<string, unknown>;

  if (options.createdAtIsServer) {
    deserialized.createdAt = serverTimestamp();
  }
  if (options.updatedAtIsServer) {
    deserialized.updatedAt = serverTimestamp();
  }
  if (options.uploadedAtIsServer) {
    deserialized.uploadedAt = serverTimestamp();
  }
  if ('firmOwnerUid' in deserialized) {
    deserialized.firmOwnerUid = firm.ownerUid;
  }
  if ('staffAccessUids' in deserialized) {
    deserialized.staffAccessUids = uniqueStaffUids(firm, actorUid, deserialized.staffAccessUids);
  }
  return deserialized;
}

// ---------------------------------------------------------------------------
// 1. Universal Soft Delete to Recoverable Trash + Dependency Guard + Restore
// ---------------------------------------------------------------------------

interface SerializedTrashPayload {
  primaryDoc: Record<string, unknown>;
  subDocs?: Array<{
    collectionPath: string;
    docId: string;
    data: Record<string, unknown>;
  }>;
}

export interface SoftDeleteInput {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  resourceType: TrashResourceType;
  collectionPath: string;
  docId: string;
  title: string;
  subtitle?: string;
  record: Record<string, unknown>;
  dependencyContext?: DependencyContext;
  locale?: LocaleMode;
}

export async function softDeleteRecordToTrash(input: SoftDeleteInput): Promise<{ trashId: string }> {
  const locale: LocaleMode = input.locale ?? 'fa';
  assertFirmScopeContext({
    firmId: input.firm.firmId,
    ownerUid: input.firm.ownerUid,
    actorUid: input.actorUid,
  });
  assertValidResourceId(input.docId, locale === 'en' ? 'Record ID' : 'شناسه رکورد');
  const colSegs = input.collectionPath.split('/').filter(Boolean);
  assertSafeCollectionSegments(colSegs);

  const dep = checkDeletionDependencies(
    input.resourceType,
    input.record,
    input.dependencyContext ?? {},
    locale,
  );
  if (!dep.allowed) {
    throw new Error(dep.blockingReasons.join(' '));
  }

  const subDocs: Array<{ collectionPath: string; docId: string; data: Record<string, unknown>; ref: DocumentReference }> = [];

  // Collect direct child documents that should move atomically with the parent
  if (input.resourceType === 'INVOICE') {
    const instSnap = await getDocs(
      query(
        collection(db, 'firms', input.firm.firmId, 'installments'),
        where('staffAccessUids', 'array-contains', input.actorUid),
        limit(MAX_FIRM_QUERY_LIMIT),
      ),
    );
    for (const d of instSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.invoiceId === input.docId && Number(data.paidAmount ?? 0) === 0) {
        subDocs.push({
          collectionPath: `firms/${input.firm.firmId}/installments`,
          docId: d.id,
          data: serializeBackupRecord(data),
          ref: d.ref,
        });
      }
    }
  } else if (input.resourceType === 'THREAD') {
    // Keep threads/{id}/messages subdocs intact during soft-delete so non-admin staff
    // never hit sender-only delete rules; permanentlyDeleteTrash cleans them on admin purge.
  } else if (input.resourceType === 'AI_SESSION') {
    const msgs = await queryFirmCollectionDocs(
      ['firms', input.firm.firmId, 'aiSessions', input.docId, 'messages'],
      input.actorUid,
      input.firm.ownerUid,
    );
    for (const m of msgs) {
      subDocs.push({
        collectionPath: `firms/${input.firm.firmId}/aiSessions/${input.docId}/messages`,
        docId: m.id,
        data: serializeBackupRecord(m.data),
        ref: m.ref,
      });
    }
  } else if (input.resourceType === 'KNOWLEDGE_SOURCE') {
    const chunks = await queryFirmCollectionDocs(
      ['firms', input.firm.firmId, 'knowledgeChunks'],
      input.actorUid,
      input.firm.ownerUid,
    );
    for (const c of chunks) {
      if (c.data.sourceId === input.docId) {
        subDocs.push({
          collectionPath: `firms/${input.firm.firmId}/knowledgeChunks`,
          docId: c.id,
          data: serializeBackupRecord(c.data),
          ref: c.ref,
        });
      }
    }
  } else if (input.resourceType === 'AI_DRAFT') {
    // Keep aiDrafts/{id}/versions intact during soft-delete (versions delete requires isFirmAdmin);
    // restoring parent draft immediately reconnects its version history, and permanentlyDeleteTrash purges them.
  } else if (input.resourceType === 'MATTER') {
    for (const childCol of ['proceedings', 'caseReferences', 'parties', 'notes'] as const) {
      const childDocs = await queryFirmCollectionDocs(
        ['firms', input.firm.firmId, 'matters', input.docId, childCol],
        input.actorUid,
        input.firm.ownerUid,
      );
      for (const cd of childDocs) {
        if (
          childCol === 'notes' &&
          input.firm.ownerUid !== input.actorUid &&
          cd.data.authorUid !== input.actorUid
        ) {
          continue;
        }
        subDocs.push({
          collectionPath: `firms/${input.firm.firmId}/matters/${input.docId}/${childCol}`,
          docId: cd.id,
          data: serializeBackupRecord(cd.data),
          ref: cd.ref,
        });
      }
    }
  }

  const payloadObj: SerializedTrashPayload = {
    primaryDoc: serializeBackupRecord(input.record),
    subDocs: subDocs.map((s) => ({
      collectionPath: s.collectionPath,
      docId: s.docId,
      data: s.data,
    })),
  };

  let payloadJson = JSON.stringify(payloadObj);
  if (payloadJson.length > 740_000) {
    // Strip optional heavy fields if oversized
    payloadJson = JSON.stringify({ primaryDoc: serializeBackupRecord(input.record), subDocs: [] });
  }

  const trashId = isTestDataId(input.docId) ? `${TEST_DATA_ID_PREFIX}tr_${genId('x').slice(2)}` : genId('trash');
  const trashRef = doc(db, 'firms', input.firm.firmId, 'trash', trashId);
  const pathSegments = input.collectionPath.split('/').filter(Boolean);
  const primaryRef = doc(db, pathSegments[0]!, ...pathSegments.slice(1), input.docId);

  const trashDoc: Record<string, unknown> = {
    trashId,
    firmId: input.firm.firmId,
    firmOwnerUid: input.firm.ownerUid,
    resourceType: input.resourceType,
    collectionPath: input.collectionPath,
    originalId: input.docId,
    title: input.title.slice(0, 200) || 'رکورد حذف‌شده',
    isTestData: isTestDataId(input.docId),
    payloadJson,
    deletedByUid: input.actorUid,
    deletedByName: input.actorName.slice(0, 120) || 'کاربر سامانه',
    staffAccessUids: uniqueStaffUids(input.firm, input.actorUid, input.record.staffAccessUids),
    createdByUid: input.actorUid,
    deletedAt: serverTimestamp(),
  };
  if (input.subtitle && input.subtitle.trim().length > 0) {
    trashDoc.subtitle = input.subtitle.trim().slice(0, 200);
  }

  try {
    // Write Trash entry + remove primary & small subdocs in batched steps
    const batch = writeBatch(db);
    batch.set(trashRef, trashDoc);
    if (subDocs.length <= 200) {
      for (const sd of subDocs) {
        batch.delete(sd.ref);
      }
      batch.delete(primaryRef);
      await batch.commit();
    } else {
      await batch.commit();
      await commitBatchedDeletes([...subDocs.map((s) => s.ref), primaryRef]);
    }

    await writeFirmAuditLog(
      input.firm,
      input.actorUid,
      'RECORD_MOVED_TO_TRASH',
      input.resourceType,
      input.docId,
      `انتقال ${TRASH_RESOURCE_LABELS_FA[input.resourceType]} (${input.title.slice(0, 60)}) به سطل بازیافت`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${input.collectionPath}/${input.docId}`);
  }

  return { trashId };
}

export async function restoreFromTrash(
  firm: FirmDoc,
  actorUid: string,
  entry: TrashEntryRecord,
  locale: LocaleMode = 'fa',
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(entry.originalId, locale === 'en' ? 'Original Record ID' : 'شناسه رکورد اصلی');
  assertValidResourceId(entry.trashId, locale === 'en' ? 'Recycle Bin ID' : 'شناسه سطل بازیافت');

  let parsed: SerializedTrashPayload;
  try {
    parsed = JSON.parse(entry.payloadJson) as SerializedTrashPayload;
  } catch {
    throw new Error(
      locale === 'en'
        ? 'The restore payload for this record is invalid.'
        : 'داده بازیابی این رکورد معتبر نیست.',
    );
  }

  const colSegs = entry.collectionPath.split('/').filter(Boolean);
  assertSafeCollectionSegments(colSegs);
  const primaryRef = doc(db, colSegs[0]!, ...colSegs.slice(1), entry.originalId);
  const hasUpdatedAt = 'updatedAt' in parsed.primaryDoc;
  const hasCreatedAt = 'createdAt' in parsed.primaryDoc;
  const restoredPrimary = hydrateTimestampForRestore(parsed.primaryDoc, firm, actorUid, {
    createdAtIsServer: hasCreatedAt,
    updatedAtIsServer: hasUpdatedAt,
  });

  if (entry.resourceType === 'INVITATION') {
    restoredPrimary.status = 'PENDING';
    restoredPrimary.invitedByUid = actorUid;
    delete restoredPrimary.acceptedByUid;
  }

  const sets: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [
    { ref: primaryRef, data: restoredPrimary },
  ];

  for (const sub of parsed.subDocs ?? []) {
    const segs = sub.collectionPath.split('/').filter(Boolean);
    const ref = doc(db, segs[0]!, ...segs.slice(1), sub.docId);
    sets.push({
      ref,
      data: hydrateTimestampForRestore(sub.data, firm, actorUid, {
        createdAtIsServer: 'createdAt' in sub.data,
        updatedAtIsServer: 'updatedAt' in sub.data,
        uploadedAtIsServer: 'uploadedAt' in sub.data,
      }),
    });
  }

  try {
    await commitBatchedSets(sets);
    await deleteDoc(doc(db, 'firms', firm.firmId, 'trash', entry.trashId));
    await writeFirmAuditLog(
      firm,
      actorUid,
      'RECORD_RESTORED_FROM_TRASH',
      entry.resourceType,
      entry.originalId,
      `بازیابی ${TRASH_RESOURCE_LABELS_FA[entry.resourceType]} (${entry.title.slice(0, 60)}) از سطل بازیافت`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${entry.collectionPath}/${entry.originalId}`);
  }
}

export async function permanentlyDeleteTrash(
  firm: FirmDoc,
  actorUid: string,
  entry: TrashEntryRecord,
  locale: LocaleMode = 'fa',
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(entry.originalId, locale === 'en' ? 'Original Record ID' : 'شناسه رکورد اصلی');
  assertValidResourceId(entry.trashId, locale === 'en' ? 'Recycle Bin ID' : 'شناسه سطل بازیافت');

  try {
    // If deleting a DOCUMENT permanently, clean up its remaining versions/chunks/ocrRecords too
    if (entry.resourceType === 'DOCUMENT') {
      const toDelete: DocumentReference[] = [];
      const versions = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'documents', entry.originalId, 'versions'],
        actorUid,
        firm.ownerUid,
      );
      for (const v of versions) {
        const chunks = await queryFirmCollectionDocs(
          ['firms', firm.firmId, 'documents', entry.originalId, 'versions', v.id, 'chunks'],
          actorUid,
          firm.ownerUid,
        );
        for (const c of chunks) {
          toDelete.push(c.ref);
        }
        toDelete.push(v.ref);
      }
      const ocrRecs = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'documents', entry.originalId, 'ocrRecords'],
        actorUid,
        firm.ownerUid,
      );
      for (const o of ocrRecs) {
        toDelete.push(o.ref);
      }
      if (toDelete.length > 0) {
        await commitBatchedDeletes(toDelete);
      }
    } else if (entry.resourceType === 'THREAD') {
      const msgs = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'threads', entry.originalId, 'messages'],
        actorUid,
        firm.ownerUid,
      );
      if (msgs.length > 0) {
        await commitBatchedDeletes(msgs.map((m) => m.ref));
      }
    } else if (entry.resourceType === 'AI_DRAFT') {
      const vers = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'aiDrafts', entry.originalId, 'versions'],
        actorUid,
        firm.ownerUid,
      );
      if (vers.length > 0) {
        await commitBatchedDeletes(vers.map((v) => v.ref));
      }
    } else if (entry.resourceType === 'MATTER') {
      const toDelete: DocumentReference[] = [];
      for (const sub of ['events', 'notes'] as const) {
        const items = await queryFirmCollectionDocs(
          ['firms', firm.firmId, 'matters', entry.originalId, sub],
          actorUid,
          firm.ownerUid,
        );
        toDelete.push(...items.map((x) => x.ref));
      }
      if (toDelete.length > 0) {
        await commitBatchedDeletes(toDelete);
      }
    }

    await deleteDoc(doc(db, 'firms', firm.firmId, 'trash', entry.trashId));
    await writeFirmAuditLog(
      firm,
      actorUid,
      'TRASH_RECORD_PURGED',
      entry.resourceType,
      entry.originalId,
      `حذف قطعی ${TRASH_RESOURCE_LABELS_FA[entry.resourceType]} از سطل بازیافت`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `firms/${firm.firmId}/trash/${entry.trashId}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Full Firm Backup & Safe Restore (Cloud Vault + User File Destination)
// ---------------------------------------------------------------------------

export interface BackupCollectionQueryDeps {
  queryCollectionDocs?: (
    collectionSegments: string[],
    actorUid: string,
    firmOwnerUid?: string,
  ) => Promise<Array<{ id: string; ref: DocumentReference; data: Record<string, unknown> }>>;
  readSingletonDoc?: (
    segments: string[],
  ) => Promise<Record<string, unknown> | null>;
  queryInvitations?: (
    firmId: string,
    firmOwnerUid: string,
  ) => Promise<Array<{ id: string; data: Record<string, unknown> }>>;
}

export async function collectAllFirmDataForBackup(
  firm: FirmDoc,
  actorUid: string,
  includeTestData: boolean,
  onProgress?: (pct: number, label: string) => void,
  deps?: BackupCollectionQueryDeps,
  locale: LocaleMode = 'fa',
): Promise<{ collections: BackupCollectionDump[]; totalRecords: number }> {
  const isEn = locale === 'en';
  const collections: BackupCollectionDump[] = [];
  let totalRecords = 0;
  const queryDocs = deps?.queryCollectionDocs ?? queryFirmCollectionDocs;
  const readSingleton =
    deps?.readSingletonDoc ??
    (async (segments: string[]) => {
      const snap = await getDoc(doc(db, segments[0]!, ...segments.slice(1)));
      return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    });
  const queryInvites =
    deps?.queryInvitations ??
    (async (firmId: string, ownerUid: string) => {
      const invSnap = await getDocs(
        query(
          collection(db, 'invitations'),
          where('firmOwnerUid', '==', ownerUid),
          limit(MAX_FIRM_QUERY_LIMIT),
        ),
      );
      return invSnap.docs
        .filter((d) => (d.data() as Record<string, unknown>).firmId === firmId)
        .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    });

  const filterDoc = (id: string) => includeTestData || !isTestDataId(id);

  onProgress?.(
    8,
    isEn ? 'Reading firm baseline settings and AI policies...' : 'خواندن تنظیمات پایه و سیاست‌های هوشمند...',
  );
  const [practiceData, aiPolicyData] = await Promise.all([
    readSingleton(['firms', firm.firmId, 'settings', 'practice']),
    readSingleton(['firms', firm.firmId, 'aiPolicies', 'default']),
  ]);
  if (practiceData) {
    collections.push({
      path: `firms/${firm.firmId}/settings`,
      documents: [{ id: 'practice', data: serializeBackupRecord(practiceData) }],
    });
    totalRecords += 1;
  }
  if (aiPolicyData) {
    collections.push({
      path: `firms/${firm.firmId}/aiPolicies`,
      documents: [{ id: 'default', data: serializeBackupRecord(aiPolicyData) }],
    });
    totalRecords += 1;
  }

  const topCollections = [
    'departments',
    'holidays',
    'clients',
    'inquiries',
    'opposingParties',
    'conflictChecks',
    'consultations',
    'matters',
    'tasks',
    'deadlines',
    'calendarEvents',
    'documents',
    'threads',
    'notifications',
    'invoices',
    'installments',
    'payments',
    'expenses',
    'ledger',
    'knowledgeSources',
    'knowledgeChunks',
    'aiSessions',
    'aiUsageLogs',
    'aiDrafts',
  ] as const;

  const collectedByName: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
  let completedTop = 0;

  await mapWithConcurrency(topCollections, 5, async (colName) => {
    const docs = await queryDocs(['firms', firm.firmId, colName], actorUid, firm.ownerUid);
    const filtered = docs.filter((d) => filterDoc(d.id));
    const serialized = filtered.map((d) => ({
      id: d.id,
      data: serializeBackupRecord(d.data),
    }));
    collectedByName[colName] = serialized;
    if (filtered.length > 0) {
      collections.push({
        path: `firms/${firm.firmId}/${colName}`,
        documents: serialized,
      });
      totalRecords += filtered.length;
    }
    completedTop += 1;
    const pct = 10 + Math.round((completedTop / topCollections.length) * 45);
    onProgress?.(pct, isEn ? `Collecting ${colName}...` : `جمع‌آوری مجموعه ${colName}...`);
  });

  // Subcollections under matters (bounded concurrency 5)
  onProgress?.(58, isEn ? 'Extracting matter subcollections...' : 'استخراج زیرمجموعه‌های پرونده‌ها...');
  const matterSubcols = ['proceedings', 'caseReferences', 'parties', 'events', 'notes'] as const;
  const matterTasks: Array<{ matterId: string; subCol: (typeof matterSubcols)[number] }> = [];
  for (const matter of collectedByName.matters ?? []) {
    for (const subCol of matterSubcols) {
      matterTasks.push({ matterId: matter.id, subCol });
    }
  }
  await mapWithConcurrency(matterTasks, 5, async ({ matterId, subCol }) => {
    const subDocs = await queryDocs(
      ['firms', firm.firmId, 'matters', matterId, subCol],
      actorUid,
      firm.ownerUid,
    );
    const filtered = subDocs.filter((d) => filterDoc(d.id));
    if (filtered.length > 0) {
      collections.push({
        path: `firms/${firm.firmId}/matters/${matterId}/${subCol}`,
        documents: filtered.map((d) => ({ id: d.id, data: serializeBackupRecord(d.data) })),
      });
      totalRecords += filtered.length;
    }
  });

  // Subcollections under documents (versions + file chunks + ocrRecords)
  onProgress?.(
    66,
    isEn ? 'Extracting document files, versions, and OCR records...' : 'استخراج فایل‌ها، نسخه‌ها و داده‌های OCR...',
  );
  const docVersionTasks: Array<{ docId: string; versionId: string }> = [];
  const docTasks = (collectedByName.documents ?? []).flatMap((docItem) => [
    { kind: 'versions' as const, docId: docItem.id },
    { kind: 'ocrRecords' as const, docId: docItem.id },
  ]);
  await mapWithConcurrency(docTasks, 5, async (task) => {
    if (task.kind === 'versions') {
      const versions = await queryDocs(
        ['firms', firm.firmId, 'documents', task.docId, 'versions'],
        actorUid,
        firm.ownerUid,
      );
      if (versions.length > 0) {
        collections.push({
          path: `firms/${firm.firmId}/documents/${task.docId}/versions`,
          documents: versions.map((v) => ({ id: v.id, data: serializeBackupRecord(v.data) })),
        });
        totalRecords += versions.length;
        for (const ver of versions) {
          docVersionTasks.push({ docId: task.docId, versionId: ver.id });
        }
      }
    } else {
      const ocrRecs = await queryDocs(
        ['firms', firm.firmId, 'documents', task.docId, 'ocrRecords'],
        actorUid,
        firm.ownerUid,
      );
      if (ocrRecs.length > 0) {
        collections.push({
          path: `firms/${firm.firmId}/documents/${task.docId}/ocrRecords`,
          documents: ocrRecs.map((o) => ({ id: o.id, data: serializeBackupRecord(o.data) })),
        });
        totalRecords += ocrRecs.length;
      }
    }
  });
  await mapWithConcurrency(docVersionTasks, 5, async ({ docId, versionId }) => {
    const chunks = await queryDocs(
      ['firms', firm.firmId, 'documents', docId, 'versions', versionId, 'chunks'],
      actorUid,
      firm.ownerUid,
    );
    if (chunks.length > 0) {
      collections.push({
        path: `firms/${firm.firmId}/documents/${docId}/versions/${versionId}/chunks`,
        documents: chunks.map((c) => ({ id: c.id, data: serializeBackupRecord(c.data) })),
      });
      totalRecords += chunks.length;
    }
  });

  // Subcollections under threads, aiSessions, aiDrafts (bounded concurrency 5)
  onProgress?.(
    74,
    isEn ? 'Extracting messages and AI draft versions...' : 'استخراج پیام‌ها و پیش‌نویس‌های هوشمند...',
  );
  const nestedCommTasks = [
    ...(collectedByName.threads ?? []).map((thr) => ({
      parentCol: 'threads' as const,
      parentId: thr.id,
      subCol: 'messages' as const,
    })),
    ...(collectedByName.aiSessions ?? []).map((sess) => ({
      parentCol: 'aiSessions' as const,
      parentId: sess.id,
      subCol: 'messages' as const,
    })),
    ...(collectedByName.aiDrafts ?? []).map((draft) => ({
      parentCol: 'aiDrafts' as const,
      parentId: draft.id,
      subCol: 'versions' as const,
    })),
  ];
  await mapWithConcurrency(nestedCommTasks, 5, async (task) => {
    const subDocs = await queryDocs(
      ['firms', firm.firmId, task.parentCol, task.parentId, task.subCol],
      actorUid,
      firm.ownerUid,
    );
    if (subDocs.length > 0) {
      collections.push({
        path: `firms/${firm.firmId}/${task.parentCol}/${task.parentId}/${task.subCol}`,
        documents: subDocs.map((item) => ({ id: item.id, data: serializeBackupRecord(item.data) })),
      });
      totalRecords += subDocs.length;
    }
  });

  // Firm invitations
  const rawInvites = await queryInvites(firm.firmId, firm.ownerUid);
  const firmInvs = rawInvites
    .filter((d) => filterDoc(d.id))
    .map((d) => ({ id: d.id, data: serializeBackupRecord(d.data) }));
  if (firmInvs.length > 0) {
    collections.push({ path: 'invitations', documents: firmInvs });
    totalRecords += firmInvs.length;
  }

  return { collections, totalRecords };
}

export type BackupSaveDestination = 'LOCAL_AND_CLOUD' | 'CLOUD_VAULT' | 'LOCAL_FILE_ONLY';

export interface SaveBackupToFileResult {
  savedViaPicker: boolean;
  cancelledByUser: boolean;
  fileName: string;
}

export async function saveBackupTextToUserDestination(
  fileName: string,
  jsonText: string,
): Promise<SaveBackupToFileResult> {
  const pickerWindow = window as Window & {
    showSaveFilePicker?: (opts: {
      suggestedName: string;
      types: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<{
      createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
    }>;
  };

  if (typeof pickerWindow.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerWindow.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: 'Sina Legal Full Backup (JSON)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      return { savedViaPicker: true, cancelledByUser: false, fileName };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { savedViaPicker: false, cancelledByUser: true, fileName };
      }
      // Fallback to standard download inside sandboxed iframe if showSaveFilePicker is blocked
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return { savedViaPicker: false, cancelledByUser: false, fileName };
}

export async function createFullFirmBackup(input: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  label: string;
  backupKind: 'MANUAL' | 'PRE_RESET' | 'PRE_RESTORE' | 'EXPORT_ONLY';
  destination: BackupSaveDestination;
  includeTestData: boolean;
  locale?: LocaleMode;
  onProgress?: (pct: number, statusText: string) => void;
}): Promise<{
  backupId: string;
  checksumSha256: string;
  totalRecords: number;
  totalBytes: number;
  fileResult?: SaveBackupToFileResult;
}> {
  const locale: LocaleMode = input.locale ?? 'fa';
  const isEn = locale === 'en';
  input.onProgress?.(3, isEn ? 'Initializing full firm backup...' : 'شروع آماده‌سازی نسخه پشتیبان کامل...');
  const { collections, totalRecords } = await collectAllFirmDataForBackup(
    input.firm,
    input.actorUid,
    input.includeTestData,
    input.onProgress,
    undefined,
    locale,
  );

  input.onProgress?.(80, isEn ? 'Computing SHA-256 integrity checksum...' : 'محاسبه امضای یکپارچگی SHA-256...');
  const now = new Date();
  const jalali = getJalaliPartsFromGregorian(now.toISOString().slice(0, 10)).jalaliYmd;
  const backupId = genId('bkp');

  const { jsonText, checksumSha256 } = await buildVerifiedBackupEnvelope({
    formatVersion: BACKUP_FORMAT_VERSION,
    backupId,
    firmId: input.firm.firmId,
    firmName: input.firm.name,
    firmOwnerUid: input.firm.ownerUid,
    currencyUnit: input.firm.currencyUnit,
    label: input.label.trim().slice(0, 180) || (isEn ? `Backup ${jalali}` : `نسخه پشتیبان ${jalali}`),
    createdAtIso: now.toISOString(),
    createdAtJalali: jalali,
    includeTestData: input.includeTestData,
    totalRecords,
    collections,
  });

  const chunks = splitStringIntoChunks(jsonText);
  const totalBytes = new TextEncoder().encode(jsonText).byteLength;

  if (input.destination === 'CLOUD_VAULT' || input.destination === 'LOCAL_AND_CLOUD') {
    input.onProgress?.(86, isEn ? 'Saving encrypted archive in cloud vault...' : 'ذخیره امن در خزانه پشتیبان پایگاه داده...');
    const collectionCounts: Record<string, number> = {};
    for (const c of collections) {
      const shortName = c.path.split('/').pop() ?? c.path;
      collectionCounts[shortName] = (collectionCounts[shortName] ?? 0) + c.documents.length;
    }

    const staffUids = uniqueStaffUids(input.firm, input.actorUid);
    const metaRef = doc(db, 'firms', input.firm.firmId, 'backups', backupId);
    await setDoc(metaRef, {
      backupId,
      firmId: input.firm.firmId,
      firmOwnerUid: input.firm.ownerUid,
      label: input.label.trim().slice(0, 180) || (isEn ? `Backup ${jalali}` : `نسخه پشتیبان ${jalali}`),
      backupKind: input.backupKind,
      storageTarget: input.destination === 'LOCAL_AND_CLOUD' ? 'LOCAL_AND_CLOUD' : 'CLOUD_VAULT',
      includeTestData: input.includeTestData,
      totalRecords,
      totalChunks: chunks.length,
      totalBytes,
      checksumSha256,
      collectionCountsJson: JSON.stringify(collectionCounts),
      createdAtJalali: jalali,
      createdByUid: input.actorUid,
      createdByName: input.actorName.slice(0, 120) || (isEn ? 'System Admin' : 'مدیر سامانه'),
      staffAccessUids: staffUids,
      createdAt: serverTimestamp(),
    });

    const chunkItems = chunks.map((part, idx) => {
      const chunkId = `chk_${String(idx).padStart(4, '0')}`;
      return {
        ref: doc(db, 'firms', input.firm.firmId, 'backups', backupId, 'chunks', chunkId),
        data: {
          chunkId,
          backupId,
          firmId: input.firm.firmId,
          firmOwnerUid: input.firm.ownerUid,
          chunkIndex: idx,
          totalChunks: chunks.length,
          payloadPart: part,
          staffAccessUids: staffUids,
          createdByUid: input.actorUid,
          createdAt: serverTimestamp(),
        },
      };
    });
    await commitBatchedSets(chunkItems);
  }

  let fileResult: SaveBackupToFileResult | undefined;
  if (input.destination === 'LOCAL_AND_CLOUD' || input.destination === 'LOCAL_FILE_ONLY') {
    input.onProgress?.(94, isEn ? 'Saving backup file to local disk...' : 'ذخیره فایل پشتیبان در مسیر انتخابی...');
    const safeSlug = input.firm.slug.replace(/[^a-z0-9_-]/gi, '');
    const fileName = `sina_${safeSlug}_backup_${jalali.replace(/\//g, '-')}_${backupId.slice(-6)}.json`;
    fileResult = await saveBackupTextToUserDestination(fileName, jsonText);
  }

  await writeFirmAuditLog(
    input.firm,
    input.actorUid,
    'FULL_BACKUP_CREATED',
    'FIRM_BACKUP',
    backupId,
    `تهیه نسخه پشتیبان کامل (${totalRecords} رکورد، ${chunks.length} بخش)`,
  );

  input.onProgress?.(100, isEn ? 'Full firm backup completed successfully.' : 'نسخه پشتیبان کامل با موفقیت تهیه شد.');
  return {
    backupId,
    checksumSha256,
    totalRecords,
    totalBytes,
    fileResult,
  };
}

export async function loadBackupJsonFromVault(
  firm: FirmDoc,
  actorUid: string,
  backupId: string,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const isEn = locale === 'en';
  const metaSnap = await getDoc(doc(db, 'firms', firm.firmId, 'backups', backupId));
  if (!metaSnap.exists()) {
    throw new Error(
      isEn ? 'Backup metadata not found in vault.' : 'اطلاعات فهرست نسخه پشتیبان در خزانه یافت نشد.',
    );
  }
  const metaData = metaSnap.data() as { totalChunks?: number };

  const chunksSnap = await getDocs(
    query(
      collection(db, 'firms', firm.firmId, 'backups', backupId, 'chunks'),
      where('staffAccessUids', 'array-contains', actorUid),
      limit(MAX_FIRM_QUERY_LIMIT),
    ),
  );
  const chunks = chunksSnap.docs.map((d) => {
    const data = d.data() as { chunkIndex: number; payloadPart: string };
    return { chunkIndex: data.chunkIndex, payloadPart: data.payloadPart };
  });
  if (chunks.length === 0) {
    throw new Error(
      isEn ? 'Backup payload chunks were not found in vault.' : 'قطعات فایل پشتیبان در خزانه یافت نشد.',
    );
  }
  if (typeof metaData.totalChunks === 'number' && chunks.length !== metaData.totalChunks) {
    throw new Error(
      isEn
        ? `Incomplete backup archive: received ${chunks.length} of ${metaData.totalChunks} chunks.`
        : `نسخه پشتیبان ناقص است: ${chunks.length} از ${metaData.totalChunks} قطعه دریافت شد.`,
    );
  }
  return reassembleChunks(chunks);
}

export async function deleteFirmBackup(
  firm: FirmDoc,
  actorUid: string,
  backupId: string,
  label: string,
  locale: LocaleMode = 'fa',
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(backupId, locale === 'en' ? 'Backup ID' : 'شناسه نسخه پشتیبان');
  try {
    const chunksSnap = await getDocs(
      query(
        collection(db, 'firms', firm.firmId, 'backups', backupId, 'chunks'),
        where('staffAccessUids', 'array-contains', actorUid),
        limit(MAX_FIRM_QUERY_LIMIT),
      ),
    );
    await commitBatchedDeletes([
      ...chunksSnap.docs.map((d) => d.ref),
      doc(db, 'firms', firm.firmId, 'backups', backupId),
    ]);
    await writeFirmAuditLog(
      firm,
      actorUid,
      'BACKUP_DELETED',
      'FIRM_BACKUP',
      backupId,
      `حذف نسخه پشتیبان (${label.slice(0, 60)}) از خزانه`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `firms/${firm.firmId}/backups/${backupId}`);
  }
}

async function purgeFirmOperationalCollections(
  firm: FirmDoc,
  actorUid: string,
  opts: { onlyTestData: boolean; includeTrash: boolean },
  onProgress?: (pct: number, label: string) => void,
  locale: LocaleMode = 'fa',
): Promise<number> {
  const isEn = locale === 'en';
  const refsToDelete: DocumentReference[] = [];
  const shouldInclude = (id: string) => (!opts.onlyTestData ? true : isTestDataId(id));

  onProgress?.(
    25,
    isEn ? 'Scanning matter, document, and session subcollections...' : 'بررسی زیرمجموعه‌های پرونده‌ها، اسناد و نشست‌ها...',
  );
  const [matters, docs, threads, aiSessions, aiDrafts] = await Promise.all([
    queryFirmCollectionDocs(['firms', firm.firmId, 'matters'], actorUid, firm.ownerUid),
    queryFirmCollectionDocs(['firms', firm.firmId, 'documents'], actorUid, firm.ownerUid),
    queryFirmCollectionDocs(['firms', firm.firmId, 'threads'], actorUid, firm.ownerUid),
    queryFirmCollectionDocs(['firms', firm.firmId, 'aiSessions'], actorUid, firm.ownerUid),
    queryFirmCollectionDocs(['firms', firm.firmId, 'aiDrafts'], actorUid, firm.ownerUid),
  ]);

  const matterPurgeTasks: Array<{ matterId: string; sub: 'proceedings' | 'caseReferences' | 'parties' | 'events' | 'notes' }> = [];
  for (const m of matters) {
    for (const sub of ['proceedings', 'caseReferences', 'parties', 'events', 'notes'] as const) {
      matterPurgeTasks.push({ matterId: m.id, sub });
    }
  }
  await mapWithConcurrency(matterPurgeTasks, 5, async ({ matterId, sub }) => {
    const subDocs = await queryFirmCollectionDocs(
      ['firms', firm.firmId, 'matters', matterId, sub],
      actorUid,
      firm.ownerUid,
    );
    for (const sd of subDocs) {
      if (shouldInclude(sd.id) || !opts.onlyTestData) {
        refsToDelete.push(sd.ref);
      }
    }
  });

  const versionChunkTasks: Array<{ docId: string; versionId: string }> = [];
  const docSubTasks = docs.flatMap((d) => [
    { kind: 'versions' as const, docId: d.id },
    { kind: 'ocrRecords' as const, docId: d.id },
  ]);
  await mapWithConcurrency(docSubTasks, 5, async (task) => {
    if (task.kind === 'versions') {
      const versions = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'documents', task.docId, 'versions'],
        actorUid,
        firm.ownerUid,
      );
      for (const v of versions) {
        versionChunkTasks.push({ docId: task.docId, versionId: v.id });
        if (shouldInclude(task.docId) || shouldInclude(v.id)) refsToDelete.push(v.ref);
      }
    } else {
      const ocrs = await queryFirmCollectionDocs(
        ['firms', firm.firmId, 'documents', task.docId, 'ocrRecords'],
        actorUid,
        firm.ownerUid,
      );
      for (const o of ocrs) {
        if (shouldInclude(task.docId) || shouldInclude(o.id)) refsToDelete.push(o.ref);
      }
    }
  });
  await mapWithConcurrency(versionChunkTasks, 5, async ({ docId, versionId }) => {
    const chunks = await queryFirmCollectionDocs(
      ['firms', firm.firmId, 'documents', docId, 'versions', versionId, 'chunks'],
      actorUid,
      firm.ownerUid,
    );
    for (const c of chunks) {
      if (shouldInclude(docId) || shouldInclude(c.id)) refsToDelete.push(c.ref);
    }
  });

  const nestedPurgeTasks = [
    ...threads.map((t) => ({ parentCol: 'threads' as const, parentId: t.id, subCol: 'messages' as const })),
    ...aiSessions.map((s) => ({ parentCol: 'aiSessions' as const, parentId: s.id, subCol: 'messages' as const })),
    ...aiDrafts.map((dr) => ({ parentCol: 'aiDrafts' as const, parentId: dr.id, subCol: 'versions' as const })),
  ];
  await mapWithConcurrency(nestedPurgeTasks, 5, async (task) => {
    const subDocs = await queryFirmCollectionDocs(
      ['firms', firm.firmId, task.parentCol, task.parentId, task.subCol],
      actorUid,
      firm.ownerUid,
    );
    for (const item of subDocs) {
      if (shouldInclude(task.parentId) || shouldInclude(item.id)) {
        refsToDelete.push(item.ref);
      }
    }
  });

  // First delete child subcollection docs cleanly
  if (refsToDelete.length > 0) {
    onProgress?.(45, isEn ? 'Clearing dependent subcollections...' : 'پاک‌سازی زیرمجموعه‌های وابسته...');
    await commitBatchedDeletes(refsToDelete);
  }

  const topRefs: DocumentReference[] = [];
  const topNames = [
    'departments',
    'holidays',
    'clients',
    'inquiries',
    'opposingParties',
    'conflictChecks',
    'consultations',
    'matters',
    'tasks',
    'deadlines',
    'calendarEvents',
    'documents',
    'threads',
    'notifications',
    'invoices',
    'installments',
    'payments',
    'expenses',
    'ledger',
    'knowledgeSources',
    'knowledgeChunks',
    'aiSessions',
    'aiUsageLogs',
    'aiDrafts',
    ...(opts.includeTrash ? ['trash'] : []),
  ];

  let doneCols = 0;
  await mapWithConcurrency(topNames, 5, async (col) => {
    const found = await queryFirmCollectionDocs(['firms', firm.firmId, col], actorUid, firm.ownerUid);
    for (const item of found) {
      if (shouldInclude(item.id)) {
        topRefs.push(item.ref);
      }
    }
    doneCols += 1;
    onProgress?.(
      50 + Math.round((doneCols / topNames.length) * 30),
      isEn ? `Clearing ${col}...` : `پاک‌سازی بخش ${col}...`,
    );
  });

  // Invitations for this firm
  const invSnap = await getDocs(
    query(
      collection(db, 'invitations'),
      where('firmOwnerUid', '==', firm.ownerUid),
      limit(MAX_FIRM_QUERY_LIMIT),
    ),
  );
  for (const d of invSnap.docs) {
    if ((d.data() as Record<string, unknown>).firmId === firm.firmId && shouldInclude(d.id)) {
      topRefs.push(d.ref);
    }
  }

  await commitBatchedDeletes(topRefs);
  return refsToDelete.length + topRefs.length;
}

export async function restoreFirmBackup(input: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  rawJson: string;
  createPreRestoreBackup: boolean;
  locale?: LocaleMode;
  onProgress?: (pct: number, statusText: string) => void;
}): Promise<{ restoredCount: number; bundle: FirmBackupBundle }> {
  const locale: LocaleMode = input.locale ?? 'fa';
  const isEn = locale === 'en';
  input.onProgress?.(
    5,
    isEn ? 'Validating backup structure and SHA-256 checksum...' : 'بررسی ساختار و اعتبارسنجی SHA-256 نسخه پشتیبان...',
  );
  const verified = await parseAndVerifyBackupEnvelope(input.rawJson, locale);
  if (!verified.valid) {
    throw new Error(verified.error);
  }
  const bundle = verified.bundle;

  if (bundle.firmId !== input.firm.firmId) {
    throw new Error(
      isEn
        ? `This archive belongs to firm "${bundle.firmName}" and can only be restored into that same firm.`
        : `این نسخه پشتیبان متعلق به موسسه «${bundle.firmName}» است و به دلیل حفظ تفکیک داده‌ها فقط روی همان موسسه قابل بازیابی است.`,
    );
  }

  if (input.createPreRestoreBackup) {
    input.onProgress?.(
      12,
      isEn ? 'Creating pre-restore automatic safety backup...' : 'تهیه نسخه پشتیبان خودکار پیش از بازیابی...',
    );
    await createFullFirmBackup({
      firm: input.firm,
      actorUid: input.actorUid,
      actorName: input.actorName,
      label: isEn
        ? `Pre-restore safety backup (${bundle.label.slice(0, 40)})`
        : `پشتیبان خودکار پیش از بازیابی (${bundle.label.slice(0, 40)})`,
      backupKind: 'PRE_RESTORE',
      destination: 'CLOUD_VAULT',
      includeTestData: true,
      locale,
    });
  }

  input.onProgress?.(
    25,
    isEn ? 'Clearing current operational state to prevent conflicts...' : 'پاک‌سازی وضعیت فعلی برای جلوگیری از تعارض داده‌ها...',
  );
  await purgeFirmOperationalCollections(
    input.firm,
    input.actorUid,
    { onlyTestData: false, includeTrash: false },
    (pct, label) => input.onProgress?.(25 + Math.round(pct * 0.3), label),
    locale,
  );

  // Restore in topological order: parents first (shorter path depth before deeper subcollections)
  const sortedCollections = [...bundle.collections].sort((a, b) => {
    const depthA = a.path.split('/').length;
    const depthB = b.path.split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    return a.path.localeCompare(b.path);
  });

  // Group into depth buckets so parent documents exist in Firestore before child subcollections run rules
  const byDepth = new Map<number, BackupCollectionDump[]>();
  for (const col of sortedCollections) {
    const d = col.path.split('/').length;
    const list = byDepth.get(d) ?? [];
    list.push(col);
    byDepth.set(d, list);
  }

  let restoredCount = 0;
  const depths = Array.from(byDepth.keys()).sort((a, b) => a - b);

  for (let dIdx = 0; dIdx < depths.length; dIdx += 1) {
    const depthCols = byDepth.get(depths[dIdx]!) ?? [];
    const batchItems: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [];

    for (const col of depthCols) {
      const pathSegs = col.path.split('/').filter(Boolean);
      const isVersionSubcol = col.path.endsWith('/versions') && col.path.includes('/documents/');
      const isAiPolicyCol = col.path.endsWith('/aiPolicies');
      const isInvitationsCol = col.path === 'invitations';
      for (const docItem of col.documents) {
        const ref = doc(db, pathSegs[0]!, ...pathSegs.slice(1), docItem.id);
        const restoredData = hydrateTimestampForRestore(docItem.data, input.firm, input.actorUid, {
          createdAtIsServer: 'createdAt' in docItem.data,
          updatedAtIsServer: 'updatedAt' in docItem.data,
          uploadedAtIsServer: isVersionSubcol || 'uploadedAt' in docItem.data,
        });
        if (isAiPolicyCol) {
          restoredData.updatedByUid = input.actorUid;
        }
        if (isInvitationsCol) {
          if (restoredData.status !== 'PENDING') {
            continue;
          }
          restoredData.invitedByUid = input.actorUid;
          delete restoredData.acceptedByUid;
        }
        batchItems.push({ ref, data: restoredData });
      }
    }

    const pct = 60 + Math.round(((dIdx + 1) / Math.max(depths.length, 1)) * 35);
    input.onProgress?.(
      pct,
      isEn
        ? `Restoring hierarchy layer ${dIdx + 1} (${batchItems.length} documents)...`
        : `بازنویسی داده‌های لایه ${dIdx + 1} (${batchItems.length} سند)...`,
    );
    restoredCount += await commitBatchedSets(batchItems);
  }

  await writeFirmAuditLog(
    input.firm,
    input.actorUid,
    'BACKUP_RESTORED',
    'FIRM_BACKUP',
    bundle.backupId,
    `بازیابی کامل نرم‌افزار از نسخه پشتیبان (${restoredCount} سند بازیابی شد)`,
  );

  input.onProgress?.(
    100,
    isEn ? 'Backup restoration completed successfully.' : 'بازیابی کامل اطلاعات با موفقیت انجام شد.',
  );
  return { restoredCount, bundle };
}

// ---------------------------------------------------------------------------
// 3. Full Factory Reset (Requires 'RESET', preserves Auth/Firm/Memberships/Backups/Audit)
// ---------------------------------------------------------------------------

export async function executeFactoryReset(input: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  confirmationText: string;
  createPreResetBackup: boolean;
  locale?: LocaleMode;
  onProgress?: (pct: number, statusText: string) => void;
}): Promise<{ deletedCount: number; backupId?: string }> {
  const locale: LocaleMode = input.locale ?? 'fa';
  const isEn = locale === 'en';
  if (!validateFactoryResetConfirmation(input.confirmationText)) {
    throw new Error(
      isEn ? 'Confirmation keyword RESET was not entered accurately.' : 'عبارت تأیید RESET به درستی وارد نشده است.',
    );
  }

  let backupId: string | undefined;
  if (input.createPreResetBackup) {
    input.onProgress?.(
      10,
      isEn ? 'Creating pre-reset safety backup...' : 'تهیه نسخه پشتیبان امنیتی پیش از بازنشانی...',
    );
    const res = await createFullFirmBackup({
      firm: input.firm,
      actorUid: input.actorUid,
      actorName: input.actorName,
      label: isEn
        ? `Automatic pre-reset backup (${getJalaliPartsFromGregorian(getTodayGregorianYmd()).jalaliYmd})`
        : `نسخه پشتیبان خودکار پیش از بازنشانی کامل (${getJalaliPartsFromGregorian(getTodayGregorianYmd()).jalaliYmd})`,
      backupKind: 'PRE_RESET',
      destination: 'CLOUD_VAULT',
      includeTestData: false,
      locale,
    });
    backupId = res.backupId;
  }

  input.onProgress?.(
    22,
    isEn ? 'Clearing operational workspace records...' : 'شروع پاک‌سازی اطلاعات عملیاتی نرم‌افزار...',
  );
  const deletedCount = await purgeFirmOperationalCollections(
    input.firm,
    input.actorUid,
    { onlyTestData: false, includeTrash: true },
    (pct, label) => input.onProgress?.(22 + Math.round(pct * 0.65), label),
    locale,
  );

  input.onProgress?.(
    90,
    isEn ? 'Restoring baseline practice and AI defaults...' : 'بازگردانی تنظیمات اولیه دفتر و هوش مصنوعی...',
  );
  const staffUids = uniqueStaffUids(input.firm, input.actorUid);

  await setDoc(doc(db, 'firms', input.firm.firmId, 'settings', 'practice'), {
    firmId: input.firm.firmId,
    firmOwnerUid: input.firm.ownerUid,
    specialties: ['حقوقی', 'تجاری', 'خانواده', 'ملکی'],
    startHour: '08:30',
    endHour: '17:00',
    workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED'],
    defaultConsultationFee: input.firm.currencyUnit === 'IRR' ? 15_000_000 : 1_500_000,
    conflictMatchThreshold: 75,
    onboardingCompleted: true,
    staffAccessUids: staffUids,
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'firms', input.firm.firmId, 'aiPolicies', 'default'), {
    policyId: 'default',
    firmId: input.firm.firmId,
    firmOwnerUid: input.firm.ownerUid,
    aiEnabled: true,
    requireMatterConsent: true,
    requireLawyerApproval: true,
    allowPrivateFirmContext: true,
    allowOfficialLegalSources: true,
    allowInternetSources: false,
    retentionPolicy: 'FIRM_AUDIT_ONLY',
    consentNoticeFa:
      'تمامی خروجی‌های هوش مصنوعی صرفاً جنبه کمکی داشته و پیش از هرگونه استفاده حقوقی نیازمند بررسی و تأیید نهایی وکیل مسئول است.',
    updatedByUid: input.actorUid,
    staffAccessUids: staffUids,
    updatedAt: serverTimestamp(),
  });

  await writeFirmAuditLog(
    input.firm,
    input.actorUid,
    'FACTORY_RESET_EXECUTED',
    'FIRM_SYSTEM',
    input.firm.firmId,
    `بازنشانی کامل نرم‌افزار به تنظیمات اولیه (${deletedCount} سند عملیاتی پاک‌سازی شد)`,
  );

  input.onProgress?.(
    100,
    isEn ? 'Factory reset completed successfully.' : 'بازنشانی کامل با موفقیت انجام شد.',
  );
  return { deletedCount, backupId };
}

// ---------------------------------------------------------------------------
// 4. Isolated Test Data Seeding & Independent Purge (Strict td_ Prefix)
// ---------------------------------------------------------------------------

export interface TestDataSummary {
  totalTestRecords: number;
  byModule: Record<string, number>;
}

export async function getTestDataSummary(
  firm: FirmDoc,
  actorUid: string,
  locale: LocaleMode = 'fa',
): Promise<TestDataSummary> {
  const isEn = locale === 'en';
  const modules: Array<{ key: string; label: string }> = [
    { key: 'departments', label: isEn ? 'Departments' : 'دپارتمان‌ها' },
    { key: 'holidays', label: isEn ? 'Holidays' : 'تعطیلات' },
    { key: 'clients', label: isEn ? 'Clients' : 'موکلین' },
    { key: 'inquiries', label: isEn ? 'Inquiries' : 'استعلام‌ها' },
    { key: 'opposingParties', label: isEn ? 'Opposing Parties' : 'اشخاص مقابل' },
    { key: 'conflictChecks', label: isEn ? 'Conflict Checks' : 'تعارض منافع' },
    { key: 'consultations', label: isEn ? 'Consultations' : 'مشاوره‌ها' },
    { key: 'matters', label: isEn ? 'Matters' : 'پرونده‌ها' },
    { key: 'tasks', label: isEn ? 'Tasks' : 'وظایف' },
    { key: 'deadlines', label: isEn ? 'Statutory Deadlines' : 'مواعد قانونی' },
    { key: 'calendarEvents', label: isEn ? 'Calendar Events' : 'رویدادهای تقویم' },
    { key: 'documents', label: isEn ? 'Vault Documents' : 'اسناد خزانه' },
    { key: 'threads', label: isEn ? 'Message Threads' : 'پیام‌ها' },
    { key: 'notifications', label: isEn ? 'Notifications' : 'اعلان‌ها' },
    { key: 'invoices', label: isEn ? 'Invoices' : 'صورت‌حساب‌ها' },
    { key: 'installments', label: isEn ? 'Installments' : 'اقساط' },
    { key: 'payments', label: isEn ? 'Payments' : 'پرداخت‌ها' },
    { key: 'expenses', label: isEn ? 'Expenses' : 'هزینه‌ها' },
    { key: 'knowledgeSources', label: isEn ? 'Knowledge Base' : 'پایگاه دانش' },
    { key: 'aiSessions', label: isEn ? 'AI Sessions' : 'نشست‌های AI' },
    { key: 'aiDrafts', label: isEn ? 'AI Drafts' : 'پیش‌نویس‌های AI' },
    { key: 'trash', label: isEn ? 'Recycle Bin' : 'سطل بازیافت' },
  ];

  const byModule: Record<string, number> = {};
  let totalTestRecords = 0;

  await mapWithConcurrency(modules, 5, async (m) => {
    const docs = await queryFirmCollectionDocs(['firms', firm.firmId, m.key], actorUid, firm.ownerUid);
    const count = docs.filter((d) => isTestDataId(d.id)).length;
    byModule[m.label] = count;
    totalTestRecords += count;
  });

  return { totalTestRecords, byModule };
}

export async function purgeAllTestData(
  firm: FirmDoc,
  actorUid: string,
  onProgress?: (pct: number, statusText: string) => void,
  locale: LocaleMode = 'fa',
): Promise<{ deletedCount: number }> {
  const isEn = locale === 'en';
  onProgress?.(
    10,
    isEn ? 'Identifying isolated test records (td_ prefix)...' : 'شناسایی رکوردهای آزمایشی (شناسه td_)...',
  );
  const deletedCount = await purgeFirmOperationalCollections(
    firm,
    actorUid,
    { onlyTestData: true, includeTrash: true },
    onProgress,
    locale,
  );
  await writeFirmAuditLog(
    firm,
    actorUid,
    'TEST_DATA_PURGED',
    'TEST_DATASET',
    firm.firmId,
    `پاک‌سازی مستقل ${deletedCount} رکورد آزمایشی بدون آسیب به داده‌های واقعی`,
  );
  onProgress?.(
    100,
    isEn ? 'All test records purged cleanly.' : 'تمام داده‌های آزمایشی با موفقیت پاک‌سازی شدند.',
  );
  return { deletedCount };
}

export async function seedIsolatedTestData(input: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  memberships?: readonly FirmMembershipDoc[];
  locale?: LocaleMode;
  onProgress?: (pct: number, statusText: string) => void;
}): Promise<{ createdCount: number }> {
  const isEn = (input.locale ?? 'fa') === 'en';
  const { firm, actorUid, actorName, memberships } = input;
  const staffUids = uniqueStaffUids(firm, actorUid, undefined, memberships);
  const safeName =
    actorName.trim().length >= 2 ? actorName.trim().slice(0, 120) : isEn ? 'Lead Counsel' : 'وکیل مسئول سامانه';
  const mult = firm.currencyUnit === 'IRR' ? 10 : 1;

  const todayG = getTodayGregorianYmd();
  const plus3G = addGregorianDays(todayG, 3);
  const plus10G = addGregorianDays(todayG, 10);
  const plus15G = addGregorianDays(todayG, 15);
  const plus20G = addGregorianDays(todayG, 20);
  const minus5G = addGregorianDays(todayG, -5);

  const todayJ = getJalaliPartsFromGregorian(todayG).jalaliYmd;
  const plus3J = getJalaliPartsFromGregorian(plus3G).jalaliYmd;
  const plus10J = getJalaliPartsFromGregorian(plus10G).jalaliYmd;
  const plus15J = getJalaliPartsFromGregorian(plus15G).jalaliYmd;
  const plus20J = getJalaliPartsFromGregorian(plus20G).jalaliYmd;
  const minus5J = getJalaliPartsFromGregorian(minus5G).jalaliYmd;

  input.onProgress?.(
    10,
    isEn ? 'Creating sample practice structure and clients...' : 'ساخت داده‌های آزمایشی ساختار دفتر و موکلین...',
  );

  const sampleDocText =
    'قرارداد آزمایشی ارائه خدمات حقوقی و داوری بازرگانی - طرف اول: شرکت بازرگانی سپهر آریا (آزمایشی) - تاریخ تنظیم: ' +
    todayJ;
  const sampleBase64 = btoa(unescape(encodeURIComponent(sampleDocText)));
  const sampleSha256 = await computeSha256Hex(sampleDocText);

  const parentItems: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [
    // Departments
    {
      ref: doc(db, 'firms', firm.firmId, 'departments', 'td_dept_civil'),
      data: {
        departmentId: 'td_dept_civil',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        name: 'دپارتمان دعاوی حقوقی و قراردادها (آزمایشی)',
        code: 'TD_CIVIL',
        status: 'ACTIVE',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'departments', 'td_dept_comm'),
      data: {
        departmentId: 'td_dept_comm',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        name: 'دپارتمان حقوق شرکت‌ها و داوری (آزمایشی)',
        code: 'TD_COMM',
        status: 'ACTIVE',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Holidays
    {
      ref: doc(db, 'firms', firm.firmId, 'holidays', 'td_hol_1'),
      data: {
        holidayId: 'td_hol_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'تعطیل رسمی آزمایشی دفتر (مجمع سالانه)',
        jalaliDate: plus15J,
        gregorianDate: plus15G,
        isRecurringAnnual: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    // Clients
    {
      ref: doc(db, 'firms', firm.firmId, 'clients', 'td_cli_1'),
      data: {
        clientId: 'td_cli_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'سارا محمدی‌پور (آزمایشی)',
        clientType: 'NATURAL_PERSON',
        nationalId: '0012345678',
        mobile: '09121112233',
        email: 'sara.test@example.ir',
        address: 'تهران، خیابان ولیعصر، پلاک ۱۲۴',
        category: 'دعاوی ملکی و قرارداد',
        lifecycleStage: 'ACTIVE_CLIENT',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        internalNotes: 'موکل آزمایشی جهت بررسی کامل چرخه پرونده، فاکتور و تقویم.',
        followUpDateJalali: plus3J,
        conflictCheckStatus: 'CLEARED',
        onboardingIdentityVerified: true,
        onboardingConflictCleared: true,
        onboardingContactConfirmed: true,
        onboardingEngagementSigned: true,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'clients', 'td_cli_2'),
      data: {
        clientId: 'td_cli_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'شرکت بازرگانی سپهر آریا (آزمایشی)',
        clientType: 'LEGAL_ENTITY',
        nationalId: '14001234567',
        mobile: '09124445566',
        email: 'legal@sepehr-aria.ir',
        organizationName: 'شرکت بازرگانی سپهر آریا (سهامی خاص)',
        address: 'تهران، بلوار میرداماد، برج آریا، طبقه ۶',
        category: 'حقوق تجارت و شرکت‌ها',
        lifecycleStage: 'ENGAGEMENT_PENDING',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        internalNotes: 'قرارداد داوری تجاری آماده امضای نهایی مدیرعامل است.',
        followUpDateJalali: todayJ,
        conflictCheckStatus: 'CLEARED',
        onboardingIdentityVerified: true,
        onboardingConflictCleared: true,
        onboardingContactConfirmed: true,
        onboardingEngagementSigned: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'clients', 'td_cli_3'),
      data: {
        clientId: 'td_cli_3',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'دکتر بهرام شریعتی (آزمایشی)',
        clientType: 'NATURAL_PERSON',
        nationalId: '0079421792',
        mobile: '09123334455',
        email: 'shariati.test@example.ir',
        address: 'اصفهان، خیابان چهارباغ بالا، مجتمع پارسیان',
        category: 'دعاوی پزشکی و مسئولیت مدنی',
        lifecycleStage: 'CONSULTATION_PENDING',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        internalNotes: 'نوبت مشاوره تخصصی برای بررسی پرونده هیئت نظام پزشکی تنظیم شده است.',
        followUpDateJalali: plus3J,
        conflictCheckStatus: 'CLEARED',
        onboardingIdentityVerified: true,
        onboardingConflictCleared: true,
        onboardingContactConfirmed: true,
        onboardingEngagementSigned: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'clients', 'td_cli_4'),
      data: {
        clientId: 'td_cli_4',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'گروه صنعتی پارس‌تک (آزمایشی)',
        clientType: 'LEGAL_ENTITY',
        nationalId: '14007654321',
        mobile: '09128889900',
        organizationName: 'گروه صنعتی پارس‌تک (سهامی خاص)',
        category: 'قراردادهای فناوری و مالکیت فکری',
        lifecycleStage: 'LEAD',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        internalNotes: 'سرنخ ورودی جهت تدوین قرارداد لایسنس نرم‌افزار و محرمانگی.',
        followUpDateJalali: plus10J,
        conflictCheckStatus: 'NOT_RUN',
        onboardingIdentityVerified: false,
        onboardingConflictCleared: false,
        onboardingContactConfirmed: true,
        onboardingEngagementSigned: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Inquiries
    {
      ref: doc(db, 'firms', firm.firmId, 'inquiries', 'td_inq_1'),
      data: {
        inquiryId: 'td_inq_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        applicantName: 'مهدی کریمی (آزمایشی)',
        applicantMobile: '09127778899',
        opposingPartyName: 'شرکت سازه گستران البرز (آزمایشی)',
        subject: 'مطالبه خسارت تأخیر تادیه قرارداد پیمانکاری',
        summary: 'درخواست مشاوره و طرح دعوای مطالبه وجه چک و خسارت تأخیر اجرای تعهدات قراردادی.',
        status: 'NEW',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Opposing Party
    {
      ref: doc(db, 'firms', firm.firmId, 'opposingParties', 'td_opp_1'),
      data: {
        partyId: 'td_opp_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'شرکت سازه گستران البرز (آزمایشی)',
        partyRole: 'OPPOSING_PARTY',
        relatedCaseTitle: 'دعوای مطالبه وجه پیمانکاری سپهر آریا',
        notes: 'طرف مقابل آزمایشی جهت آزمون الگوریتم بررسی تعارض منافع.',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    // Conflict Check
    {
      ref: doc(db, 'firms', firm.firmId, 'conflictChecks', 'td_chk_1'),
      data: {
        checkId: 'td_chk_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        subjectName: 'سارا محمدی‌پور (آزمایشی)',
        opposingPartyName: 'بهرام نادری (آزمایشی)',
        linkedClientId: 'td_cli_1',
        thresholdPercent: 75,
        highestScore: 15,
        matches: [],
        reviewStatus: 'CLEARED',
        reviewNotes: 'بررسی آزمایشی بدون تعارض منافع.',
        reviewedByUid: actorUid,
        reviewedByName: safeName,
        reviewedAt: serverTimestamp(),
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Consultation
    {
      ref: doc(db, 'firms', firm.firmId, 'consultations', 'td_cns_1'),
      data: {
        consultationId: 'td_cns_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        clientId: 'td_cli_1',
        clientName: 'سارا محمدی‌پور (آزمایشی)',
        consultationType: 'IN_PERSON',
        consultationStage: 'INITIAL',
        scheduledAtIso: `${plus3G}T10:30:00`,
        durationMinutes: 45,
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        status: 'SCHEDULED',
        feeAmount: 2_500_000 * mult,
        currencyUnit: firm.currencyUnit,
        paymentStatus: 'UNPAID',
        notes: 'جلسه بررسی مدارک قرارداد پیش‌فروش و ارسال اظهارنامه.',
        postConsultationAction: 'NONE',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Matters
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1'),
      data: {
        matterId: 'td_mat_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        internalRef: 'TD-MAT-1405-01',
        isTemporary: false,
        title: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        category: 'PROPERTY',
        status: 'ACTIVE',
        priority: 'HIGH',
        jurisdiction: 'مجتمع قضایی شهید بهشتی تهران',
        departmentName: 'دپارتمان دعاوی حقوقی و قراردادها (آزمایشی)',
        description: 'پرونده آزمایشی کامل شامل مرحله رسیدگی، دادنامه، موعد قانونی، وظایف، سند و صورت‌حساب.',
        primaryClientId: 'td_cli_1',
        primaryClientName: 'سارا محمدی‌پور (آزمایشی)',
        leadLawyerUid: actorUid,
        leadLawyerName: safeName,
        assignedLawyerUids: [actorUid],
        assignedLawyerNames: [safeName],
        clientPortalVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_2'),
      data: {
        matterId: 'td_mat_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        internalRef: 'TD-MAT-1405-02',
        isTemporary: true,
        title: 'داوری اختلافات قرارداد توزیع سپهر آریا (آزمایشی)',
        category: 'COMMERCIAL',
        status: 'UNDER_REVIEW',
        priority: 'NORMAL',
        jurisdiction: 'مرکز داوری اتاق بازرگانی ایران',
        departmentName: 'دپارتمان حقوق شرکت‌ها و داوری (آزمایشی)',
        primaryClientId: 'td_cli_2',
        primaryClientName: 'شرکت بازرگانی سپهر آریا (آزمایشی)',
        leadLawyerUid: actorUid,
        leadLawyerName: safeName,
        assignedLawyerUids: [actorUid],
        assignedLawyerNames: [safeName],
        clientPortalVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Tasks
    {
      ref: doc(db, 'firms', firm.firmId, 'tasks', 'td_tsk_1'),
      data: {
        taskId: 'td_tsk_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        title: 'تنظیم و ثبت لایحه دفاعیه مرحله بدوی (آزمایشی)',
        description: 'پیوست تصویر مصدق مبایعه‌نامه و گواهی عدم حضور در دفترخانه.',
        priority: 'URGENT',
        status: 'IN_PROGRESS',
        recurrence: 'NONE',
        dueDateGregorian: plus3G,
        dueDateJalali: plus3J,
        dueTime: '14:00',
        assigneeUid: actorUid,
        assigneeName: safeName,
        overdueEscalated: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'tasks', 'td_tsk_2'),
      data: {
        taskId: 'td_tsk_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_2',
        matterInternalRef: 'TD-MAT-1405-02',
        matterTitle: 'داوری اختلافات قرارداد توزیع سپهر آریا (آزمایشی)',
        title: 'اخذ استعلام ثبتی و سوابق قرارداد شرکت (آزمایشی)',
        priority: 'NORMAL',
        status: 'TODO',
        recurrence: 'WEEKLY',
        dueDateGregorian: plus10G,
        dueDateJalali: plus10J,
        assigneeUid: actorUid,
        assigneeName: safeName,
        overdueEscalated: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'tasks', 'td_tsk_3'),
      data: {
        taskId: 'td_tsk_3',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        title: 'پیگیری فوری تکمیل وکالت‌نامه و کارشناسی (آزمایشی)',
        priority: 'HIGH',
        status: 'TODO',
        recurrence: 'NONE',
        dueDateGregorian: minus5G,
        dueDateJalali: minus5J,
        assigneeUid: actorUid,
        assigneeName: safeName,
        overdueEscalated: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Deadlines
    {
      ref: doc(db, 'firms', firm.firmId, 'deadlines', 'td_ddl_1'),
      data: {
        deadlineId: 'td_ddl_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        sourceType: 'CALCULATED',
        title: 'مهلت قانونی تجدیدنظرخواهی ۲۰ روزه (آزمایشی)',
        notes: 'محاسبه خودکار بر اساس ماده ۳۳۶ آیین دادرسی مدنی؛ نیازمند تأیید وکیل.',
        baseDateGregorian: todayG,
        baseDateJalali: todayJ,
        statutoryDays: 20,
        ruleDescription: 'ماده ۳۳۶ قانون آیین دادرسی مدنی (۲۰ روز)',
        holidayAdjusted: true,
        dueDateGregorian: plus20G,
        dueDateJalali: plus20J,
        isVerified: false,
        status: 'OPEN',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Calendar Events
    {
      ref: doc(db, 'firms', firm.firmId, 'calendarEvents', 'td_cal_1'),
      data: {
        eventId: 'td_cal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        eventKind: 'COURT_HEARING',
        title: 'جلسه رسیدگی شعبه ۱۲ حقوقی (آزمایشی)',
        location: 'مجتمع قضایی شهید بهشتی - طبقه ۳ - شعبه ۱۲',
        dateGregorian: plus10G,
        dateJalali: plus10J,
        startTime: '09:30',
        endTime: '11:00',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        status: 'SCHEDULED',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'calendarEvents', 'td_cal_2'),
      data: {
        eventId: 'td_cal_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_2',
        matterInternalRef: 'TD-MAT-1405-02',
        matterTitle: 'داوری اختلافات قرارداد توزیع سپهر آریا (آزمایشی)',
        eventKind: 'CLIENT_MEETING',
        title: 'جلسه هماهنگی امضای قرارداد داوری سپهر آریا (آزمایشی)',
        location: 'دفتر مرکزی موسسه — اتاق جلسات ۱',
        dateGregorian: todayG,
        dateJalali: todayJ,
        startTime: '14:00',
        endTime: '15:00',
        assignedLawyerUid: actorUid,
        assignedLawyerName: safeName,
        status: 'SCHEDULED',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Document
    {
      ref: doc(db, 'firms', firm.firmId, 'documents', 'td_doc_1'),
      data: {
        docId: 'td_doc_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        title: 'مبایعه‌نامه و قرارداد آزمایشی سپهر آریا',
        description: 'فایل متنی نمونه برای آزمون مشاهده، دانلود، پشتیبان‌گیری و بازیابی اسناد.',
        category: 'CONTRACT',
        confidentiality: 'INTERNAL_ONLY',
        clientVisible: false,
        currentVersionNumber: 1,
        currentVersionId: 'td_docv_1',
        latestFileName: 'test_contract_sample.txt',
        latestMimeType: 'text/plain',
        latestSizeBytes: new TextEncoder().encode(sampleDocText).byteLength,
        latestSha256: sampleSha256,
        ocrStatus: 'COMPLETED',
        ocrSummary: 'سند قرارداد آزمایشی با امضای طرفین و تاریخ روز.',
        extractedTextPreview: sampleDocText.slice(0, 300),
        isPortalUploadRequest: false,
        portalRequestStatus: 'NONE',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Thread
    {
      ref: doc(db, 'firms', firm.firmId, 'threads', 'td_thr_1'),
      data: {
        threadId: 'td_thr_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        channelType: 'INTERNAL_STAFF',
        clientVisible: false,
        subject: 'هماهنگی جلسه رسیدگی شعبه ۱۲ (آزمایشی)',
        status: 'OPEN',
        lastMessagePreview: 'لطفاً اصل مبایعه‌نامه پیش از جلسه رسیدگی کنترل شود.',
        lastSenderName: safeName,
        messageCount: 1,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    // Notification
    {
      ref: doc(db, 'firms', firm.firmId, 'notifications', 'td_notif_1'),
      data: {
        notificationId: 'td_notif_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        recipientUid: actorUid,
        category: 'DEADLINE_ALERT',
        title: 'یادآور مهلت قانونی آزمایشی',
        body: 'مهلت تجدیدنظرخواهی پرونده TD-MAT-1405-01 نیاز به بررسی وکیل دارد.',
        targetSection: 'deadlines',
        matterId: 'td_mat_1',
        isRead: false,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    // Finance: Invoice + Installment + Expense + Ledger
    {
      ref: doc(db, 'firms', firm.firmId, 'invoices', 'td_inv_1'),
      data: {
        invoiceId: 'td_inv_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceNumber: 'TD-INV-1405-01',
        title: 'حق‌الوکاله مرحله بدوی پرونده ملکی (آزمایشی)',
        invoiceType: 'LEGAL_FEES',
        status: 'ISSUED',
        currencyUnit: firm.currencyUnit,
        subtotalAmount: 20_000_000 * mult,
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: 20_000_000 * mult,
        paidAmount: 0,
        refundedAmount: 0,
        lineItems: [
          {
            title: 'حق‌الوکاله مرحله بدوی',
            quantity: 1,
            unitPrice: 20_000_000 * mult,
            lineTotal: 20_000_000 * mult,
          },
        ],
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        clientId: 'td_cli_1',
        clientName: 'سارا محمدی‌پور (آزمایشی)',
        clientVisible: false,
        issuedDateJalali: todayJ,
        dueDateGregorian: plus10G,
        dueDateJalali: plus10J,
        notes: 'صورت‌حساب آزمایشی جهت آزمون قسط‌بندی، گزارش و حذف امن.',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'installments', 'td_inst_1'),
      data: {
        installmentId: 'td_inst_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: 'td_inv_1',
        invoiceNumber: 'TD-INV-1405-01',
        installmentNumber: 1,
        title: 'قسط اول حق‌الوکاله (آزمایشی)',
        amount: 10_000_000 * mult,
        paidAmount: 0,
        currencyUnit: firm.currencyUnit,
        dueDateGregorian: plus3G,
        dueDateJalali: plus3J,
        status: 'PENDING',
        matterId: 'td_mat_1',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'expenses', 'td_exp_1'),
      data: {
        expenseId: 'td_exp_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        title: 'هزینه کارشناسی رسمی دادگستری (آزمایشی)',
        category: 'EXPERT_FEE',
        amount: 3_500_000 * mult,
        currencyUnit: firm.currencyUnit,
        isBillableToClient: true,
        expenseDateGregorian: minus5G,
        expenseDateJalali: getJalaliPartsFromGregorian(minus5G).jalaliYmd,
        status: 'RECORDED',
        notes: 'فیش واریز کارشناسی جهت آزمون بخش مالی.',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'ledger', 'td_led_1'),
      data: {
        entryId: 'td_led_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'INVOICE_ISSUED',
        direction: 'DEBIT',
        amount: 20_000_000 * mult,
        currencyUnit: firm.currencyUnit,
        invoiceId: 'td_inv_1',
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        clientName: 'سارا محمدی‌پور (آزمایشی)',
        clientVisible: false,
        gatewayMode: 'NONE',
        occurredDateJalali: todayJ,
        summary: 'ثبت آزمایشی صدور صورت‌حساب TD-INV-1405-01',
        actorUid: actorUid,
        actorName: safeName,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'invoices', 'td_inv_2'),
      data: {
        invoiceId: 'td_inv_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceNumber: 'TD-INV-1405-02',
        title: 'حق‌المشاوره تخصصی قرارداد داوری سپهر آریا (آزمایشی)',
        invoiceType: 'CONSULTATION_FEE',
        status: 'PAID',
        currencyUnit: firm.currencyUnit,
        subtotalAmount: 8_000_000 * mult,
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: 8_000_000 * mult,
        paidAmount: 8_000_000 * mult,
        refundedAmount: 0,
        lineItems: [
          {
            title: 'تنظیم و بازبینی قرارداد داوری بازرگانی',
            quantity: 1,
            unitPrice: 8_000_000 * mult,
            lineTotal: 8_000_000 * mult,
          },
        ],
        matterId: 'td_mat_2',
        matterInternalRef: 'TD-MAT-1405-02',
        matterTitle: 'داوری اختلافات قرارداد توزیع سپهر آریا (آزمایشی)',
        clientId: 'td_cli_2',
        clientName: 'شرکت بازرگانی سپهر آریا (آزمایشی)',
        clientVisible: false,
        issuedDateJalali: minus5J,
        dueDateGregorian: todayG,
        dueDateJalali: todayJ,
        lastPaymentId: 'td_pay_1',
        notes: 'صورت‌حساب تسویه‌شده آزمایشی برای نمایش دریافتی‌های مالی در داشبورد.',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'payments', 'td_pay_1'),
      data: {
        paymentId: 'td_pay_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: 'td_inv_2',
        invoiceNumber: 'TD-INV-1405-02',
        matterId: 'td_mat_2',
        entryKind: 'PAYMENT',
        paymentMethod: 'BANK_TRANSFER',
        gatewayMode: 'MANUAL',
        gatewayName: 'انتقال بانکی آزمایشی',
        status: 'VERIFIED',
        amount: 8_000_000 * mult,
        currencyUnit: firm.currencyUnit,
        clientName: 'شرکت بازرگانی سپهر آریا (آزمایشی)',
        clientVisible: false,
        trackingRef: 'TD-TRX-140501',
        paidDateJalali: todayJ,
        notes: 'واریزی آزمایشی تاییدشده برای صورت‌حساب TD-INV-1405-02.',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'ledger', 'td_led_2'),
      data: {
        entryId: 'td_led_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'PAYMENT_RECEIVED',
        direction: 'CREDIT',
        amount: 8_000_000 * mult,
        currencyUnit: firm.currencyUnit,
        invoiceId: 'td_inv_2',
        paymentId: 'td_pay_1',
        matterId: 'td_mat_2',
        matterInternalRef: 'TD-MAT-1405-02',
        clientName: 'شرکت بازرگانی سپهر آریا (آزمایشی)',
        clientVisible: false,
        gatewayMode: 'MANUAL',
        occurredDateJalali: todayJ,
        summary: 'دریافت آزمایشی وجه صورت‌حساب TD-INV-1405-02',
        actorUid: actorUid,
        actorName: safeName,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    // Knowledge Base + AI Session + AI Draft
    {
      ref: doc(db, 'firms', firm.firmId, 'knowledgeSources', 'td_ks_1'),
      data: {
        sourceId: 'td_ks_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'مواد ۲۱۹ تا ۲۳۰ قانون مدنی - آثار قراردادها (آزمایشی)',
        sourceType: 'STATUTE',
        sourceCategory: 'OFFICIAL_LEGAL',
        verificationStatus: 'VERIFIED_OFFICIAL_STATUTE',
        citationRef: 'قانون مدنی جمهوری اسلامی ایران - مواد ۲۱۹ الی ۲۳۰',
        chunkCount: 1,
        charCount: 245,
        embeddingModel: 'gemini-embedding-001',
        embeddingDimensions: 8,
        isActive: true,
        verifiedByUid: actorUid,
        verifiedByName: safeName,
        verifiedAt: serverTimestamp(),
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'knowledgeChunks', 'td_kch_1'),
      data: {
        chunkId: 'td_kch_1',
        sourceId: 'td_ks_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        chunkIndex: 0,
        sourceTitle: 'مواد ۲۱۹ تا ۲۳۰ قانون مدنی - آثار قراردادها (آزمایشی)',
        sourceType: 'STATUTE',
        sourceCategory: 'OFFICIAL_LEGAL',
        verificationStatus: 'VERIFIED_OFFICIAL_STATUTE',
        citationRef: 'ماده ۲۱۹ قانون مدنی',
        textContent:
          'عقودی که بر طبق قانون واقع شده باشد بین متعاملین و قائم‌مقام آن‌ها لازم‌الاتباع است مگر اینکه به رضای طرفین اقاله یا به علت قانونی فسخ شود.',
        normalizedKeywords: ['عقد', 'قانون مدنی', 'لازم‌الاتباع', 'اقاله', 'فسخ'],
        tokenEstimate: 48,
        embeddingModel: 'gemini-embedding-001',
        embeddingDimensions: 8,
        embeddingVector: [0.24, 0.51, 0.12, 0.67, 0.33, 0.19, 0.44, 0.28],
        isActive: true,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'aiSessions', 'td_ais_1'),
      data: {
        sessionId: 'td_ais_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'بررسی شروط فسخ قرارداد آزمایشی',
        taskMode: 'LEGAL_QNA',
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        consentAcknowledged: true,
        lastModelName: 'gemini-2.5-flash',
        messageCount: 1,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'aiDrafts', 'td_aid_1'),
      data: {
        draftId: 'td_aid_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'پیش‌نویس آزمایشی دادخواست الزام به تحویل مبیع',
        documentType: 'PETITION',
        matterId: 'td_mat_1',
        matterInternalRef: 'TD-MAT-1405-01',
        matterTitle: 'مطالبه خسارت نقض تعهد و الزام به تحویل مبیع (آزمایشی)',
        status: 'PENDING_LAWYER_REVIEW',
        currentVersionNumber: 1,
        currentVersionId: 'td_aidv_1',
        currentContent:
          'ریاست محترم دادگاه عمومی حقوقی تهران — با سلام و احترام؛ به وکالت از موکل سرکار خانم سارا محمدی‌پور (آزمایشی) و به استناد مبایعه‌نامه رسمی و ماده ۲۲۰ قانون مدنی، تقاضای صدور حکم بر الزام خوانده به تحویل مبیع و جبران خسارت تأخیر اجرای تعهد را دارد.',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        modelName: 'gemini-2.5-flash',
        needsHumanReview: true,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdByName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
  ];

  const portalChildItems: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [];
  const portalTargets: Array<{ uid: string; suffix: string; labelSuffix: string }> = [
    { uid: actorUid, suffix: 'p1', labelSuffix: 'آزمایشی پورتال' },
  ];
  const activeClientMember = memberships?.find(
    (m) => m.status === 'ACTIVE' && m.roles.includes('CLIENT') && m.uid !== actorUid,
  );
  if (activeClientMember) {
    portalTargets.push({
      uid: activeClientMember.uid,
      suffix: 'c1',
      labelSuffix: 'آزمایشی موکل',
    });
  }

  for (const pt of portalTargets) {
    const sfx = pt.suffix;
    const matId = `td_mat_${sfx}`;
    const matRefCode = sfx === 'p1' ? 'TD-PTL-1405-01' : 'TD-PTL-1405-02';
    const matTitle = `پرونده پورتال موکل — الزام به تنظیم سند رسمی و اجور معوقه (${pt.labelSuffix})`;
    const docId = `td_doc_${sfx}`;
    const docVerId = `td_docv_${sfx}`;
    const docReqId = `td_doc_req_${sfx}`;
    const thrId = `td_thr_${sfx}`;
    const invOpenId = `td_inv_${sfx}`;
    const invPaidId = `td_inv_${sfx}p`;
    const payPaidId = `td_pay_${sfx}p`;

    parentItems.push(
      {
        ref: doc(db, 'firms', firm.firmId, 'matters', matId),
        data: {
          matterId: matId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          internalRef: matRefCode,
          isTemporary: false,
          title: matTitle,
          category: 'PROPERTY',
          status: 'ACTIVE',
          priority: 'HIGH',
          jurisdiction: 'مجتمع قضایی شهید مدنی تهران',
          departmentName: 'دپارتمان دعاوی حقوقی و قراردادها (آزمایشی)',
          description:
            'پرونده آزمایشی اختصاصی بخش موکل شامل مرحله دادرسی، سند اشتراکی، درخواست مدرک، جلسه حضوری، مهلت تاییدشده، مکاتبه و صورت‌حساب آزمایشی.',
          primaryClientId: 'td_cli_1',
          primaryClientName: 'سارا محمدی‌پور (آزمایشی)',
          leadLawyerUid: actorUid,
          leadLawyerName: safeName,
          assignedLawyerUids: [actorUid],
          assignedLawyerNames: [safeName],
          clientPortalVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'documents', docId),
        data: {
          docId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          title: `خلاصه گزارش روند پرونده و دادخواست (${pt.labelSuffix})`,
          description: 'نسخه منتشرشده در پورتال موکل جهت مشاهده و دریافت آزمایشی.',
          category: 'PLEADING',
          confidentiality: 'CLIENT_PORTAL',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          currentVersionNumber: 1,
          currentVersionId: docVerId,
          latestFileName: 'portal_shared_brief.txt',
          latestMimeType: 'text/plain',
          latestSizeBytes: new TextEncoder().encode(sampleDocText).byteLength,
          latestSha256: sampleSha256,
          ocrStatus: 'COMPLETED',
          ocrSummary: 'دادخواست تاییدشده برای نمایش در پورتال موکل.',
          extractedTextPreview: sampleDocText.slice(0, 300),
          isPortalUploadRequest: false,
          portalRequestStatus: 'NONE',
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'documents', docReqId),
        data: {
          docId: docReqId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          title: `تصویر شناسنامه و سند مالکیت (${pt.labelSuffix})`,
          description: 'درخواست آزمایشی ارسال مدرک توسط موکل برای تکمیل پرونده.',
          category: 'CLIENT_UPLOAD',
          confidentiality: 'CLIENT_PORTAL',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          currentVersionNumber: 0,
          ocrStatus: 'NOT_STARTED',
          isPortalUploadRequest: true,
          portalRequestStatus: 'REQUESTED',
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'deadlines', `td_ddl_${sfx}`),
        data: {
          deadlineId: `td_ddl_${sfx}`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          sourceType: 'COURT_SPECIFIED',
          title: `مهلت ارائه لایحه تکمیلی به شعبه ۴ (${pt.labelSuffix})`,
          notes: 'مهلت تاییدشده توسط وکیل جهت اطلاع موکل در پورتال.',
          baseDateGregorian: todayG,
          baseDateJalali: todayJ,
          statutoryDays: 10,
          ruleDescription: 'دستور تعیین وقت شعبه ۴ دادگاه حقوقی (۱۰ روز)',
          holidayAdjusted: false,
          dueDateGregorian: plus10G,
          dueDateJalali: plus10J,
          isVerified: true,
          verifiedByUid: actorUid,
          verifiedByName: safeName,
          verifiedAt: serverTimestamp(),
          status: 'OPEN',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'calendarEvents', `td_cal_${sfx}`),
        data: {
          eventId: `td_cal_${sfx}`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          eventKind: 'CLIENT_MEETING',
          title: `جلسه هماهنگی حضوری با وکیل پیش از دادگاه (${pt.labelSuffix})`,
          location: 'دفتر مرکزی موسسه — سالن جلسات ۲',
          dateGregorian: plus3G,
          dateJalali: plus3J,
          startTime: '11:00',
          endTime: '12:00',
          assignedLawyerUid: actorUid,
          assignedLawyerName: safeName,
          status: 'SCHEDULED',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'threads', thrId),
        data: {
          threadId: thrId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          channelType: 'CLIENT_PORTAL',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          subject: `پیگیری مدارک و زمان جلسه دادرسی (${pt.labelSuffix})`,
          status: 'WAITING_CLIENT',
          lastMessagePreview: 'سلام، لطفاً پیش از جلسه پیش‌رو تصویر مدرک درخواستی را ارسال فرمایید.',
          lastSenderName: safeName,
          messageCount: 1,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'invoices', invOpenId),
        data: {
          invoiceId: invOpenId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          invoiceNumber: sfx === 'p1' ? 'TD-PTL-INV-01' : 'TD-PTL-INV-02',
          title: `حق‌الوکاله قسطی مرحله بدوی پورتال (${pt.labelSuffix})`,
          invoiceType: 'INSTALLMENT_PLAN',
          status: 'ISSUED',
          currencyUnit: firm.currencyUnit,
          subtotalAmount: 12_000_000 * mult,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 12_000_000 * mult,
          paidAmount: 0,
          refundedAmount: 0,
          lineItems: [
            {
              title: 'پیش‌پرداخت حق‌الوکاله مرحله بدوی',
              quantity: 1,
              unitPrice: 6_000_000 * mult,
              lineTotal: 6_000_000 * mult,
            },
            {
              title: 'قسط دوم حق‌الوکاله پس از تبادل لوایح',
              quantity: 1,
              unitPrice: 6_000_000 * mult,
              lineTotal: 6_000_000 * mult,
            },
          ],
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          clientId: 'td_cli_1',
          clientName: 'سارا محمدی‌پور (آزمایشی)',
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          issuedDateJalali: todayJ,
          dueDateGregorian: plus15G,
          dueDateJalali: plus15J,
          notes: 'صورت‌حساب قابل پرداخت با درگاه آزمایشی در پورتال موکل.',
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'installments', `td_inst_${sfx}a`),
        data: {
          installmentId: `td_inst_${sfx}a`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          invoiceId: invOpenId,
          invoiceNumber: sfx === 'p1' ? 'TD-PTL-INV-01' : 'TD-PTL-INV-02',
          installmentNumber: 1,
          title: `قسط اول پورتال (${pt.labelSuffix})`,
          amount: 6_000_000 * mult,
          paidAmount: 0,
          currencyUnit: firm.currencyUnit,
          dueDateGregorian: plus3G,
          dueDateJalali: plus3J,
          status: 'PENDING',
          matterId: matId,
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'installments', `td_inst_${sfx}b`),
        data: {
          installmentId: `td_inst_${sfx}b`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          invoiceId: invOpenId,
          invoiceNumber: sfx === 'p1' ? 'TD-PTL-INV-01' : 'TD-PTL-INV-02',
          installmentNumber: 2,
          title: `قسط دوم پورتال (${pt.labelSuffix})`,
          amount: 6_000_000 * mult,
          paidAmount: 0,
          currencyUnit: firm.currencyUnit,
          dueDateGregorian: plus15G,
          dueDateJalali: plus15J,
          status: 'PENDING',
          matterId: matId,
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'ledger', `td_led_${sfx}a`),
        data: {
          entryId: `td_led_${sfx}a`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          entryType: 'INVOICE_ISSUED',
          direction: 'DEBIT',
          amount: 12_000_000 * mult,
          currencyUnit: firm.currencyUnit,
          invoiceId: invOpenId,
          matterId: matId,
          matterInternalRef: matRefCode,
          clientName: 'سارا محمدی‌پور (آزمایشی)',
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          gatewayMode: 'NONE',
          occurredDateJalali: todayJ,
          summary: `ثبت صدور صورت‌حساب آزمایشی پورتال ${sfx === 'p1' ? 'TD-PTL-INV-01' : 'TD-PTL-INV-02'}`,
          actorUid: actorUid,
          actorName: safeName,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'invoices', invPaidId),
        data: {
          invoiceId: invPaidId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          invoiceNumber: sfx === 'p1' ? 'TD-PTL-RCP-01' : 'TD-PTL-RCP-02',
          title: `حق‌المشاوره اولیه پرونده پورتال (${pt.labelSuffix})`,
          invoiceType: 'CONSULTATION_FEE',
          status: 'PAID',
          currencyUnit: firm.currencyUnit,
          subtotalAmount: 4_000_000 * mult,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 4_000_000 * mult,
          paidAmount: 4_000_000 * mult,
          refundedAmount: 0,
          lineItems: [
            {
              title: 'مشاوره و بررسی اولیه مدارک ملکی',
              quantity: 1,
              unitPrice: 4_000_000 * mult,
              lineTotal: 4_000_000 * mult,
            },
          ],
          matterId: matId,
          matterInternalRef: matRefCode,
          matterTitle: matTitle,
          clientId: 'td_cli_1',
          clientName: 'سارا محمدی‌پور (آزمایشی)',
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          issuedDateJalali: minus5J,
          dueDateGregorian: todayG,
          dueDateJalali: todayJ,
          lastPaymentId: payPaidId,
          notes: 'صورت‌حساب تسویه‌شده جهت مشاهده تاریخچه رسیدها در پورتال.',
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'payments', payPaidId),
        data: {
          paymentId: payPaidId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          invoiceId: invPaidId,
          invoiceNumber: sfx === 'p1' ? 'TD-PTL-RCP-01' : 'TD-PTL-RCP-02',
          matterId: matId,
          entryKind: 'PAYMENT',
          paymentMethod: 'SANDBOX_GATEWAY',
          gatewayMode: 'SANDBOX',
          gatewayName: 'درگاه آزمایشی پورتال',
          status: 'VERIFIED',
          amount: 4_000_000 * mult,
          currencyUnit: firm.currencyUnit,
          clientName: 'سارا محمدی‌پور (آزمایشی)',
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          trackingRef: `TD-SBX-PTL-${sfx.toUpperCase()}`,
          paidDateJalali: todayJ,
          notes: 'رسید پرداخت آزمایشی پورتال موکل.',
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdByName: safeName,
          createdAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'ledger', `td_led_${sfx}p`),
        data: {
          entryId: `td_led_${sfx}p`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          entryType: 'PAYMENT_RECEIVED',
          direction: 'CREDIT',
          amount: 4_000_000 * mult,
          currencyUnit: firm.currencyUnit,
          invoiceId: invPaidId,
          paymentId: payPaidId,
          matterId: matId,
          matterInternalRef: matRefCode,
          clientName: 'سارا محمدی‌پور (آزمایشی)',
          linkedClientPortalUid: pt.uid,
          clientVisible: true,
          gatewayMode: 'SANDBOX',
          occurredDateJalali: todayJ,
          summary: `دریافت آزمایشی پورتال برای صورت‌حساب ${sfx === 'p1' ? 'TD-PTL-RCP-01' : 'TD-PTL-RCP-02'}`,
          actorUid: actorUid,
          actorName: safeName,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
    );

    if (sfx === 'p1') {
      parentItems.push({
        ref: doc(db, 'firms', firm.firmId, 'notifications', 'td_ntf_p1'),
        data: {
          notificationId: 'td_ntf_p1',
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          recipientUid: actorUid,
          category: 'PORTAL_DOC_REQUEST',
          title: 'درخواست مدرک جدید در پورتال موکل (آزمایشی)',
          body: 'لطفاً تصویر شناسنامه و سند مالکیت پرونده TD-PTL-1405-01 را بارگذاری کنید.',
          targetSection: 'portal-documents',
          matterId: matId,
          threadId: thrId,
          isRead: false,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      });
    }

    portalChildItems.push(
      {
        ref: doc(db, 'firms', firm.firmId, 'matters', matId, 'proceedings', `td_proc_${sfx}`),
        data: {
          proceedingId: `td_proc_${sfx}`,
          matterId: matId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          stage: 'FIRST_INSTANCE',
          title: `رسیدگی بدوی پورتال — شعبه ۴ حقوقی (${pt.labelSuffix})`,
          courtName: 'مجتمع قضایی شهید مدنی تهران',
          branchName: 'شعبه ۴ حقوقی',
          city: 'تهران',
          status: 'OPEN',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'matters', matId, 'caseReferences', `td_ref_${sfx}`),
        data: {
          referenceId: `td_ref_${sfx}`,
          matterId: matId,
          proceedingId: `td_proc_${sfx}`,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          officialCaseNumber: '1405998004500112',
          courtName: 'شعبه ۴ دادگاه عمومی حقوقی تهران',
          isPrimary: true,
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'matters', matId, 'events', `td_mevt_${sfx}`),
        data: {
          eventId: `td_mevt_${sfx}`,
          matterId: matId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          eventType: 'CLIENT_UPDATE',
          title: `انتشار گزارش پیشرفت پرونده در پورتال (${pt.labelSuffix})`,
          description: 'دادخواست ثبت شد و وقت جلسه هماهنگی برای مشاهده موکل در پورتال منتشر گردید.',
          occurredDateJalali: todayJ,
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          actorUid: actorUid,
          actorName: safeName,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'documents', docId, 'versions', docVerId),
        data: {
          versionId: docVerId,
          docId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          versionNumber: 1,
          fileName: 'portal_shared_brief.txt',
          mimeType: 'text/plain',
          sizeBytes: new TextEncoder().encode(sampleDocText).byteLength,
          sha256: sampleSha256,
          totalChunks: 1,
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          uploadedByUid: actorUid,
          uploadedByName: safeName,
          createdByUid: actorUid,
          uploadedAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'documents', docId, 'versions', docVerId, 'chunks', `td_dchk_${sfx}`),
        data: {
          chunkId: `td_dchk_${sfx}`,
          versionId: docVerId,
          docId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          chunkIndex: 0,
          totalChunks: 1,
          dataBase64: sampleBase64,
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
      {
        ref: doc(db, 'firms', firm.firmId, 'threads', thrId, 'messages', `td_msg_${sfx}`),
        data: {
          messageId: `td_msg_${sfx}`,
          threadId: thrId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          channelType: 'CLIENT_PORTAL',
          clientVisible: true,
          linkedClientPortalUid: pt.uid,
          senderUid: actorUid,
          senderName: safeName,
          senderRoleType: 'STAFF',
          body: 'سلام، مدارک پرونده آماده است. لطفاً پیش از جلسه حضوری تصویر شناسنامه و سند مالکیت درخواستی را بارگذاری فرمایید.',
          readByUids: [actorUid],
          staffAccessUids: staffUids,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      },
    );
  }

  input.onProgress?.(
    48,
    isEn ? 'Writing primary test documents...' : 'ثبت اسناد اصلی آزمایشی در پایگاه داده...',
  );
  await commitBatchedSets(parentItems);

  // Child documents (depth +1 / +2) committed after parent documents exist
  const childItems: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1', 'proceedings', 'td_proc_1'),
      data: {
        proceedingId: 'td_proc_1',
        matterId: 'td_mat_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        stage: 'FIRST_INSTANCE',
        title: 'رسیدگی بدوی - شعبه ۱۲ مجتمع بهشتی (آزمایشی)',
        courtName: 'مجتمع قضایی شهید بهشتی تهران',
        branchName: 'شعبه ۱۲ حقوقی',
        city: 'تهران',
        status: 'OPEN',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1', 'caseReferences', 'td_ref_1'),
      data: {
        referenceId: 'td_ref_1',
        matterId: 'td_mat_1',
        proceedingId: 'td_proc_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        officialCaseNumber: '1405998001200456',
        courtName: 'شعبه ۱۲ دادگاه حقوقی تهران',
        isPrimary: true,
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1', 'parties', 'td_mpty_1'),
      data: {
        partyId: 'td_mpty_1',
        matterId: 'td_mat_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'بهرام نادری (آزمایشی)',
        partyRole: 'OPPOSING_PARTY',
        notes: 'خوانده آزمایشی دعوای ملکی',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1', 'events', 'td_mevt_1'),
      data: {
        eventId: 'td_mevt_1',
        matterId: 'td_mat_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'MATTER_CREATED',
        title: 'تشکیل پرونده آزمایشی',
        description: 'پرونده آزمایشی با داده‌های کامل جهت ارزیابی تمام ماژول‌ها ایجاد شد.',
        occurredDateJalali: todayJ,
        clientVisible: false,
        actorUid: actorUid,
        actorName: safeName,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'matters', 'td_mat_1', 'notes', 'td_mnote_1'),
      data: {
        noteId: 'td_mnote_1',
        matterId: 'td_mat_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        visibility: 'INTERNAL_STAFF_ONLY',
        title: 'استراتژی آزمایشی جلسه اول',
        content: 'بررسی اصالت مبایعه‌نامه و استعلام تاریخ انتقال سند از دفترخانه.',
        isPinned: true,
        authorUid: actorUid,
        authorName: safeName,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'documents', 'td_doc_1', 'versions', 'td_docv_1'),
      data: {
        versionId: 'td_docv_1',
        docId: 'td_doc_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        versionNumber: 1,
        fileName: 'test_contract_sample.txt',
        mimeType: 'text/plain',
        sizeBytes: new TextEncoder().encode(sampleDocText).byteLength,
        sha256: sampleSha256,
        totalChunks: 1,
        clientVisible: false,
        staffAccessUids: staffUids,
        uploadedByUid: actorUid,
        uploadedByName: safeName,
        createdByUid: actorUid,
        uploadedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'documents', 'td_doc_1', 'versions', 'td_docv_1', 'chunks', 'td_dchk_1'),
      data: {
        chunkId: 'td_dchk_1',
        versionId: 'td_docv_1',
        docId: 'td_doc_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        chunkIndex: 0,
        totalChunks: 1,
        dataBase64: sampleBase64,
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'threads', 'td_thr_1', 'messages', 'td_msg_1'),
      data: {
        messageId: 'td_msg_1',
        threadId: 'td_thr_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        channelType: 'INTERNAL_STAFF',
        clientVisible: false,
        senderUid: actorUid,
        senderName: safeName,
        senderRoleType: 'STAFF',
        body: 'لطفاً اصل مبایعه‌نامه پیش از جلسه رسیدگی شعبه ۱۲ کنترل شود (پیام آزمایشی).',
        readByUids: [actorUid],
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'aiSessions', 'td_ais_1', 'messages', 'td_aim_1'),
      data: {
        messageId: 'td_aim_1',
        sessionId: 'td_ais_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        senderType: 'ASSISTANT',
        authorUid: actorUid,
        authorName: safeName,
        taskMode: 'LEGAL_QNA',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        promptText: 'شروط فسخ و مطالبه خسارت در قرارداد آزمایشی چگونه است؟',
        answerText:
          'بر اساس ماده ۲۱۹ و ۲۲۰ قانون مدنی، قراردادهای صحیح لازم‌الاتباع هستند و خسارت تأخیر اجرای تعهد با احراز تخلف قابل مطالبه است (پاسخ آزمایشی نیازمند تأیید وکیل).',
        citations: [{ title: 'ماده ۲۱۹ قانون مدنی', source: 'OFFICIAL_LEGAL' }],
        riskCaveats: ['مفاد دقیق شرط داوری در نسخه اصلی قرارداد بررسی شود.'],
        recommendedNextSteps: ['ارسال اظهارنامه رسمی پیش از طرح دادخواست'],
        modelName: 'gemini-2.5-flash',
        needsHumanReview: true,
        reviewStatus: 'PENDING_LAWYER_REVIEW',
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'firms', firm.firmId, 'aiDrafts', 'td_aid_1', 'versions', 'td_aidv_1'),
      data: {
        versionId: 'td_aidv_1',
        draftId: 'td_aid_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        versionNumber: 1,
        changeOrigin: 'AI_GENERATED',
        changeSummaryFa: 'ایجاد نسخه اولیه پیش‌نویس آزمایشی دادخواست',
        content:
          'ریاست محترم دادگاه عمومی حقوقی تهران — با سلام و احترام؛ به وکالت از موکل سرکار خانم سارا محمدی‌پور (آزمایشی) و به استناد مبایعه‌نامه رسمی و ماده ۲۲۰ قانون مدنی، تقاضای صدور حکم بر الزام خوانده به تحویل مبیع و جبران خسارت تأخیر اجرای تعهد را دارد.',
        citations: [{ title: 'ماده ۲۲۰ قانون مدنی' }],
        riskCaveats: ['میزان دقیق خسارت قراردادی بر اساس کارشناسی تعیین شود.'],
        modelName: 'gemini-2.5-flash',
        authorUid: actorUid,
        authorName: safeName,
        staffAccessUids: staffUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    },
  ];

  input.onProgress?.(
    78,
    isEn ? 'Writing child records and sample files...' : 'ثبت زیرمجموعه‌ها و فایل‌های آزمایشی...',
  );
  const allChildItems = [...childItems, ...portalChildItems];
  await commitBatchedSets(allChildItems);

  const createdCount = parentItems.length + allChildItems.length;
  await writeFirmAuditLog(
    firm,
    actorUid,
    'TEST_DATA_SEEDED',
    'TEST_DATASET',
    firm.firmId,
    `ایجاد ${createdCount} رکورد آزمایشی ایزوله (شناسه td_) در تمام بخش‌ها`,
  );

  input.onProgress?.(
    100,
    isEn
      ? 'Isolated test dataset seeded successfully.'
      : 'داده‌های آزمایشی در تمام بخش‌ها با موفقیت ایجاد شدند.',
  );
  return { createdCount };
}
