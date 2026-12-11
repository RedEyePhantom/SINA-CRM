import type { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };
import type { AiSourceCategory } from '../../shared/ai/aiTypes.ts';
import {
  hasPermission,
  isStaffRoleList,
  SYSTEM_ROLES,
  type PermissionCode,
  type SystemRole,
} from '../../shared/auth/roles.ts';
import type { CurrencyUnit } from '../../shared/localization/currency.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';

const SAFE_RESOURCE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const FIRESTORE_REST_TIMEOUT_MS = 6_000;

export function isValidResourceId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_RESOURCE_ID_RE.test(value);
}

export type StoreLookupResult<T> =
  | { status: 'FOUND'; data: T }
  | { status: 'NOT_FOUND' }
  | { status: 'PERMISSION_DENIED' }
  | { status: 'UNAVAILABLE' };

export interface TrustedUserRecord {
  uid: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | string;
}

export interface TrustedSystemAdminRecord {
  uid: string;
  role: 'PLATFORM_SUPER_ADMIN';
  active: boolean;
}

export interface TrustedFirmRecord {
  firmId: string;
  ownerUid: string;
  status: 'ACTIVE' | 'SUSPENDED';
  currencyUnit: CurrencyUnit;
}

export interface TrustedMembershipRecord {
  uid: string;
  firmId: string;
  firmOwnerUid: string;
  roles: SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' | 'INVITED';
}

export interface TrustedUserFirmLinkRecord {
  uid: string;
  firmId: string;
  roles: SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' | 'INVITED';
}

export interface TrustedAiPolicyRecord {
  policyId: 'default';
  firmId: string;
  firmOwnerUid: string;
  aiEnabled: boolean;
  allowPrivateFirmContext: boolean;
  allowOfficialLegalSources: boolean;
  allowInternetSources: boolean;
}

export interface TrustedMatterRecord {
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  status?: string;
  clientPortalVisible?: boolean;
  linkedClientPortalUid?: string;
}

export interface TrustedDocumentRecord {
  docId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  clientVisible?: boolean;
  linkedClientPortalUid?: string;
}

export interface TrustedKnowledgeSourceRecord {
  sourceId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  isActive?: boolean;
}

export interface TrustedAiDraftRecord {
  draftId: string;
  firmId: string;
  firmOwnerUid: string;
  status: string;
  matterId?: string;
}

export interface TrustedInvoiceRecord {
  invoiceId: string;
  firmId: string;
  firmOwnerUid: string;
  status: string;
  currencyUnit: CurrencyUnit;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
}

export interface TrustedInstallmentRecord {
  installmentId: string;
  invoiceId: string;
  firmId: string;
  firmOwnerUid: string;
  status: string;
  currencyUnit: CurrencyUnit;
  amount: number;
  paidAmount: number;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
}

export interface TrustedAuthorizationStore {
  getUser(rawToken: string, uid: string): Promise<StoreLookupResult<TrustedUserRecord>>;
  getSystemAdmin(
    rawToken: string,
    uid: string,
  ): Promise<StoreLookupResult<TrustedSystemAdminRecord>>;
  getFirm(rawToken: string, firmId: string): Promise<StoreLookupResult<TrustedFirmRecord>>;
  getFirmMembership(
    rawToken: string,
    firmId: string,
    uid: string,
  ): Promise<StoreLookupResult<TrustedMembershipRecord>>;
  getUserFirmLink(
    rawToken: string,
    uid: string,
    firmId: string,
  ): Promise<StoreLookupResult<TrustedUserFirmLinkRecord>>;
  getAiPolicy(rawToken: string, firmId: string): Promise<StoreLookupResult<TrustedAiPolicyRecord>>;
  getMatter(
    rawToken: string,
    firmId: string,
    matterId: string,
  ): Promise<StoreLookupResult<TrustedMatterRecord>>;
  getDocument(
    rawToken: string,
    firmId: string,
    docId: string,
  ): Promise<StoreLookupResult<TrustedDocumentRecord>>;
  getKnowledgeSource(
    rawToken: string,
    firmId: string,
    sourceId: string,
  ): Promise<StoreLookupResult<TrustedKnowledgeSourceRecord>>;
  getAiDraft(
    rawToken: string,
    firmId: string,
    draftId: string,
  ): Promise<StoreLookupResult<TrustedAiDraftRecord>>;
  getInvoice(
    rawToken: string,
    firmId: string,
    invoiceId: string,
  ): Promise<StoreLookupResult<TrustedInvoiceRecord>>;
  getInstallment(
    rawToken: string,
    firmId: string,
    installmentId: string,
  ): Promise<StoreLookupResult<TrustedInstallmentRecord>>;
}

type FirestoreRestValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export function decodeFirestoreValue(value: FirestoreRestValue | undefined): unknown {
  if (!value || typeof value !== 'object') return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) {
    const parsed = Number(value.integerValue);
    return Number.isSafeInteger(parsed) ? parsed : 0;
  }
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) {
    return Array.isArray(value.arrayValue.values)
      ? value.arrayValue.values.map((entry) => decodeFirestoreValue(entry))
      : [];
  }
  if ('mapValue' in value) {
    return decodeFirestoreFields(value.mapValue.fields ?? {});
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreRestValue>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(val);
  }
  return out;
}

function normalizeSystemRoles(rawRoles: unknown): SystemRole[] {
  if (!Array.isArray(rawRoles)) return [];
  const allowed = new Set<string>(SYSTEM_ROLES);
  const valid: SystemRole[] = [];
  for (const item of rawRoles) {
    if (typeof item === 'string' && allowed.has(item) && !valid.includes(item as SystemRole)) {
      valid.push(item as SystemRole);
    }
  }
  return valid;
}

function asNonEmptyString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

function asSafeInt(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isSafeInteger(val) ? val : undefined;
}

export interface FirestoreRestStoreOptions {
  projectId?: string;
  databaseId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createFirestoreRestAuthorizationStore(
  options: FirestoreRestStoreOptions = {},
): TrustedAuthorizationStore {
  const projectId = options.projectId ?? firebaseConfig.projectId;
  const databaseId = options.databaseId ?? firebaseConfig.firestoreDatabaseId;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? FIRESTORE_REST_TIMEOUT_MS;

  async function fetchDocument<T>(
    rawToken: string,
    segments: readonly string[],
    mapper: (raw: Record<string, unknown>) => T | null,
  ): Promise<StoreLookupResult<T>> {
    if (!rawToken || segments.some((s) => !isValidResourceId(s))) {
      return { status: 'PERMISSION_DENIED' };
    }

    const encodedPath = segments.map((s) => encodeURIComponent(s)).join('/');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/${encodeURIComponent(databaseId)}/documents/${encodedPath}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (response.status === 404) {
        return { status: 'NOT_FOUND' };
      }
      if (!response.ok) {
        return { status: 'UNAVAILABLE' };
      }

      const payload = (await response.json().catch(() => null)) as {
        fields?: Record<string, FirestoreRestValue>;
      } | null;
      if (!payload || !payload.fields || typeof payload.fields !== 'object') {
        return { status: 'NOT_FOUND' };
      }

      const decoded = decodeFirestoreFields(payload.fields);
      const mapped = mapper(decoded);
      if (!mapped) {
        return { status: 'PERMISSION_DENIED' };
      }
      return { status: 'FOUND', data: mapped };
    } catch {
      return { status: 'UNAVAILABLE' };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getUser(rawToken, uid) {
      return fetchDocument(rawToken, ['users', uid], (d) => {
        const docUid = asNonEmptyString(d.uid);
        const status = asNonEmptyString(d.accountStatus);
        if (!docUid || !status) return null;
        return { uid: docUid, accountStatus: status };
      });
    },

    getSystemAdmin(rawToken, uid) {
      return fetchDocument(rawToken, ['systemAdmins', uid], (d) => {
        const docUid = asNonEmptyString(d.uid);
        const role = d.role === 'PLATFORM_SUPER_ADMIN' ? d.role : null;
        const active = typeof d.active === 'boolean' ? d.active : null;
        if (!docUid || !role || active === null) return null;
        return { uid: docUid, role, active };
      });
    },

    getFirm(rawToken, firmId) {
      return fetchDocument(rawToken, ['firms', firmId], (d) => {
        const id = asNonEmptyString(d.firmId);
        const ownerUid = asNonEmptyString(d.ownerUid);
        const status = d.status === 'ACTIVE' || d.status === 'SUSPENDED' ? d.status : null;
        const currencyUnit = d.currencyUnit === 'IRR' || d.currencyUnit === 'IRT' ? d.currencyUnit : null;
        if (!id || !ownerUid || !status || !currencyUnit) return null;
        return { firmId: id, ownerUid, status, currencyUnit };
      });
    },

    getFirmMembership(rawToken, firmId, uid) {
      return fetchDocument(rawToken, ['firms', firmId, 'memberships', uid], (d) => {
        const docUid = asNonEmptyString(d.uid);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        const roles = normalizeSystemRoles(d.roles);
        const status =
          d.status === 'ACTIVE' ||
          d.status === 'SUSPENDED' ||
          d.status === 'REVOKED' ||
          d.status === 'INVITED'
            ? d.status
            : null;
        if (!docUid || !docFirmId || !firmOwnerUid || roles.length === 0 || !status) {
          return null;
        }
        return { uid: docUid, firmId: docFirmId, firmOwnerUid, roles, status };
      });
    },

    getUserFirmLink(rawToken, uid, firmId) {
      return fetchDocument(rawToken, ['users', uid, 'memberships', firmId], (d) => {
        const docUid = asNonEmptyString(d.uid);
        const docFirmId = asNonEmptyString(d.firmId);
        const roles = normalizeSystemRoles(d.roles);
        const status =
          d.status === 'ACTIVE' ||
          d.status === 'SUSPENDED' ||
          d.status === 'REVOKED' ||
          d.status === 'INVITED'
            ? d.status
            : null;
        if (!docUid || !docFirmId || roles.length === 0 || !status) {
          return null;
        }
        return { uid: docUid, firmId: docFirmId, roles, status };
      });
    },

    getAiPolicy(rawToken, firmId) {
      return fetchDocument(rawToken, ['firms', firmId, 'aiPolicies', 'default'], (d) => {
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        if (
          !docFirmId ||
          !firmOwnerUid ||
          typeof d.aiEnabled !== 'boolean' ||
          typeof d.allowPrivateFirmContext !== 'boolean' ||
          typeof d.allowOfficialLegalSources !== 'boolean' ||
          typeof d.allowInternetSources !== 'boolean'
        ) {
          return null;
        }
        return {
          policyId: 'default',
          firmId: docFirmId,
          firmOwnerUid,
          aiEnabled: d.aiEnabled,
          allowPrivateFirmContext: d.allowPrivateFirmContext,
          allowOfficialLegalSources: d.allowOfficialLegalSources,
          allowInternetSources: d.allowInternetSources,
        };
      });
    },

    getMatter(rawToken, firmId, matterId) {
      return fetchDocument(rawToken, ['firms', firmId, 'matters', matterId], (d) => {
        const docId = asNonEmptyString(d.matterId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        if (!docId || !docFirmId || !firmOwnerUid) return null;
        return {
          matterId: docId,
          firmId: docFirmId,
          firmOwnerUid,
          status: asNonEmptyString(d.status),
          clientPortalVisible: typeof d.clientPortalVisible === 'boolean' ? d.clientPortalVisible : undefined,
          linkedClientPortalUid: asNonEmptyString(d.linkedClientPortalUid),
        };
      });
    },

    getDocument(rawToken, firmId, docId) {
      return fetchDocument(rawToken, ['firms', firmId, 'documents', docId], (d) => {
        const id = asNonEmptyString(d.docId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        if (!id || !docFirmId || !firmOwnerUid) return null;
        return {
          docId: id,
          firmId: docFirmId,
          firmOwnerUid,
          matterId: asNonEmptyString(d.matterId),
          clientVisible: typeof d.clientVisible === 'boolean' ? d.clientVisible : undefined,
          linkedClientPortalUid: asNonEmptyString(d.linkedClientPortalUid),
        };
      });
    },

    getKnowledgeSource(rawToken, firmId, sourceId) {
      return fetchDocument(rawToken, ['firms', firmId, 'knowledgeSources', sourceId], (d) => {
        const id = asNonEmptyString(d.sourceId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        if (!id || !docFirmId || !firmOwnerUid) return null;
        return {
          sourceId: id,
          firmId: docFirmId,
          firmOwnerUid,
          matterId: asNonEmptyString(d.matterId),
          isActive: typeof d.isActive === 'boolean' ? d.isActive : undefined,
        };
      });
    },

    getAiDraft(rawToken, firmId, draftId) {
      return fetchDocument(rawToken, ['firms', firmId, 'aiDrafts', draftId], (d) => {
        const id = asNonEmptyString(d.draftId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        const status = asNonEmptyString(d.status);
        if (!id || !docFirmId || !firmOwnerUid || !status) return null;
        return {
          draftId: id,
          firmId: docFirmId,
          firmOwnerUid,
          status,
          matterId: asNonEmptyString(d.matterId),
        };
      });
    },

    getInvoice(rawToken, firmId, invoiceId) {
      return fetchDocument(rawToken, ['firms', firmId, 'invoices', invoiceId], (d) => {
        const id = asNonEmptyString(d.invoiceId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        const status = asNonEmptyString(d.status);
        const currencyUnit = d.currencyUnit === 'IRR' || d.currencyUnit === 'IRT' ? d.currencyUnit : null;
        const totalAmount = asSafeInt(d.totalAmount);
        const paidAmount = asSafeInt(d.paidAmount);
        const refundedAmount = asSafeInt(d.refundedAmount) ?? 0;
        if (
          !id ||
          !docFirmId ||
          !firmOwnerUid ||
          !status ||
          !currencyUnit ||
          totalAmount === undefined ||
          paidAmount === undefined
        ) {
          return null;
        }
        return {
          invoiceId: id,
          firmId: docFirmId,
          firmOwnerUid,
          status,
          currencyUnit,
          totalAmount,
          paidAmount,
          refundedAmount,
          clientVisible: Boolean(d.clientVisible),
          linkedClientPortalUid: asNonEmptyString(d.linkedClientPortalUid),
        };
      });
    },

    getInstallment(rawToken, firmId, installmentId) {
      return fetchDocument(rawToken, ['firms', firmId, 'installments', installmentId], (d) => {
        const id = asNonEmptyString(d.installmentId);
        const invoiceId = asNonEmptyString(d.invoiceId);
        const docFirmId = asNonEmptyString(d.firmId);
        const firmOwnerUid = asNonEmptyString(d.firmOwnerUid);
        const status = asNonEmptyString(d.status);
        const currencyUnit = d.currencyUnit === 'IRR' || d.currencyUnit === 'IRT' ? d.currencyUnit : null;
        const amount = asSafeInt(d.amount);
        const paidAmount = asSafeInt(d.paidAmount);
        if (
          !id ||
          !invoiceId ||
          !docFirmId ||
          !firmOwnerUid ||
          !status ||
          !currencyUnit ||
          amount === undefined ||
          paidAmount === undefined
        ) {
          return null;
        }
        return {
          installmentId: id,
          invoiceId,
          firmId: docFirmId,
          firmOwnerUid,
          status,
          currencyUnit,
          amount,
          paidAmount,
          clientVisible: Boolean(d.clientVisible),
          linkedClientPortalUid: asNonEmptyString(d.linkedClientPortalUid),
        };
      });
    },
  };
}

export interface AuthorizedFirmContext {
  uid: string;
  rawToken: string;
  user: TrustedUserRecord;
  firm: TrustedFirmRecord;
  membership: TrustedMembershipRecord;
  roles: SystemRole[];
  isFirmOwner: boolean;
  isStaff: boolean;
}

export interface AuthorizedSystemAdminContext {
  uid: string;
  rawToken: string;
  user: TrustedUserRecord;
  source: 'SYSTEM_ADMIN_DOC' | 'TOKEN_CLAIM';
}

export async function authorizeSystemAdminOperation(params: {
  store: TrustedAuthorizationStore;
  authUser: DecodedIdToken | undefined;
  rawToken: string | undefined;
}): Promise<AuthorizedSystemAdminContext> {
  const uid = params.authUser?.uid?.trim();
  const rawToken = params.rawToken?.trim();
  if (!uid || !rawToken || !isValidResourceId(uid)) {
    throw new AppHttpError(
      401,
      'UNAUTHORIZED_INVALID_TOKEN',
      'هویت کاربر احرازشده معتبر نیست.',
    );
  }

  const userRes = await params.store.getUser(rawToken, uid);
  if (userRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس بررسی مجوزهای دسترسی موقتاً در دسترس نیست.',
    );
  }
  if (userRes.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(
      403,
      'USER_ACCESS_DENIED',
      'امکان راستی‌آزمایی حساب کاربری وجود ندارد.',
    );
  }
  if (userRes.status === 'NOT_FOUND') {
    throw new AppHttpError(
      403,
      'USER_ACCOUNT_NOT_FOUND',
      'پروفایل کاربری فعال برای این حساب در سامانه یافت نشد.',
    );
  }
  if (userRes.data.uid !== uid || userRes.data.accountStatus !== 'ACTIVE') {
    throw new AppHttpError(
      403,
      'USER_ACCOUNT_INACTIVE',
      'حساب کاربری شما غیرفعال یا مسدود شده است.',
    );
  }

  const hasPlatformAdminClaim = (params.authUser as Record<string, unknown>)?.platformAdmin === true;
  if (hasPlatformAdminClaim) {
    return {
      uid,
      rawToken,
      user: userRes.data,
      source: 'TOKEN_CLAIM',
    };
  }

  const adminRes = await params.store.getSystemAdmin(rawToken, uid);
  if (adminRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس بررسی مجوز مدیر ارشد سامانه موقتاً در دسترس نیست.',
    );
  }
  if (
    adminRes.status !== 'FOUND' ||
    adminRes.data.uid !== uid ||
    !adminRes.data.active ||
    adminRes.data.role !== 'PLATFORM_SUPER_ADMIN'
  ) {
    throw new AppHttpError(
      403,
      'PLATFORM_ADMIN_REQUIRED',
      'انجام این عملیات فقط برای مدیر ارشد مجاز سامانه امکان‌پذیر است.',
    );
  }

  return {
    uid,
    rawToken,
    user: userRes.data,
    source: 'SYSTEM_ADMIN_DOC',
  };
}

export interface AuthorizeFirmOperationParams {
  store: TrustedAuthorizationStore;
  authUser: DecodedIdToken | undefined;
  rawToken: string | undefined;
  firmId: string;
  requiredAnyPermissions: readonly PermissionCode[];
  requireStaff?: boolean;
}

export function assertFirmContextConsistency(req: Request, bodyFirmId: string): void {
  const headerFirmIdRaw = req.headers['x-firm-id'];
  const headerFirmId =
    typeof headerFirmIdRaw === 'string' && headerFirmIdRaw.trim().length > 0
      ? headerFirmIdRaw.trim()
      : undefined;
  const queryFirmId =
    typeof req.query?.firmId === 'string' && req.query.firmId.trim().length > 0
      ? req.query.firmId.trim()
      : undefined;

  if (headerFirmId && headerFirmId !== bodyFirmId) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'ناسازگاری شناسه موسسه در هدر و بدنه درخواست شناسایی و مسدود شد.',
    );
  }
  if (queryFirmId && queryFirmId !== bodyFirmId) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'ناسازگاری شناسه موسسه در مسیر و بدنه درخواست شناسایی و مسدود شد.',
    );
  }
}

