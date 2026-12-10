import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  DOCUMENT_CHUNK_CHAR_LIMIT,
  MAX_DOCUMENT_SIZE_BYTES,
  isAllowedDocumentMimeType,
  sanitizeFileName,
  splitBase64IntoChunks,
  type AllowedDocumentMimeType,
  type DocumentCategory,
  type DocumentConfidentiality,
  type DocumentOcrStatus,
  type PortalRequestStatus,
} from '../../../shared/documents/documentTypes.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import type { MatterDoc } from '../matters/matterService.ts';

export interface FirmDocumentDoc {
  docId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  title: string;
  description?: string;
  category: DocumentCategory;
  confidentiality: DocumentConfidentiality;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  currentVersionNumber: number;
  currentVersionId?: string;
  latestFileName?: string;
  latestMimeType?: AllowedDocumentMimeType;
  latestSizeBytes?: number;
  latestSha256?: string;
  ocrStatus: DocumentOcrStatus;
  ocrSummary?: string;
  extractedTextPreview?: string;
  isPortalUploadRequest: boolean;
  portalRequestStatus: PortalRequestStatus;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DocumentVersionDoc {
  versionId: string;
  docId: string;
  firmId: string;
  firmOwnerUid: string;
  versionNumber: number;
  fileName: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256: string;
  totalChunks: number;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  uploadedByUid: string;
  uploadedByName: string;
  createdByUid: string;
  uploadedAt?: Timestamp;
}

export interface DocumentChunkDoc {
  chunkId: string;
  versionId: string;
  docId: string;
  firmId: string;
  firmOwnerUid: string;
  chunkIndex: number;
  totalChunks: number;
  dataBase64: string;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface DocumentOcrRecordDoc {
  ocrId: string;
  docId: string;
  versionId: string;
  versionNumber: number;
  firmId: string;
  firmOwnerUid: string;
  modelName: string;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  summaryFa: string;
  extractedText: string;
  detectedDates: string[];
  detectedParties: string[];
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface EncodedUploadFile {
  fileName: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256: string;
  base64Data: string;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function readFileForPrivateUpload(file: File): Promise<EncodedUploadFile> {
  if (file.size <= 0) {
    throw new Error('فایل انتخاب‌شده خالی است.');
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error('حداکثر حجم مجاز برای هر نسخه سند ۵ مگابایت است.');
  }

  let resolvedMime = file.type;
  if (!resolvedMime && file.name.toLowerCase().endsWith('.txt')) {
    resolvedMime = 'text/plain';
  }
  if (!isAllowedDocumentMimeType(resolvedMime)) {
    throw new Error(
      `فرمت فایل مجاز نیست. قالب‌های مجاز: ${ALLOWED_DOCUMENT_MIME_TYPES.join(', ')}`,
    );
  }

  const buffer = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const base64Data = bytesToBase64(new Uint8Array(buffer));
  return {
    fileName: sanitizeFileName(file.name),
    mimeType: resolvedMime,
    sizeBytes: file.size,
    sha256,
    base64Data,
  };
}

export async function createFirmDocumentWithUpload(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    matter?: MatterDoc | null;
    title: string;
    description?: string;
    category: DocumentCategory;
    confidentiality: DocumentConfidentiality;
    encodedFile: EncodedUploadFile;
  },
): Promise<{ docId: string; versionId: string }> {
  const canManageVisibility = hasPermission(actorRoles, 'documents.visibility.manage');
  if (input.confidentiality === 'CLIENT_PORTAL' && !canManageVisibility) {
    throw new Error('تنها مدیر موسسه یا وکیل مسئول مجاز به انتشار مستقیم سند در پورتال موکل است.');
  }

  const clientVisible = Boolean(
    input.confidentiality === 'CLIENT_PORTAL' &&
      canManageVisibility &&
      input.matter?.linkedClientPortalUid,
  );
  if (input.confidentiality === 'CLIENT_PORTAL' && !input.matter?.linkedClientPortalUid) {
    throw new Error('برای نمایش سند در پورتال موکل، پرونده انتخاب‌شده باید به حساب کاربری موکل متصل باشد.');
  }

  const docId = generateId('doc');
  const versionId = generateId('ver');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const chunks = splitBase64IntoChunks(input.encodedFile.base64Data, DOCUMENT_CHUNK_CHAR_LIMIT);

  const docPayload: Record<string, unknown> = {
    docId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    title: input.title.trim(),
    category: input.category,
    confidentiality: clientVisible ? 'CLIENT_PORTAL' : input.confidentiality,
    clientVisible,
    currentVersionNumber: 1,
    currentVersionId: versionId,
    latestFileName: input.encodedFile.fileName,
    latestMimeType: input.encodedFile.mimeType,
    latestSizeBytes: input.encodedFile.sizeBytes,
    latestSha256: input.encodedFile.sha256,
    ocrStatus: 'NOT_STARTED',
    isPortalUploadRequest: false,
    portalRequestStatus: 'NONE',
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.description?.trim()) docPayload.description = input.description.trim();
  if (input.matter) {
    docPayload.matterId = input.matter.matterId;
    docPayload.matterInternalRef = input.matter.internalRef;
    docPayload.matterTitle = input.matter.title;
    if (input.matter.linkedClientPortalUid) {
      docPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
    }
  }

  const versionPayload: Record<string, unknown> = {
    versionId,
    docId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    versionNumber: 1,
    fileName: input.encodedFile.fileName,
    mimeType: input.encodedFile.mimeType,
    sizeBytes: input.encodedFile.sizeBytes,
    sha256: input.encodedFile.sha256,
    totalChunks: chunks.length,
    clientVisible,
    staffAccessUids,
    uploadedByUid: actorUid,
    uploadedByName: actorName.trim(),
    createdByUid: actorUid,
    uploadedAt: serverTimestamp(),
  };
  if (input.matter?.linkedClientPortalUid) {
    versionPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'documents', docId), docPayload);
  batch.set(doc(db, 'firms', firm.firmId, 'documents', docId, 'versions', versionId), versionPayload);

  chunks.forEach((chunkStr, idx) => {
    const chunkId = `chk_${idx}`;
    const chunkPayload: Record<string, unknown> = {
      chunkId,
      versionId,
      docId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      chunkIndex: idx,
      totalChunks: chunks.length,
      dataBase64: chunkStr,
      clientVisible,
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (input.matter?.linkedClientPortalUid) {
      chunkPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
    }
    batch.set(
      doc(db, 'firms', firm.firmId, 'documents', docId, 'versions', versionId, 'chunks', chunkId),
      chunkPayload,
    );
  });

  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'DOCUMENT_UPLOADED',
    resourceType: 'DOCUMENT',
    resourceId: docId,
    outcome: 'SUCCESS',
    summary: `بارگذاری سند خصوصی «${input.title.trim()}» (نسخه ۱ — ${input.encodedFile.fileName})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/documents/${docId}`);
  }

