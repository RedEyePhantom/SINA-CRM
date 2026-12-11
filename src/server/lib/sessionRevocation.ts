import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  createFirestoreRestClient,
  encodeFirestoreFields,
  isValidResourceId,
  parseValidIsoTimestamp,
} from './firestoreRestClient.ts';

const DEFAULT_MAX_TX_RETRIES = 6;
const DEFAULT_SINGLE_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

export type SessionRevocationScope = 'SINGLE_SESSION' | 'ALL_SESSIONS';

export type RevocationCheckReason =
  | 'ACTIVE'
  | 'SINGLE_SESSION_REVOKED'
  | 'ALL_SESSIONS_REVOKED'
  | 'ACCOUNT_SUSPENDED';

export interface UserRevocationState {
  uid: string;
  tokensValidAfterSec: number;
  sessionVersion: number;
  accountSuspended: boolean;
  updatedAtIso?: string;
}

export interface RevokedTokenRecord {
  revocationId: string;
  tokenHash: string;
  uid: string;
  scope: 'SINGLE_SESSION';
  expiresAtMs: number;
  expiresAtIso: string;
}

export interface AccountLifecycleResult {
  uid: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  accountSuspended: boolean;
  tokensValidAfterSec: number;
  sessionVersion: number;
  updatedAtIso?: string;
}

export class SessionRevocationStoreUnavailableError extends Error {
  public readonly code = 'SESSION_REVOCATION_STORE_UNAVAILABLE';

  constructor(
    message = 'ذخیره‌ساز پایدار وضعیت ابطال نشست‌ها در دسترس نیست. دسترسی به صورت ایمن مسدود شد.',
  ) {
    super(message);
    this.name = 'SessionRevocationStoreUnavailableError';
  }
}

export class AccountLifecycleTargetNotFoundError extends Error {
  public readonly code = 'USER_NOT_FOUND';

  constructor(message = 'حساب کاربری هدف در سامانه یافت نشد.') {
    super(message);
    this.name = 'AccountLifecycleTargetNotFoundError';
  }
}

export class AccountLifecyclePermissionDeniedError extends Error {
  public readonly code = 'PLATFORM_ADMIN_REQUIRED';

  constructor(message = 'مجوز تغییر وضعیت چرخه عمر این حساب کاربری تایید نشد.') {
    super(message);
    this.name = 'AccountLifecyclePermissionDeniedError';
  }
}

export interface SessionRevocationStore {
  readonly isPersistent: boolean;
  revokeToken(params: {
    rawToken: string;
    uid: string;
    expiresAtMs?: number;
  }): Promise<RevokedTokenRecord>;
  revokeAllForUid(params: {
    uid: string;
    rawToken: string;
    revokedAtSec?: number;
    accountSuspended?: boolean;
  }): Promise<UserRevocationState>;
  markAccountSuspended(params: {
    uid: string;
    rawToken: string;
    suspended: boolean;
    revokedAtSec?: number;
  }): Promise<UserRevocationState>;
  setAccountLifecycleState(params: {
    targetUid: string;
    actorRawToken: string;
    accountStatus: 'ACTIVE' | 'SUSPENDED';
    revokedAtSec?: number;
  }): Promise<AccountLifecycleResult>;
  inspectRevocationReason(
    rawToken: string,
    decoded: DecodedIdToken,
  ): Promise<RevocationCheckReason>;
  isRevoked(rawToken: string, decoded: DecodedIdToken): Promise<boolean>;
}

export interface FirestoreSessionRevocationStoreOptions {
  projectId?: string;
  databaseId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxTxRetries?: number;
}

export function hashBearerToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function buildRevokedTokenDocId(rawToken: string): string {
  return `tok_${hashBearerToken(rawToken).slice(0, 56)}`;
}

export function resolveTokenIssuedAtSec(decoded: DecodedIdToken): number {
  if (typeof decoded.iat === 'number' && Number.isFinite(decoded.iat) && decoded.iat >= 0) {
    return decoded.iat;
  }
  if (typeof decoded.auth_time === 'number' && Number.isFinite(decoded.auth_time) && decoded.auth_time >= 0) {
    return decoded.auth_time;
  }
  return 0;
}

const ACCOUNT_STATE_ALLOWED_KEYS = new Set([
  'revocationId',
  'uid',
  'scope',
  'tokensValidAfterSec',
  'sessionVersion',
  'accountSuspended',
  'revokedAt',
  'updatedAt',
]);