export async function authorizeFirmOperation(
  params: AuthorizeFirmOperationParams,
): Promise<AuthorizedFirmContext> {
  const uid = params.authUser?.uid?.trim();
  const rawToken = params.rawToken?.trim();
  if (!uid || !rawToken || !isValidResourceId(uid)) {
    throw new AppHttpError(
      401,
      'UNAUTHORIZED_INVALID_TOKEN',
      'هویت کاربر احرازشده معتبر نیست.',
    );
  }

  if (!isValidResourceId(params.firmId)) {
    throw new AppHttpError(400, 'INVALID_FIRM_ID', 'شناسه موسسه حقوقی معتبر نیست.');
  }

  const userRes = await params.store.getUser(rawToken, uid);
  if (userRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس بررسی مجوزهای دسترسی موقتاً در دسترس نیست.',
    );
  }
  if (userRes.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(
      403,
      'USER_ACCESS_DENIED',
      'امکان راستی‌آزمایی حساب کاربری وجود ندارد.',
    );
  }
  if (userRes.status === 'NOT_FOUND') {
    throw new AppHttpError(
      403,
      'USER_ACCOUNT_NOT_FOUND',
      'پروفایل کاربری فعال برای این حساب در سامانه یافت نشد.',
    );
  }
  if (userRes.data.uid !== uid || userRes.data.accountStatus !== 'ACTIVE') {
    throw new AppHttpError(
      403,
      'USER_ACCOUNT_INACTIVE',
      'حساب کاربری شما غیرفعال یا مسدود شده است.',
    );
  }

  const membershipRes = await params.store.getFirmMembership(rawToken, params.firmId, uid);
  if (membershipRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس بررسی عضویت موسسه موقتاً در دسترس نیست.',
    );
  }

  if (membershipRes.status === 'NOT_FOUND' || membershipRes.status === 'PERMISSION_DENIED') {
    const linkRes = await params.store.getUserFirmLink(rawToken, uid, params.firmId);
    if (linkRes.status === 'FOUND' && linkRes.data.status !== 'ACTIVE') {
      throw new AppHttpError(
        403,
        'FIRM_MEMBERSHIP_INACTIVE',
        'عضویت شما در این موسسه حقوقی تعلیق یا لغو شده است.',
      );
    }
    throw new AppHttpError(
      403,
      'FIRM_MEMBERSHIP_REQUIRED',
      'شما عضو فعال موسسه حقوقی درخواستی نیستید.',
    );
  }

  const membership = membershipRes.data;
  if (membership.uid !== uid || membership.firmId !== params.firmId) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'تطابق شناسه عضو و موسسه در پایگاه داده معتبر نیست.',
    );
  }
  if (membership.status !== 'ACTIVE') {
    throw new AppHttpError(
      403,
      'FIRM_MEMBERSHIP_INACTIVE',
      'عضویت شما در این موسسه حقوقی فعال نیست.',
    );
  }

  const firmRes = await params.store.getFirm(rawToken, params.firmId);
  if (firmRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس اطلاعات موسسه حقوقی موقتاً در دسترس نیست.',
    );
  }
  if (firmRes.status === 'NOT_FOUND') {
    throw new AppHttpError(404, 'FIRM_NOT_FOUND', 'موسسه حقوقی درخواستی یافت نشد.');
  }
  if (firmRes.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(
      403,
      'FIRM_ACCESS_DENIED',
      'دسترسی به اطلاعات این موسسه حقوقی مجاز نیست.',
    );
  }

  const firm = firmRes.data;
  if (firm.firmId !== params.firmId || firm.ownerUid !== membership.firmOwnerUid) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'تعلق سازمانی عضویت با مالکیت موسسه مطابقت ندارد.',
    );
  }
  if (firm.status !== 'ACTIVE') {
    throw new AppHttpError(
      403,
      'FIRM_SUSPENDED',
      'وضعیت این موسسه حقوقی در حال حاضر غیرفعال است.',
    );
  }

  const isStaff = isStaffRoleList(membership.roles);
  const requireStaff = params.requireStaff ?? true;
  if (requireStaff && !isStaff) {
    throw new AppHttpError(
      403,
      'STAFF_ROLE_REQUIRED',
      'انجام این عملیات فقط برای اعضای کادر حقوقی موسسه مجاز است.',
    );
  }

  const authorized = params.requiredAnyPermissions.some((perm) =>
    hasPermission(membership.roles, perm),
  );
  if (!authorized) {
    throw new AppHttpError(
      403,
      'INSUFFICIENT_ROLE_PERMISSION',
      'نقش کاربری شما در این موسسه مجوز انجام این عملیات را ندارد.',
    );
  }

  return {
    uid,
    rawToken,
    user: userRes.data,
    firm,
    membership,
    roles: membership.roles,
    isFirmOwner: firm.ownerUid === uid || membership.roles.includes('FIRM_OWNER'),
    isStaff,
  };
}

