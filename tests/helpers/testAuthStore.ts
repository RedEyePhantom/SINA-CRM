import type { DecodedIdToken } from 'firebase-admin/auth';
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
  TrustedUserFirmLinkRecord,
  TrustedUserRecord,
} from '../../src/server/lib/serverAuthorization.ts';
import type { SystemRole } from '../../src/shared/auth/roles.ts';

export interface InMemoryAuthStoreSeed {
  users?: TrustedUserRecord[];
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
