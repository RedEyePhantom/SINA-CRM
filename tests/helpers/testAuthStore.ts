import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type {
  ConsumePaymentSessionResult,
  CreatePaymentSessionResult,
  GetPaymentSessionResult,
  PaymentSessionRecord,
  PaymentSessionStore,
} from '../../src/server/lib/paymentGateway.ts';
import type {
  AccountLifecycleResult,
  RevocationCheckReason,
  RevokedTokenRecord,
  SessionRevocationStore,
  UserRevocationState,
} from '../../src/server/lib/sessionRevocation.ts';
import {
  AccountLifecycleTargetNotFoundError,
  resolveTokenIssuedAtSec,
  SessionRevocationStoreUnavailableError,
} from '../../src/server/lib/sessionRevocation.ts';
import type {
  StoreLookupResult,
  TrustedAiDraftRecord,
  TrustedAiPolicyRecord,
  TrustedAuthorizationStore,
  TrustedDocumentRecord,
  TrustedFirmRecord,
  TrustedInstallmentRecord,
  TrustedInvoiceRecord,
  TrustedKnowledgeSourceRecord,
  TrustedMatterRecord,
  TrustedMembershipRecord,
  TrustedSystemAdminRecord,
  TrustedUserFirmLinkRecord,
  TrustedUserRecord,
} from '../../src/server/lib/serverAuthorization.ts';
import type { SystemRole } from '../../src/shared/auth/roles.ts';

export interface InMemoryAuthStoreSeed {
  users?: TrustedUserRecord[];
  systemAdmins?: TrustedSystemAdminRecord[];
  firms?: TrustedFirmRecord[];
  memberships?: TrustedMembershipRecord[];
  userFirmLinks?: TrustedUserFirmLinkRecord[];
  aiPolicies?: TrustedAiPolicyRecord[];
  matters?: TrustedMatterRecord[];
  documents?: TrustedDocumentRecord[];
  knowledgeSources?: TrustedKnowledgeSourceRecord[];
  aiDrafts?: TrustedAiDraftRecord[];
  invoices?: TrustedInvoiceRecord[];
  installments?: TrustedInstallmentRecord[];
}

export class InMemoryAuthorizationStore implements TrustedAuthorizationStore {
  public readonly users = new Map<string, TrustedUserRecord>();
  public readonly systemAdmins = new Map<string, TrustedSystemAdminRecord>();
  public readonly firms = new Map<string, TrustedFirmRecord>();
  public readonly memberships = new Map<string, TrustedMembershipRecord>();
  public readonly userFirmLinks = new Map<string, TrustedUserFirmLinkRecord>();
  public readonly aiPolicies = new Map<string, TrustedAiPolicyRecord>();
  public readonly matters = new Map<string, TrustedMatterRecord>();
  public readonly documents = new Map<string, TrustedDocumentRecord>();
  public readonly knowledgeSources = new Map<string, TrustedKnowledgeSourceRecord>();
  public readonly aiDrafts = new Map<string, TrustedAiDraftRecord>();
  public readonly invoices = new Map<string, TrustedInvoiceRecord>();
  public readonly installments = new Map<string, TrustedInstallmentRecord>();

  constructor(seed: InMemoryAuthStoreSeed = {}) {
    for (const u of seed.users ?? []) this.users.set(u.uid, u);
    for (const a of seed.systemAdmins ?? []) this.systemAdmins.set(a.uid, a);
    for (const f of seed.firms ?? []) this.firms.set(f.firmId, f);
    for (const m of seed.memberships ?? []) {
      this.memberships.set(`${m.firmId}:${m.uid}`, m);
      this.userFirmLinks.set(`${m.uid}:${m.firmId}`, {
        uid: m.uid,
        firmId: m.firmId,
        roles: m.roles,
        status: m.status,
      });
    }
    for (const l of seed.userFirmLinks ?? []) {
      this.userFirmLinks.set(`${l.uid}:${l.firmId}`, l);
    }
    for (const p of seed.aiPolicies ?? []) this.aiPolicies.set(p.firmId, p);
    for (const m of seed.matters ?? []) this.matters.set(`${m.firmId}:${m.matterId}`, m);
    for (const d of seed.documents ?? []) this.documents.set(`${d.firmId}:${d.docId}`, d);
    for (const s of seed.knowledgeSources ?? []) {
      this.knowledgeSources.set(`${s.firmId}:${s.sourceId}`, s);
    }
    for (const dr of seed.aiDrafts ?? []) this.aiDrafts.set(`${dr.firmId}:${dr.draftId}`, dr);
    for (const inv of seed.invoices ?? []) this.invoices.set(`${inv.firmId}:${inv.invoiceId}`, inv);
    for (const inst of seed.installments ?? []) {
      this.installments.set(`${inst.firmId}:${inst.installmentId}`, inst);
    }
  }