function unwrapFirmResource<T extends { firmId: string; firmOwnerUid: string }>(
  result: StoreLookupResult<T>,
  firm: TrustedFirmRecord,
  notFoundMessage: string,
): T {
  if (result.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'امکان استعلام اطلاعات منبع از پایگاه داده وجود ندارد.',
    );
  }
  if (result.status === 'NOT_FOUND') {
    throw new AppHttpError(404, 'RESOURCE_NOT_FOUND', notFoundMessage);
  }
  if (result.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(
      403,
      'RESOURCE_ACCESS_DENIED',
      'شما مجوز دسترسی به این منبع را ندارید.',
    );
  }
  if (result.data.firmId !== firm.firmId || result.data.firmOwnerUid !== firm.ownerUid) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'منبع درخواستی متعلق به این موسسه حقوقی نیست.',
    );
  }
  return result.data;
}

export async function verifyAiFirmPolicyAndSources(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  enabledSources: readonly AiSourceCategory[],
): Promise<void> {
  const policyRes = await store.getAiPolicy(authCtx.rawToken, authCtx.firm.firmId);
  if (policyRes.status === 'UNAVAILABLE') {
    throw new AppHttpError(
      503,
      'AUTHORIZATION_BACKEND_UNAVAILABLE',
      'سرویس بررسی سیاست حاکمیتی هوش مصنوعی در دسترس نیست.',
    );
  }
  if (policyRes.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(
      403,
      'INSUFFICIENT_ROLE_PERMISSION',
      'دسترسی به سیاست‌های هوش مصنوعی این موسسه مجاز نیست.',
    );
  }
  if (policyRes.status === 'NOT_FOUND') {
    // Firm has not overridden default AI governance policy yet (aiEnabled=true by rule invariant)
    return;
  }

  const policy = policyRes.data;
  if (policy.firmId !== authCtx.firm.firmId || policy.firmOwnerUid !== authCtx.firm.ownerUid) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'سیاست هوش مصنوعی متعلق به این موسسه نیست.',
    );
  }
  if (!policy.aiEnabled) {
    throw new AppHttpError(
      403,
      'AI_DISABLED_BY_FIRM_POLICY',
      'ابزارهای هوش مصنوعی در تنظیمات حاکمیتی این موسسه غیرفعال شده‌اند.',
    );
  }

  for (const source of enabledSources) {
    if (source === 'PRIVATE_FIRM' && !policy.allowPrivateFirmContext) {
      throw new AppHttpError(
        403,
        'AI_SOURCE_DISABLED_BY_POLICY',
        'استفاده از اسناد و پرونده‌های داخلی در سیاست هوش مصنوعی موسسه غیرفعال است.',
      );
    }
    if (source === 'OFFICIAL_LEGAL' && !policy.allowOfficialLegalSources) {
      throw new AppHttpError(
        403,
        'AI_SOURCE_DISABLED_BY_POLICY',
        'استفاده از منابع قوانین رسمی در سیاست هوش مصنوعی موسسه غیرفعال است.',
      );
    }
    if (source === 'INTERNET_RESEARCH' && !policy.allowInternetSources) {
      throw new AppHttpError(
        403,
        'AI_SOURCE_DISABLED_BY_POLICY',
        'استفاده از پژوهش عمومی اینترنتی در سیاست هوش مصنوعی موسسه غیرفعال است.',
      );
    }
  }
}