const SINGLE_SESSION_ALLOWED_KEYS = new Set([
  'revocationId',
  'uid',
  'scope',
  'tokenHash',
  'expiresAtMs',
  'expiresAtIso',
  'revokedAt',
  'updatedAt',
]);


function parseRevokedTokenRecord(
  decoded: Record<string, unknown>,
  expectedUid: string,
  expectedHash: string,
): RevokedTokenRecord | null {
  for (const key of Object.keys(decoded)) {
    if (!SINGLE_SESSION_ALLOWED_KEYS.has(key)) {
      return null;
    }
  }

  const revocationId =
    typeof decoded.revocationId === 'string' ? decoded.revocationId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const scope = decoded.scope === 'SINGLE_SESSION' ? decoded.scope : null;
  const tokenHash = typeof decoded.tokenHash === 'string' ? decoded.tokenHash.trim() : '';
  const expiresAtMs =
    typeof decoded.expiresAtMs === 'number' && Number.isSafeInteger(decoded.expiresAtMs)
      ? decoded.expiresAtMs
      : -1;
  const expiresAtIso = parseValidIsoTimestamp(decoded.expiresAtIso);
  const revokedAt = parseValidIsoTimestamp(decoded.revokedAt);
  const updatedAt = parseValidIsoTimestamp(decoded.updatedAt);

  if (
    !isValidResourceId(revocationId) ||
    !/^tok_[a-f0-9]{56}$/.test(revocationId) ||
    uid !== expectedUid ||
    scope !== 'SINGLE_SESSION' ||
    !/^[a-f0-9]{64}$/.test(tokenHash) ||
    tokenHash !== expectedHash ||
    expiresAtMs < 1 ||
    !expiresAtIso ||
    !revokedAt ||
    !updatedAt
  ) {
    return null;
  }

  return {
    revocationId,
    tokenHash,
    uid,
    scope,
    expiresAtMs,
    expiresAtIso,
  };
}

export function parseAccountStateRecord(
  decoded: Record<string, unknown>,
  expectedUid: string,
): UserRevocationState | null {
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return null;
  }

  for (const key of Object.keys(decoded)) {
    if (!ACCOUNT_STATE_ALLOWED_KEYS.has(key)) {
      return null;
    }
  }

  const revocationId =
    typeof decoded.revocationId === 'string' ? decoded.revocationId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const scope =
    decoded.scope === 'ALL_SESSIONS' || decoded.scope === 'ACCOUNT_STATE' ? decoded.scope : null;

  if (
    revocationId !== 'account_state' ||
    uid !== expectedUid ||
    !scope ||
    typeof decoded.tokensValidAfterSec !== 'number' ||
    !Number.isSafeInteger(decoded.tokensValidAfterSec) ||
    decoded.tokensValidAfterSec < 0 ||
    typeof decoded.sessionVersion !== 'number' ||
    !Number.isSafeInteger(decoded.sessionVersion) ||
    decoded.sessionVersion < 1 ||
    typeof decoded.accountSuspended !== 'boolean'
  ) {
    return null;
  }

  const revokedAtIso = parseValidIsoTimestamp(decoded.revokedAt);
  const updatedAtIso = parseValidIsoTimestamp(decoded.updatedAt);
  if (!revokedAtIso || !updatedAtIso) {
    return null;
  }

  return {
    uid,
    tokensValidAfterSec: decoded.tokensValidAfterSec,
    sessionVersion: decoded.sessionVersion,
    accountSuspended: decoded.accountSuspended,
    updatedAtIso,
  };
}