  private wrap<T>(val: T | undefined): StoreLookupResult<T> {
    return val ? { status: 'FOUND', data: val } : { status: 'NOT_FOUND' };
  }

  async getUser(_rawToken: string, uid: string): Promise<StoreLookupResult<TrustedUserRecord>> {
    return this.wrap(this.users.get(uid));
  }

  async getSystemAdmin(
    _rawToken: string,
    uid: string,
  ): Promise<StoreLookupResult<TrustedSystemAdminRecord>> {
    return this.wrap(this.systemAdmins.get(uid));
  }

  async getFirm(_rawToken: string, firmId: string): Promise<StoreLookupResult<TrustedFirmRecord>> {
    return this.wrap(this.firms.get(firmId));
  }

  async getFirmMembership(
    _rawToken: string,
    firmId: string,
    uid: string,
  ): Promise<StoreLookupResult<TrustedMembershipRecord>> {
    const rec = this.memberships.get(`${firmId}:${uid}`);
    if (!rec) return { status: 'NOT_FOUND' };
    if (rec.status !== 'ACTIVE') {
      // Mirrors firestore.rules where non-ACTIVE members fail get on firms/{firmId}/memberships/{uid}
      return { status: 'PERMISSION_DENIED' };
    }
    return { status: 'FOUND', data: rec };
  }

  async getUserFirmLink(
    _rawToken: string,
    uid: string,
    firmId: string,
  ): Promise<StoreLookupResult<TrustedUserFirmLinkRecord>> {
    return this.wrap(this.userFirmLinks.get(`${uid}:${firmId}`));
  }

  async getAiPolicy(
    _rawToken: string,
    firmId: string,
  ): Promise<StoreLookupResult<TrustedAiPolicyRecord>> {
    return this.wrap(this.aiPolicies.get(firmId));
  }

  async getMatter(
    _rawToken: string,
    firmId: string,
    matterId: string,
  ): Promise<StoreLookupResult<TrustedMatterRecord>> {
    return this.wrap(this.matters.get(`${firmId}:${matterId}`));
  }

  async getDocument(
    _rawToken: string,
    firmId: string,
    docId: string,
  ): Promise<StoreLookupResult<TrustedDocumentRecord>> {
    return this.wrap(this.documents.get(`${firmId}:${docId}`));
  }

  async getKnowledgeSource(
    _rawToken: string,
    firmId: string,
    sourceId: string,
  ): Promise<StoreLookupResult<TrustedKnowledgeSourceRecord>> {
    return this.wrap(this.knowledgeSources.get(`${firmId}:${sourceId}`));
  }

  async getAiDraft(
    _rawToken: string,
    firmId: string,
    draftId: string,
  ): Promise<StoreLookupResult<TrustedAiDraftRecord>> {
    return this.wrap(this.aiDrafts.get(`${firmId}:${draftId}`));
  }

  async getInvoice(
    _rawToken: string,
    firmId: string,
    invoiceId: string,
  ): Promise<StoreLookupResult<TrustedInvoiceRecord>> {
    return this.wrap(this.invoices.get(`${firmId}:${invoiceId}`));
  }

  async getInstallment(
    _rawToken: string,
    firmId: string,
    installmentId: string,
  ): Promise<StoreLookupResult<TrustedInstallmentRecord>> {
    return this.wrap(this.installments.get(`${firmId}:${installmentId}`));
  }
}

export function buildTestDecodedToken(
  uid: string,
  overrides: Partial<DecodedIdToken> = {},
): DecodedIdToken {
  return {
    aud: 'test-project',
    auth_time: 1700000000,
    exp: 1900000000,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: 1700000000,
    iss: 'https://securetoken.google.com/test-project',
    sub: uid,
    uid,
    email: `${uid}@example.com`,
    email_verified: true,
    ...overrides,
  };
}