export async function verifyFirmMatterAccess(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  matterId: string,
): Promise<TrustedMatterRecord> {
  if (!isValidResourceId(matterId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه پرونده معتبر نیست.');
  }
  const res = await store.getMatter(authCtx.rawToken, authCtx.firm.firmId, matterId);
  return unwrapFirmResource(res, authCtx.firm, 'پرونده حقوقی درخواستی در این موسسه یافت نشد.');
}

export async function verifyFirmDocumentAccess(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  docId: string,
): Promise<TrustedDocumentRecord> {
  if (!isValidResourceId(docId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه سند معتبر نیست.');
  }
  const res = await store.getDocument(authCtx.rawToken, authCtx.firm.firmId, docId);
  return unwrapFirmResource(res, authCtx.firm, 'سند درخواستی در این موسسه یافت نشد.');
}

export async function verifyFirmKnowledgeSourceAccess(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  sourceId: string,
): Promise<TrustedKnowledgeSourceRecord> {
  if (!isValidResourceId(sourceId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه منبع دانش معتبر نیست.');
  }
  const res = await store.getKnowledgeSource(authCtx.rawToken, authCtx.firm.firmId, sourceId);
  return unwrapFirmResource(res, authCtx.firm, 'منبع دانش درخواستی در این موسسه یافت نشد.');
}

export async function verifyFirmAiDraftAccess(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  draftId: string,
): Promise<TrustedAiDraftRecord> {
  if (!isValidResourceId(draftId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه پیش‌نویس معتبر نیست.');
  }
  const res = await store.getAiDraft(authCtx.rawToken, authCtx.firm.firmId, draftId);
  const draft = unwrapFirmResource(res, authCtx.firm, 'پیش‌نویس درخواستی در این موسسه یافت نشد.');
  if (draft.status === 'FINALIZED') {
    throw new AppHttpError(
      403,
      'DRAFT_FINALIZED_IMMUTABLE',
      'این پیش‌نویس نهایی‌شده است و امکان تولید یا بازنویسی روی آن وجود ندارد.',
    );
  }
  return draft;
}

export async function verifyFirmPaymentAuthorization(
  store: TrustedAuthorizationStore,
  authCtx: AuthorizedFirmContext,
  params: {
    invoiceId: string;
    installmentId?: string;
    amount: number;
    currencyUnit: CurrencyUnit;
  },
): Promise<{ invoice: TrustedInvoiceRecord; installment?: TrustedInstallmentRecord }> {
  if (!isValidResourceId(params.invoiceId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه صورتحساب معتبر نیست.');
  }

  const invRes = await store.getInvoice(authCtx.rawToken, authCtx.firm.firmId, params.invoiceId);
  const invoice = unwrapFirmResource(
    invRes,
    authCtx.firm,
    'صورتحساب درخواستی در این موسسه یافت نشد.',
  );

  const isFinanceManager = hasPermission(authCtx.roles, 'finance.manage');
  if (!isFinanceManager) {
    if (!invoice.clientVisible || invoice.linkedClientPortalUid !== authCtx.uid) {
      throw new AppHttpError(
        403,
        'RESOURCE_OWNERSHIP_DENIED',
        'این صورتحساب به حساب پورتال شما تعلق ندارد.',
      );
    }
  }

  if (invoice.currencyUnit !== authCtx.firm.currencyUnit || params.currencyUnit !== invoice.currencyUnit) {
    throw new AppHttpError(
      400,
      'CURRENCY_MISMATCH',
      'واحد پولی پرداخت با واحد رسمی صورتحساب و موسسه مطابقت ندارد.',
    );
  }

  if (!['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(invoice.status)) {
    throw new AppHttpError(
      400,
      'INVOICE_NOT_PAYABLE',
      'وضعیت فعلی صورتحساب امکان ثبت پرداخت جدید را ندارد.',
    );
  }

  const remainingInvoiceBalance = Math.max(0, invoice.totalAmount - invoice.paidAmount);
  if (!Number.isSafeInteger(params.amount) || params.amount < 1 || params.amount > remainingInvoiceBalance) {
    throw new AppHttpError(
      400,
      'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
      'مبلغ پرداخت از مانده قابل پرداخت صورتحساب بیشتر یا نامعتبر است.',
    );
  }

  if (!params.installmentId) {
    return { invoice };
  }

  if (!isValidResourceId(params.installmentId)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه قسط معتبر نیست.');
  }

  const instRes = await store.getInstallment(
    authCtx.rawToken,
    authCtx.firm.firmId,
    params.installmentId,
  );
  const installment = unwrapFirmResource(
    instRes,
    authCtx.firm,
    'قسط درخواستی در این موسسه یافت نشد.',
  );

  if (installment.invoiceId !== invoice.invoiceId) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'قسط انتخاب‌شده متعلق به این صورتحساب نیست.',
    );
  }

  if (!isFinanceManager) {
    if (!installment.clientVisible || installment.linkedClientPortalUid !== authCtx.uid) {
      throw new AppHttpError(
        403,
        'RESOURCE_OWNERSHIP_DENIED',
        'دسترسی به این قسط برای حساب پورتال شما مجاز نیست.',
      );
    }
  }

  if (installment.currencyUnit !== invoice.currencyUnit) {
    throw new AppHttpError(
      400,
      'CURRENCY_MISMATCH',
      'واحد پولی قسط با صورتحساب مطابقت ندارد.',
    );
  }

  if (!['PENDING', 'OVERDUE'].includes(installment.status)) {
    throw new AppHttpError(
      400,
      'INSTALLMENT_NOT_PAYABLE',
      'وضعیت فعلی این قسط امکان پرداخت مجدد را ندارد.',
    );
  }

  const remainingInstallmentBalance = Math.max(0, installment.amount - installment.paidAmount);
  if (params.amount > remainingInstallmentBalance) {
    throw new AppHttpError(
      400,
      'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
      'مبلغ پرداخت از مانده این قسط بیشتر است.',
    );
  }

  return { invoice, installment };
}