  return { docId, versionId };
}

export async function addDocumentVersion(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  docItem: FirmDocumentDoc,
  encodedFile: EncodedUploadFile,
): Promise<string> {
  const versionId = generateId('ver');
  const nextVersionNumber = docItem.currentVersionNumber + 1;
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const chunks = splitBase64IntoChunks(encodedFile.base64Data, DOCUMENT_CHUNK_CHAR_LIMIT);

  const versionPayload: Record<string, unknown> = {
    versionId,
    docId: docItem.docId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    versionNumber: nextVersionNumber,
    fileName: encodedFile.fileName,
    mimeType: encodedFile.mimeType,
    sizeBytes: encodedFile.sizeBytes,
    sha256: encodedFile.sha256,
    totalChunks: chunks.length,
    clientVisible: docItem.clientVisible,
    staffAccessUids,
    uploadedByUid: actorUid,
    uploadedByName: actorName.trim(),
    createdByUid: actorUid,
    uploadedAt: serverTimestamp(),
  };
  if (docItem.linkedClientPortalUid) {
    versionPayload.linkedClientPortalUid = docItem.linkedClientPortalUid;
  }

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'firms', firm.firmId, 'documents', docItem.docId, 'versions', versionId),
    versionPayload,
  );

  chunks.forEach((chunkStr, idx) => {
    const chunkId = `chk_${idx}`;
    const chunkPayload: Record<string, unknown> = {
      chunkId,
      versionId,
      docId: docItem.docId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      chunkIndex: idx,
      totalChunks: chunks.length,
      dataBase64: chunkStr,
      clientVisible: docItem.clientVisible,
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (docItem.linkedClientPortalUid) {
      chunkPayload.linkedClientPortalUid = docItem.linkedClientPortalUid;
    }
    batch.set(
      doc(db, 'firms', firm.firmId, 'documents', docItem.docId, 'versions', versionId, 'chunks', chunkId),
      chunkPayload,
    );
  });

  const docUpdate: Record<string, unknown> = {
    currentVersionNumber: nextVersionNumber,
    currentVersionId: versionId,
    latestFileName: encodedFile.fileName,
    latestMimeType: encodedFile.mimeType,
    latestSizeBytes: encodedFile.sizeBytes,
    latestSha256: encodedFile.sha256,
    ocrStatus: 'NOT_STARTED',
    staffAccessUids,
    updatedAt: serverTimestamp(),
  };
  if (docItem.isPortalUploadRequest && docItem.portalRequestStatus === 'UPLOADED') {
    docUpdate.portalRequestStatus = 'REVIEWED';
  }
  batch.update(doc(db, 'firms', firm.firmId, 'documents', docItem.docId), docUpdate);

  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'DOCUMENT_VERSION_ADDED',
    resourceType: 'DOCUMENT',
    resourceId: docItem.docId,
    outcome: 'SUCCESS',
    summary: `افزودن نسخه ${nextVersionNumber} برای سند «${docItem.title}» (${encodedFile.fileName})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/documents/${docItem.docId}`);
  }
  return versionId;
}