export function createSimpleFirmAuthStore(params: {
  uid: string;
  firmId: string;
  roles: SystemRole[];
  firmOwnerUid?: string;
  invoiceId?: string;
  installmentIds?: string[];
  linkedClientPortalUid?: string;
}): InMemoryAuthorizationStore {
  const ownerUid = params.firmOwnerUid ?? params.uid;
  const store = new InMemoryAuthorizationStore({
    users: [{ uid: params.uid, accountStatus: 'ACTIVE' }],
    firms: [
      {
        firmId: params.firmId,
        ownerUid,
        status: 'ACTIVE',
        currencyUnit: 'IRT',
      },
    ],
    memberships: [
      {
        uid: params.uid,
        firmId: params.firmId,
        firmOwnerUid: ownerUid,
        roles: params.roles,
        status: 'ACTIVE',
      },
    ],
  });

  if (params.invoiceId) {
    store.invoices.set(`${params.firmId}:${params.invoiceId}`, {
      invoiceId: params.invoiceId,
      firmId: params.firmId,
      firmOwnerUid: ownerUid,
      status: 'ISSUED',
      currencyUnit: 'IRT',
      totalAmount: 10_000_000,
      paidAmount: 0,
      refundedAmount: 0,
      clientVisible: true,
      linkedClientPortalUid: params.linkedClientPortalUid ?? params.uid,
    });
  }

  for (const instId of params.installmentIds ?? []) {
    store.installments.set(`${params.firmId}:${instId}`, {
      installmentId: instId,
      invoiceId: params.invoiceId ?? 'inv_demo',
      firmId: params.firmId,
      firmOwnerUid: ownerUid,
      status: 'PENDING',
      currencyUnit: 'IRT',
      amount: 5_000_000,
      paidAmount: 0,
      clientVisible: true,
      linkedClientPortalUid: params.linkedClientPortalUid ?? params.uid,
    });
  }

  return store;
}

export interface InMemoryAtomicPaymentSessionStoreOptions {
  isPersistent?: boolean;
  unavailable?: boolean;
  yieldBeforeConsume?: boolean;
}

/**
 * Test-only atomic payment session store simulating a shared database
 * with transactional compare-and-set semantics across multiple app instances
 * and concurrent async requests.
 */
export class InMemoryAtomicPaymentSessionStore implements PaymentSessionStore {
  public readonly isPersistent: boolean;
  public unavailable: boolean;
  public readonly yieldBeforeConsume: boolean;
  public readonly sessions = new Map<string, PaymentSessionRecord>();
  public readonly deniedKeys = new Set<string>();

  constructor(options: InMemoryAtomicPaymentSessionStoreOptions = {}) {
    this.isPersistent = options.isPersistent ?? true;
    this.unavailable = options.unavailable ?? false;
    this.yieldBeforeConsume = options.yieldBeforeConsume ?? true;
  }

  private key(firmId: string, sessionId: string): string {
    return `${firmId}:${sessionId}`;
  }