export function createFirestoreSessionRevocationStore(
  options: FirestoreSessionRevocationStoreOptions = {},
): SessionRevocationStore {
  const maxTxRetries = Math.max(1, options.maxTxRetries ?? DEFAULT_MAX_TX_RETRIES);
  const restClient = createFirestoreRestClient({
    projectId: options.projectId,
    databaseId: options.databaseId,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxTxRetries,
  });

  function buildDocName(uid: string, revocationId: string): string {
    return restClient.buildDocName(['users', uid, 'revocations', revocationId]);
  }

  function buildUserDocName(uid: string): string {
    return restClient.buildDocName(['users', uid]);
  }

  async function readRevocationDocument(
    rawToken: string,
    uid: string,
    revocationId: string,
    transaction?: string,
  ): Promise<
    | { status: 'FOUND'; fields: Record<string, unknown>; updateTime?: string }
    | { status: 'NOT_FOUND' | 'UNAVAILABLE' }
  > {
    const res = await restClient.readRawDocument(
      rawToken,
      ['users', uid, 'revocations', revocationId],
      transaction,
    );
    if (res.status === 'FOUND') {
      return { status: 'FOUND', fields: res.data, updateTime: res.updateTime };
    }
    if (res.status === 'NOT_FOUND') {
      return { status: 'NOT_FOUND' };
    }
    // Fail closed on PERMISSION_DENIED, INVALID_DATA, or UNAVAILABLE for runtime session revocation checks
    return { status: 'UNAVAILABLE' };
  }

  async function mutateAccountStateAtomically(params: {
    uid: string;
    rawToken: string;
    revokedAtSec: number;
    scope: 'ALL_SESSIONS' | 'ACCOUNT_STATE';
    explicitSuspended?: boolean;
  }): Promise<UserRevocationState> {
    const cleanToken = params.rawToken.trim();
    if (
      !cleanToken ||
      !isValidResourceId(params.uid) ||
      !Number.isFinite(params.revokedAtSec) ||
      params.revokedAtSec < 0
    ) {
      throw new SessionRevocationStoreUnavailableError();
    }

    const txRes = await restClient.runReadWriteTransaction<UserRevocationState>(
      cleanToken,
      async (tx) => {
        const txRead = await tx.readRawDocument(['users', params.uid, 'revocations', 'account_state']);
        if (
          txRead.status === 'UNAVAILABLE' ||
          txRead.status === 'PERMISSION_DENIED' ||
          txRead.status === 'INVALID_DATA'
        ) {
          throw new SessionRevocationStoreUnavailableError();
        }

        let existingState: UserRevocationState | null = null;
        let existingUpdateTime: string | undefined;
        if (txRead.status === 'FOUND') {
          existingState = parseAccountStateRecord(txRead.data, params.uid);
          if (!existingState || !txRead.updateTime) {
            throw new SessionRevocationStoreUnavailableError();
          }
          existingUpdateTime = txRead.updateTime;
        }

        const prevCutoff = existingState?.tokensValidAfterSec ?? 0;
        const requestedCutoff = Math.floor(params.revokedAtSec);
        const nextCutoff = Math.max(prevCutoff, requestedCutoff);
        const nextVersion = (existingState?.sessionVersion ?? 0) + 1;
        const nextSuspended =
          params.scope === 'ACCOUNT_STATE' && typeof params.explicitSuspended === 'boolean'
            ? params.explicitSuspended
            : typeof params.explicitSuspended === 'boolean'
              ? existingState?.accountSuspended
                ? true
                : params.explicitSuspended
              : Boolean(existingState?.accountSuspended);

        const fields = encodeFirestoreFields({
          revocationId: 'account_state',
          uid: params.uid,
          scope: params.scope,
          tokensValidAfterSec: nextCutoff,
          sessionVersion: nextVersion,
          accountSuspended: nextSuspended,
        });

        return {
          action: 'COMMIT',
          result: {
            uid: params.uid,
            tokensValidAfterSec: nextCutoff,
            sessionVersion: nextVersion,
            accountSuspended: nextSuspended,
          },
          writes: [
            {
              update: {
                name: buildDocName(params.uid, 'account_state'),
                fields,
              },
              updateTransforms: [
                { fieldPath: 'revokedAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: existingUpdateTime
                ? { updateTime: existingUpdateTime }
                : { exists: false },
            },
          ],
        };
      },
      { maxRetries: maxTxRetries, baseDelayMs: 3 },
    );

    if (txRes.status !== 'OK') {
      throw new SessionRevocationStoreUnavailableError();
    }
    return txRes.value;
  }

  async function setAccountLifecycleAtomically(params: {
    targetUid: string;
    actorRawToken: string;
    accountStatus: 'ACTIVE' | 'SUSPENDED';
    revokedAtSec: number;
  }): Promise<AccountLifecycleResult> {
    const cleanToken = params.actorRawToken.trim();
    if (
      !cleanToken ||
      !isValidResourceId(params.targetUid) ||
      !Number.isFinite(params.revokedAtSec) ||
      params.revokedAtSec < 0
    ) {
      throw new SessionRevocationStoreUnavailableError();
    }

    const txRes = await restClient.runReadWriteTransaction<AccountLifecycleResult>(
      cleanToken,
      async (tx) => {
        const [userRead, stateRead] = await Promise.all([
          tx.readRawDocument(['users', params.targetUid]),
          tx.readRawDocument(['users', params.targetUid, 'revocations', 'account_state']),
        ]);

        if (userRead.status === 'NOT_FOUND') {
          throw new AccountLifecycleTargetNotFoundError();
        }
        if (userRead.status === 'PERMISSION_DENIED' || stateRead.status === 'PERMISSION_DENIED') {
          throw new AccountLifecyclePermissionDeniedError();
        }
        if (userRead.status !== 'FOUND' || stateRead.status === 'UNAVAILABLE' || stateRead.status === 'INVALID_DATA') {
          throw new SessionRevocationStoreUnavailableError();
        }

        const targetDocUid =
          typeof userRead.data.uid === 'string' ? userRead.data.uid.trim() : '';
        if (targetDocUid !== params.targetUid || !userRead.updateTime) {
          throw new SessionRevocationStoreUnavailableError();
        }

        let existingState: UserRevocationState | null = null;
        let existingStateUpdateTime: string | undefined;
        if (stateRead.status === 'FOUND') {
          existingState = parseAccountStateRecord(stateRead.data, params.targetUid);
          if (!existingState || !stateRead.updateTime) {
            throw new SessionRevocationStoreUnavailableError();
          }
          existingStateUpdateTime = stateRead.updateTime;
        }

        const prevCutoff = existingState?.tokensValidAfterSec ?? 0;
        const requestedCutoff = Math.floor(params.revokedAtSec);
        const nextCutoff = Math.max(prevCutoff, requestedCutoff);
        const nextVersion = (existingState?.sessionVersion ?? 0) + 1;
        const nextSuspended = params.accountStatus === 'SUSPENDED';

        return {
          action: 'COMMIT',
          result: {
            uid: params.targetUid,
            accountStatus: params.accountStatus,
            accountSuspended: nextSuspended,
            tokensValidAfterSec: nextCutoff,
            sessionVersion: nextVersion,
            updatedAtIso: new Date().toISOString(),
          },
          writes: [
            {
              update: {
                name: buildUserDocName(params.targetUid),
                fields: encodeFirestoreFields({ accountStatus: params.accountStatus }),
              },
              updateMask: {
                fieldPaths: ['accountStatus'],
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { updateTime: userRead.updateTime },
            },
            {
              update: {
                name: buildDocName(params.targetUid, 'account_state'),
                fields: encodeFirestoreFields({
                  revocationId: 'account_state',
                  uid: params.targetUid,
                  scope: 'ACCOUNT_STATE',
                  tokensValidAfterSec: nextCutoff,
                  sessionVersion: nextVersion,
                  accountSuspended: nextSuspended,
                }),
              },
              updateTransforms: [
                { fieldPath: 'revokedAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: existingStateUpdateTime
                ? { updateTime: existingStateUpdateTime }
                : { exists: false },
            },
          ],
        };
      },
      { maxRetries: maxTxRetries, baseDelayMs: 3 },
    );

    if (txRes.status === 'OK') {
      return txRes.value;
    }
    if (txRes.status === 'PERMISSION_DENIED') {
      throw new AccountLifecyclePermissionDeniedError();
    }
    throw new SessionRevocationStoreUnavailableError();
  }

  return {
    isPersistent: true,

    async revokeToken({ rawToken, uid, expiresAtMs }): Promise<RevokedTokenRecord> {
      const cleanToken = rawToken.trim();
      if (!cleanToken || !isValidResourceId(uid)) {
        throw new SessionRevocationStoreUnavailableError();
      }

      const tokenHash = hashBearerToken(cleanToken);
      const revocationId = `tok_${tokenHash.slice(0, 56)}`;
      const safeExpMs = Math.max(
        Math.floor(expiresAtMs ?? Date.now() + DEFAULT_SINGLE_TOKEN_TTL_MS),
        Date.now() + 60_000,
      );
      const expiresAtIso = new Date(safeExpMs).toISOString();

      const commit = await restClient.commitWrites(cleanToken, [
        {
          update: {
            name: buildDocName(uid, revocationId),
            fields: encodeFirestoreFields({
              revocationId,
              uid,
              scope: 'SINGLE_SESSION',
              tokenHash,
              expiresAtMs: safeExpMs,
              expiresAtIso,
            }),
          },
          updateTransforms: [
            { fieldPath: 'revokedAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        },
      ]);

      if (commit.status === 'COMMITTED') {
        return {
          revocationId,
          tokenHash,
          uid,
          scope: 'SINGLE_SESSION',
          expiresAtMs: safeExpMs,
          expiresAtIso,
        };
      }

      if (commit.status === 'CONFLICT') {
        const existingRead = await readRevocationDocument(cleanToken, uid, revocationId);
        if (existingRead.status === 'FOUND') {
          const parsed = parseRevokedTokenRecord(existingRead.fields, uid, tokenHash);
          if (parsed) {
            return parsed;
          }
        }
      }

      throw new SessionRevocationStoreUnavailableError();
    },

    async revokeAllForUid({
      uid,
      rawToken,
      revokedAtSec = Math.floor(Date.now() / 1000),
      accountSuspended,
    }): Promise<UserRevocationState> {
      return mutateAccountStateAtomically({
        uid,
        rawToken,
        revokedAtSec,
        scope: 'ALL_SESSIONS',
        explicitSuspended: accountSuspended,
      });
    },

    async markAccountSuspended({
      uid,
      rawToken,
      suspended,
      revokedAtSec = Math.floor(Date.now() / 1000),
    }): Promise<UserRevocationState> {
      return mutateAccountStateAtomically({
        uid,
        rawToken,
        revokedAtSec,
        scope: 'ACCOUNT_STATE',
        explicitSuspended: suspended,
      });
    },

    async setAccountLifecycleState({
      targetUid,
      actorRawToken,
      accountStatus,
      revokedAtSec = Math.floor(Date.now() / 1000),
    }): Promise<AccountLifecycleResult> {
      return setAccountLifecycleAtomically({
        targetUid,
        actorRawToken,
        accountStatus,
        revokedAtSec,
      });
    },

    async inspectRevocationReason(
      rawToken: string,
      decoded: DecodedIdToken,
    ): Promise<RevocationCheckReason> {
      const cleanToken = rawToken.trim();
      const uid = decoded.uid?.trim() ?? '';
      if (!cleanToken || !isValidResourceId(uid)) {
        throw new SessionRevocationStoreUnavailableError();
      }

      const tokenHash = hashBearerToken(cleanToken);
      const tokenDocId = `tok_${tokenHash.slice(0, 56)}`;

      const [tokenDocRes, accountStateRes] = await Promise.all([
        readRevocationDocument(cleanToken, uid, tokenDocId),
        readRevocationDocument(cleanToken, uid, 'account_state'),
      ]);

      if (tokenDocRes.status === 'UNAVAILABLE' || accountStateRes.status === 'UNAVAILABLE') {
        throw new SessionRevocationStoreUnavailableError();
      }

      if (tokenDocRes.status === 'FOUND') {
        const parsedToken = parseRevokedTokenRecord(tokenDocRes.fields, uid, tokenHash);
        if (!parsedToken) {
          throw new SessionRevocationStoreUnavailableError();
        }
        if (parsedToken.expiresAtMs > Date.now()) {
          return 'SINGLE_SESSION_REVOKED';
        }
      }

      if (accountStateRes.status === 'FOUND') {
        const parsedState = parseAccountStateRecord(accountStateRes.fields, uid);
        if (!parsedState) {
          throw new SessionRevocationStoreUnavailableError();
        }
        if (parsedState.accountSuspended) {
          return 'ACCOUNT_SUSPENDED';
        }
        const issuedAtSec = resolveTokenIssuedAtSec(decoded);
        if (issuedAtSec <= parsedState.tokensValidAfterSec) {
          return 'ALL_SESSIONS_REVOKED';
        }
      }

      return 'ACTIVE';
    },

    async isRevoked(rawToken: string, decoded: DecodedIdToken): Promise<boolean> {
      const reason = await this.inspectRevocationReason(rawToken, decoded);
      return reason !== 'ACTIVE';
    },
  };
}

export const defaultSessionRevocationStore: SessionRevocationStore =
  createFirestoreSessionRevocationStore();