export async function toggleDocumentPortalVisibility(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorRoles: readonly string[],
  docItem: FirmDocumentDoc,
  makeVisible: boolean,
): Promise<void> {
  if (!hasPermission(actorRoles, 'documents.visibility.manage')) {
    throw new Error('تنها مدیر موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تغییر سطح دسترسی موکل است.');
  }
  if (makeVisible && !docItem.linkedClientPortalUid) {
    throw new Error('این سند به پرونده‌ای با حساب موکل متصل نیست.');
  }

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'documents', docItem.docId), {
    confidentiality: makeVisible ? 'CLIENT_PORTAL' : 'INTERNAL_ONLY',
    clientVisible: makeVisible,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: makeVisible ? 'DOCUMENT_PORTAL_SHARED' : 'DOCUMENT_PORTAL_REVOKED',
    resourceType: 'DOCUMENT',
    resourceId: docItem.docId,
    outcome: 'SUCCESS',
    summary: `${makeVisible ? 'فعال‌سازی' : 'لغو'} دسترسی مشاهده سند «${docItem.title}» در پورتال موکل`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/documents/${docItem.docId}`);
  }
}

export async function createPortalDocumentRequest(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    matter: MatterDoc;
    title: string;
    category: DocumentCategory;
    description?: string;
  },
): Promise<string> {
  if (!hasPermission(actorRoles, 'documents.visibility.manage')) {
    throw new Error('تنها مدیر موسسه یا وکیل مسئول مجاز به ایجاد درخواست ارسال مدرک در پورتال موکل است.');
  }
  if (!input.matter.linkedClientPortalUid) {
    throw new Error('این پرونده هنوز به حساب کاربری پورتال موکل متصل نشده است.');
  }

  const docId = generateId('doc');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const payload: Record<string, unknown> = {
    docId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    matterId: input.matter.matterId,
    matterInternalRef: input.matter.internalRef,
    matterTitle: input.matter.title,
    title: input.title.trim(),
    category: input.category,
    confidentiality: 'CLIENT_PORTAL',
    clientVisible: true,
    linkedClientPortalUid: input.matter.linkedClientPortalUid,
    currentVersionNumber: 0,
    ocrStatus: 'NOT_STARTED',
    isPortalUploadRequest: true,
    portalRequestStatus: 'REQUESTED',
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.description?.trim()) payload.description = input.description.trim();

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'documents', docId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'PORTAL_DOCUMENT_REQUESTED',
    resourceType: 'DOCUMENT',
    resourceId: docId,
    outcome: 'SUCCESS',
    summary: `ایجاد درخواست بارگذاری مدرک «${input.title.trim()}» از موکل پرونده ${input.matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/documents/${docId}`);
  }
  return docId;
}

export async function uploadRequestedPortalDocument(
  firm: FirmDoc,
  actorUid: string,
  actorName: string,
  docItem: FirmDocumentDoc,
  encodedFile: EncodedUploadFile,
): Promise<string> {
  if (!docItem.isPortalUploadRequest || docItem.portalRequestStatus !== 'REQUESTED') {
    throw new Error('این درخواست در وضعیت انتظار بارگذاری قرار ندارد.');
  }

  const versionId = generateId('ver');
  const auditId = generateId('aud');
  const nextVersionNumber = docItem.currentVersionNumber + 1;
  const chunks = splitBase64IntoChunks(encodedFile.base64Data, DOCUMENT_CHUNK_CHAR_LIMIT);

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'firms', firm.firmId, 'documents', docItem.docId, 'versions', versionId),
    {
      versionId,
      docId: docItem.docId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      versionNumber: nextVersionNumber,
      fileName: encodedFile.fileName,
      mimeType: encodedFile.mimeType,
      sizeBytes: encodedFile.sizeBytes,
      sha256: encodedFile.sha256,
      totalChunks: chunks.length,
      clientVisible: true,
      linkedClientPortalUid: actorUid,
      staffAccessUids: docItem.staffAccessUids,
      uploadedByUid: actorUid,
      uploadedByName: actorName.trim(),
      createdByUid: actorUid,
      uploadedAt: serverTimestamp(),
    },
  );

  chunks.forEach((chunkStr, idx) => {
    const chunkId = `chk_${idx}`;
    batch.set(
      doc(db, 'firms', firm.firmId, 'documents', docItem.docId, 'versions', versionId, 'chunks', chunkId),
      {
        chunkId,
        versionId,
        docId: docItem.docId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        chunkIndex: idx,
        totalChunks: chunks.length,
        dataBase64: chunkStr,
        clientVisible: true,
        linkedClientPortalUid: actorUid,
        staffAccessUids: docItem.staffAccessUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      },
    );
  });

  batch.update(doc(db, 'firms', firm.firmId, 'documents', docItem.docId), {
    currentVersionNumber: nextVersionNumber,
    currentVersionId: versionId,
    latestFileName: encodedFile.fileName,
    latestMimeType: encodedFile.mimeType,
    latestSizeBytes: encodedFile.sizeBytes,
    latestSha256: encodedFile.sha256,
    portalRequestStatus: 'UPLOADED',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CLIENT_DOCUMENT_UPLOADED',
    resourceType: 'DOCUMENT',
    resourceId: docItem.docId,
    outcome: 'SUCCESS',
    summary: `بارگذاری مدرک درخواستی «${docItem.title}» توسط موکل (${encodedFile.fileName})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/documents/${docItem.docId}`);
  }
  return versionId;
}

export async function fetchVersionPayload(
  firmId: string,
  docId: string,
  versionId: string,
): Promise<{ version: DocumentVersionDoc; base64Data: string }> {
  const versionRef = doc(db, 'firms', firmId, 'documents', docId, 'versions', versionId);
  let versionSnap;
  try {
    versionSnap = await getDoc(versionRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `firms/${firmId}/documents/${docId}/versions/${versionId}`);
  }
  if (!versionSnap?.exists()) {
    throw new Error('اطلاعات این نسخه از سند یافت نشد.');
  }
  const version = versionSnap.data() as DocumentVersionDoc;

  const chunkRefs = Array.from({ length: version.totalChunks }, (_, idx) =>
    doc(db, 'firms', firmId, 'documents', docId, 'versions', versionId, 'chunks', `chk_${idx}`),
  );
  let chunkSnaps;
  try {
    chunkSnaps = await Promise.all(chunkRefs.map((ref) => getDoc(ref)));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `firms/${firmId}/documents/${docId}/versions/${versionId}/chunks`,
    );
  }

  const orderedParts = chunkSnaps
    .map((s) => (s.exists() ? (s.data() as DocumentChunkDoc) : null))
    .filter((c): c is DocumentChunkDoc => c !== null)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);

  if (orderedParts.length !== version.totalChunks) {
    throw new Error('برخی قطعات رمزگذاری‌شده این فایل ناقص یا در دسترس نیستند.');
  }

  return {
    version,
    base64Data: orderedParts.map((c) => c.dataBase64).join(''),
  };
}

export async function downloadPrivateDocumentVersion(
  firmId: string,
  docId: string,
  versionId: string,
): Promise<void> {
  const { version, base64Data } = await fetchVersionPayload(firmId, docId, versionId);
  const bytes = base64ToBytes(base64Data);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: version.mimeType });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = sanitizeFileName(version.fileName);
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export async function runDocumentOcrExtraction(
  user: User,
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorRoles: readonly string[],
  docItem: FirmDocumentDoc,
): Promise<string> {
  if (!hasPermission(actorRoles, 'documents.ocr.run')) {
    throw new Error('نقش کاربری شما مجوز اجرای استخراج متن هوشمند (OCR) را ندارد.');
  }
  if (!docItem.currentVersionId) {
    throw new Error('هنوز هیچ فایلی برای این سند بارگذاری نشده است.');
  }

  const staffAccessUids = buildStaffAccessUids(firm, memberships, user.uid);
  const docRef = doc(db, 'firms', firm.firmId, 'documents', docItem.docId);

  const processingBatch = writeBatch(db);
  processingBatch.update(docRef, {
    ocrStatus: 'PROCESSING',
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  await processingBatch.commit();

  try {
    const { version, base64Data } = await fetchVersionPayload(
      firm.firmId,
      docItem.docId,
      docItem.currentVersionId,
    );
    const idToken = await user.getIdToken();

    const response = await fetch('/api/v1/ocr/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        firmId: firm.firmId,
        docId: docItem.docId,
        fileName: version.fileName,
        mimeType: version.mimeType,
        base64Data,
        docTitle: docItem.title,
      }),
    });

    const json = (await response.json()) as {
      modelName?: string;
      confidenceLevel?: 'HIGH' | 'MEDIUM' | 'LOW';
      summaryFa?: string;
      extractedText?: string;
      detectedDates?: string[];
      detectedParties?: string[];
      error?: { message?: string };
    };

    if (!response.ok || !json.extractedText) {
      throw new Error(json.error?.message ?? `خطای سرویس استخراج متن (${response.status})`);
    }

    const ocrId = generateId('ocr');
    const auditId = generateId('aud');
    const extractedText = json.extractedText.slice(0, 300_000);
    const summaryFa = (json.summaryFa ?? '').slice(0, 1200);
    const preview = extractedText.slice(0, 1800);

    const completeBatch = writeBatch(db);
    completeBatch.set(doc(db, 'firms', firm.firmId, 'documents', docItem.docId, 'ocrRecords', ocrId), {
      ocrId,
      docId: docItem.docId,
      versionId: version.versionId,
      versionNumber: version.versionNumber,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      modelName: json.modelName ?? 'gemini-4-hydrogen',
      confidenceLevel: json.confidenceLevel ?? 'MEDIUM',
      summaryFa,
      extractedText,
      detectedDates: json.detectedDates ?? [],
      detectedParties: json.detectedParties ?? [],
      staffAccessUids,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
    });
    completeBatch.update(docRef, {
      ocrStatus: 'COMPLETED',
      ocrSummary: summaryFa,
      extractedTextPreview: preview,
      staffAccessUids,
      updatedAt: serverTimestamp(),
    });
    completeBatch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
      logId: auditId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      actorUid: user.uid,
      action: 'DOCUMENT_OCR_COMPLETED',
      resourceType: 'DOCUMENT_OCR',
      resourceId: ocrId,
      outcome: 'SUCCESS',
      summary: `استخراج متن هوشمند (OCR) برای نسخه ${version.versionNumber} سند «${docItem.title}»`,
      createdAt: serverTimestamp(),
    });

    await completeBatch.commit();
    return ocrId;
  } catch (err) {
    try {
      const failBatch = writeBatch(db);
      failBatch.update(docRef, {
        ocrStatus: 'FAILED',
        staffAccessUids,
        updatedAt: serverTimestamp(),
      });
      await failBatch.commit();
    } catch {
      // Ignore secondary failure update if network lost
    }
    throw err;
  }
}