  async createSession(
    rawToken: string,
    session: Omit<PaymentSessionRecord, 'outcome' | 'trackingRef' | 'consumedAtIso'>,
  ): Promise<CreatePaymentSessionResult> {
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }
    if (!rawToken.trim()) {
      return { status: 'PERMISSION_DENIED' };
    }
    const k = this.key(session.firmId, session.sessionId);
    if (this.deniedKeys.has(k)) {
      return { status: 'PERMISSION_DENIED' };
    }
    if (this.yieldBeforeConsume) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }
    if (this.sessions.has(k)) {
      return { status: 'ALREADY_EXISTS' };
    }
    const stored: PaymentSessionRecord = {
      ...session,
      status: 'PENDING',
    };
    this.sessions.set(k, stored);
    return { status: 'CREATED', session: { ...stored } };
  }

  async getSession(
    rawToken: string,
    firmId: string,
    sessionId: string,
  ): Promise<GetPaymentSessionResult> {
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }
    if (!rawToken.trim()) {
      return { status: 'PERMISSION_DENIED' };
    }
    const k = this.key(firmId, sessionId);
    if (this.deniedKeys.has(k)) {
      return { status: 'PERMISSION_DENIED' };
    }
    if (this.yieldBeforeConsume) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }
    const existing = this.sessions.get(k);
    if (!existing) {
      return { status: 'NOT_FOUND' };
    }
    return { status: 'FOUND', session: { ...existing } };
  }

  async consumeSessionAtomically(
    rawToken: string,
    params: {
      firmId: string;
      sessionId: string;
      uid: string;
      invoiceId: string;
      installmentId?: string;
      amount: number;
      currencyUnit: 'IRR' | 'IRT';
      nowMs: number;
      outcome: 'SUCCEED' | 'FAIL';
      trackingRef?: string;
    },
  ): Promise<ConsumePaymentSessionResult> {
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }
    if (!rawToken.trim()) {
      return { status: 'PERMISSION_DENIED' };
    }
    const k = this.key(params.firmId, params.sessionId);
    if (this.deniedKeys.has(k)) {
      return { status: 'PERMISSION_DENIED' };
    }

    // Yield BEFORE entering the atomic critical section so Promise.all racers
    // genuinely interleave after getSession() and collide here.
    if (this.yieldBeforeConsume) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      return { status: 'UNAVAILABLE' };
    }

    const existing = this.sessions.get(k);
    if (!existing) {
      return { status: 'NOT_FOUND' };
    }
    if (existing.status === 'CONSUMED') {
      return { status: 'ALREADY_CONSUMED' };
    }
    if (existing.status !== 'PENDING') {
      return { status: 'MISMATCH' };
    }
    if (
      existing.uid !== params.uid ||
      existing.firmId !== params.firmId ||
      existing.invoiceId !== params.invoiceId ||
      (existing.installmentId ?? undefined) !== (params.installmentId ?? undefined) ||
      existing.amount !== params.amount ||
      existing.currencyUnit !== params.currencyUnit
    ) {
      return { status: 'MISMATCH' };
    }
    if (params.nowMs > existing.expiresAtMs) {
      return { status: 'EXPIRED' };
    }

    const updated: PaymentSessionRecord = {
      ...existing,
      status: 'CONSUMED',
      outcome: params.outcome,
      ...(params.trackingRef ? { trackingRef: params.trackingRef } : {}),
      consumedAtIso: new Date(params.nowMs).toISOString(),
    };
    this.sessions.set(k, updated);
    return { status: 'CONSUMED', session: { ...updated } };
  }
}

export interface InMemoryPersistentSessionRevocationStoreOptions {
  isPersistent?: boolean;
  unavailable?: boolean;
  yieldBeforeMutate?: boolean;
  authorizationStore?: InMemoryAuthorizationStore;
}

/**
 * Test-only shared persistent session revocation store simulating atomic CAS
 * writes, monotonic cutoff timestamps, multi-instance consistency, and fail-closed errors.
 */
export class InMemoryPersistentSessionRevocationStore implements SessionRevocationStore {
  public readonly isPersistent: boolean;
  public unavailable: boolean;
  public readonly yieldBeforeMutate: boolean;
  public readonly authorizationStore?: InMemoryAuthorizationStore;
  public readonly revokedTokens = new Map<string, RevokedTokenRecord>();
  public readonly accountStates = new Map<string, UserRevocationState>();

  constructor(options: InMemoryPersistentSessionRevocationStoreOptions = {}) {
    this.isPersistent = options.isPersistent ?? true;
    this.unavailable = options.unavailable ?? false;
    this.yieldBeforeMutate = options.yieldBeforeMutate ?? true;
    this.authorizationStore = options.authorizationStore;
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  }

  async revokeToken(params: {
    rawToken: string;
    uid: string;
    expiresAtMs?: number;
  }): Promise<RevokedTokenRecord> {
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    const clean = params.rawToken.trim();
    if (!clean || !params.uid.trim()) {
      throw new SessionRevocationStoreUnavailableError();
    }
    if (this.yieldBeforeMutate) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    const tokenHash = this.hashToken(clean);
    const revocationId = `tok_${tokenHash.slice(0, 56)}`;
    const existing = this.revokedTokens.get(`${params.uid}:${revocationId}`);
    if (existing) {
      return { ...existing };
    }
    const safeExpMs = Math.max(
      Math.floor(params.expiresAtMs ?? Date.now() + 2 * 60 * 60 * 1000),
      Date.now() + 60_000,
    );
    const rec: RevokedTokenRecord = {
      revocationId,
      tokenHash,
      uid: params.uid,
      scope: 'SINGLE_SESSION',
      expiresAtMs: safeExpMs,
      expiresAtIso: new Date(safeExpMs).toISOString(),
    };
    this.revokedTokens.set(`${params.uid}:${revocationId}`, rec);
    return { ...rec };
  }

  async revokeAllForUid(params: {
    uid: string;
    rawToken: string;
    revokedAtSec?: number;
    accountSuspended?: boolean;
  }): Promise<UserRevocationState> {
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    if (this.yieldBeforeMutate) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    const prev = this.accountStates.get(params.uid);
    const requested = Math.max(0, Math.floor(params.revokedAtSec ?? Math.floor(Date.now() / 1000)));
    const next: UserRevocationState = {
      uid: params.uid,
      tokensValidAfterSec: Math.max(prev?.tokensValidAfterSec ?? 0, requested),
      sessionVersion: (prev?.sessionVersion ?? 0) + 1,
      accountSuspended:
        params.accountSuspended !== undefined
          ? prev?.accountSuspended
            ? true
            : params.accountSuspended
          : Boolean(prev?.accountSuspended),
      updatedAtIso: new Date().toISOString(),
    };
    this.accountStates.set(params.uid, next);
    return { ...next };
  }

  async markAccountSuspended(params: {
    uid: string;
    rawToken: string;
    suspended: boolean;
    revokedAtSec?: number;
  }): Promise<UserRevocationState> {
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    if (this.yieldBeforeMutate) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    const prev = this.accountStates.get(params.uid);
    const requested = Math.max(0, Math.floor(params.revokedAtSec ?? Math.floor(Date.now() / 1000)));
    const next: UserRevocationState = {
      uid: params.uid,
      tokensValidAfterSec: Math.max(prev?.tokensValidAfterSec ?? 0, requested),
      sessionVersion: (prev?.sessionVersion ?? 0) + 1,
      accountSuspended: params.suspended,
      updatedAtIso: new Date().toISOString(),
    };
    this.accountStates.set(params.uid, next);
    return { ...next };
  }

  async setAccountLifecycleState(params: {
    targetUid: string;
    actorRawToken: string;
    accountStatus: 'ACTIVE' | 'SUSPENDED';
    revokedAtSec?: number;
  }): Promise<AccountLifecycleResult> {
    if (this.unavailable || !params.actorRawToken.trim()) {
      throw new SessionRevocationStoreUnavailableError();
    }
    if (this.yieldBeforeMutate) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }

    if (this.authorizationStore) {
      const existingUser = this.authorizationStore.users.get(params.targetUid);
      if (!existingUser) {
        throw new AccountLifecycleTargetNotFoundError();
      }
      this.authorizationStore.users.set(params.targetUid, {
        ...existingUser,
        accountStatus: params.accountStatus,
      });
    }

    const prev = this.accountStates.get(params.targetUid);
    const requested = Math.max(0, Math.floor(params.revokedAtSec ?? Math.floor(Date.now() / 1000)));
    const nextCutoff = Math.max(prev?.tokensValidAfterSec ?? 0, requested);
    const nextVersion = (prev?.sessionVersion ?? 0) + 1;
    const accountSuspended = params.accountStatus === 'SUSPENDED';
    const updatedAtIso = new Date().toISOString();

    this.accountStates.set(params.targetUid, {
      uid: params.targetUid,
      tokensValidAfterSec: nextCutoff,
      sessionVersion: nextVersion,
      accountSuspended,
      updatedAtIso,
    });

    return {
      uid: params.targetUid,
      accountStatus: params.accountStatus,
      accountSuspended,
      tokensValidAfterSec: nextCutoff,
      sessionVersion: nextVersion,
      updatedAtIso,
    };
  }

  async inspectRevocationReason(
    rawToken: string,
    decoded: DecodedIdToken,
  ): Promise<RevocationCheckReason> {
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    if (this.yieldBeforeMutate) {
      await Promise.resolve();
    }
    if (this.unavailable) {
      throw new SessionRevocationStoreUnavailableError();
    }
    const tokenHash = this.hashToken(rawToken);
    const tokDoc = this.revokedTokens.get(`${decoded.uid}:tok_${tokenHash.slice(0, 56)}`);
    if (tokDoc && tokDoc.expiresAtMs > Date.now()) {
      return 'SINGLE_SESSION_REVOKED';
    }
    const state = this.accountStates.get(decoded.uid);
    if (state) {
      if (state.accountSuspended) {
        return 'ACCOUNT_SUSPENDED';
      }
      if (resolveTokenIssuedAtSec(decoded) <= state.tokensValidAfterSec) {
        return 'ALL_SESSIONS_REVOKED';
      }
    }
    return 'ACTIVE';
  }

  async isRevoked(rawToken: string, decoded: DecodedIdToken): Promise<boolean> {
    return (await this.inspectRevocationReason(rawToken, decoded)) !== 'ACTIVE';
  }
}
