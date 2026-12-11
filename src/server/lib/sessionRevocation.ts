import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };
import { decodeFirestoreFields, isValidResourceId } from './serverAuthorization.ts';

const FIRESTORE_REVOCATION_TIMEOUT_MS = 6_000;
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

type FirestoreWriteValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean };

export function hashBearerToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function buildRevokedTokenDocId(rawToken: string): string {
  return `tok_${hashBearerToken(rawToken).slice(0, 56)}`;
}

export function resolveTokenIssuedAtSec(decoded: DecodedIdToken): number {
  if (typeof decoded.iat === 'number' && Number.isFinite(decoded.iat)) {
    return decoded.iat;
  }
  if (typeof decoded.auth_time === 'number' && Number.isFinite(decoded.auth_time)) {
    return decoded.auth_time;
  }
  return 0;
}

function parseRevokedTokenRecord(
  decoded: Record<string, unknown>,
  expectedUid: string,
  expectedHash: string,
): RevokedTokenRecord | null {
  const revocationId =
    typeof decoded.revocationId === 'string' ? decoded.revocationId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const scope = decoded.scope === 'SINGLE_SESSION' ? decoded.scope : null;
  const tokenHash = typeof decoded.tokenHash === 'string' ? decoded.tokenHash.trim() : '';
  const expiresAtMs =
    typeof decoded.expiresAtMs === 'number' && Number.isSafeInteger(decoded.expiresAtMs)
      ? decoded.expiresAtMs
      : -1;
  const expiresAtIso =
    typeof decoded.expiresAtIso === 'string' ? decoded.expiresAtIso.trim() : '';

  if (
    !isValidResourceId(revocationId) ||
    uid !== expectedUid ||
    scope !== 'SINGLE_SESSION' ||
    tokenHash !== expectedHash ||
    expiresAtMs < 1 ||
    !expiresAtIso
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

function parseAccountStateRecord(
  decoded: Record<string, unknown>,
  expectedUid: string,
): UserRevocationState | null {
  const revocationId =
    typeof decoded.revocationId === 'string' ? decoded.revocationId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const scope =
    decoded.scope === 'ALL_SESSIONS' || decoded.scope === 'ACCOUNT_STATE' ? decoded.scope : null;
  const tokensValidAfterSec =
    typeof decoded.tokensValidAfterSec === 'number' && Number.isSafeInteger(decoded.tokensValidAfterSec)
      ? decoded.tokensValidAfterSec
      : -1;
  const sessionVersion =
    typeof decoded.sessionVersion === 'number' && Number.isSafeInteger(decoded.sessionVersion)
      ? decoded.sessionVersion
      : 0;
  const accountSuspended =
    typeof decoded.accountSuspended === 'boolean' ? decoded.accountSuspended : false;
  const updatedAtIso =
    typeof decoded.updatedAt === 'string' && decoded.updatedAt.trim().length > 0
      ? decoded.updatedAt.trim()
      : undefined;

  if (
    revocationId !== 'account_state' ||
    uid !== expectedUid ||
    !scope ||
    tokensValidAfterSec < 0 ||
    sessionVersion < 1
  ) {
    return null;
  }

  return {
    uid,
    tokensValidAfterSec,
    sessionVersion,
    accountSuspended,
    ...(updatedAtIso ? { updatedAtIso } : {}),
  };
}

async function pauseBriefly(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function createFirestoreSessionRevocationStore(
  options: FirestoreSessionRevocationStoreOptions = {},
): SessionRevocationStore {
  const projectId = options.projectId ?? firebaseConfig.projectId;
  const databaseId = options.databaseId ?? firebaseConfig.firestoreDatabaseId;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? FIRESTORE_REVOCATION_TIMEOUT_MS;
  const maxTxRetries = Math.max(1, options.maxTxRetries ?? DEFAULT_MAX_TX_RETRIES);

  const docsBaseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  function buildDocName(uid: string, revocationId: string): string {
    return `projects/${projectId}/databases/${databaseId}/documents/users/${uid}/revocations/${revocationId}`;
  }

  function buildUserDocName(uid: string): string {
    return `projects/${projectId}/databases/${databaseId}/documents/users/${uid}`;
  }

  async function timedFetch(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function rollbackTransaction(rawToken: string, transaction: string): Promise<void> {
    try {
      await timedFetch(`${docsBaseUrl}:rollback`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ transaction }),
      });
    } catch {
      // Best-effort cleanup only
    }
  }

  async function readDocumentPath(
    rawToken: string,
    segments: readonly string[],
    transaction?: string,
  ): Promise<
    | { status: 'FOUND'; fields: Record<string, unknown>; updateTime?: string }
    | { status: 'NOT_FOUND' }
    | { status: 'PERMISSION_DENIED' }
    | { status: 'UNAVAILABLE' }
  > {
    const cleanToken = rawToken.trim();
    if (!cleanToken || segments.some((s) => !isValidResourceId(s))) {
      return { status: 'UNAVAILABLE' };
    }

    const encodedPath = segments.map((s) => encodeURIComponent(s)).join('/');
    const txQuery = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    const url = `${docsBaseUrl}/${encodedPath}${txQuery}`;

    try {
      const response = await timedFetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          Accept: 'application/json',
        },
      });

      if (response.status === 404) {
        return { status: 'NOT_FOUND' };
      }
      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (!response.ok) {
        return { status: 'UNAVAILABLE' };
      }

      const payload = (await response.json().catch(() => null)) as {
        fields?: Record<string, Parameters<typeof decodeFirestoreFields>[0][string]>;
        updateTime?: string;
      } | null;

      if (!payload || !payload.fields || typeof payload.fields !== 'object') {
        return { status: 'UNAVAILABLE' };
      }

      return {
        status: 'FOUND',
        fields: decodeFirestoreFields(payload.fields),
        updateTime: typeof payload.updateTime === 'string' ? payload.updateTime : undefined,
      };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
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
    const res = await readDocumentPath(rawToken, ['users', uid, 'revocations', revocationId], transaction);
    if (res.status === 'FOUND') {
      return res;
    }
    if (res.status === 'NOT_FOUND') {
      return { status: 'NOT_FOUND' };
    }
    // Fail closed on PERMISSION_DENIED or UNAVAILABLE for runtime session revocation checks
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
    if (!cleanToken || !isValidResourceId(params.uid)) {
      throw new SessionRevocationStoreUnavailableError();
    }

    for (let attempt = 0; attempt < maxTxRetries; attempt += 1) {
      let transactionId = '';
      try {
        const beginRes = await timedFetch(`${docsBaseUrl}:beginTransaction`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });

        if (!beginRes.ok) {
          throw new SessionRevocationStoreUnavailableError();
        }

        const beginBody = (await beginRes.json().catch(() => null)) as {
          transaction?: string;
        } | null;
        if (!beginBody?.transaction) {
          throw new SessionRevocationStoreUnavailableError();
        }
        transactionId = beginBody.transaction;
      } catch (err) {
        if (err instanceof SessionRevocationStoreUnavailableError) {
          throw err;
        }
        throw new SessionRevocationStoreUnavailableError();
      }

      const txRead = await readRevocationDocument(
        cleanToken,
        params.uid,
        'account_state',
        transactionId,
      );

      if (txRead.status === 'UNAVAILABLE') {
        await rollbackTransaction(cleanToken, transactionId);
        throw new SessionRevocationStoreUnavailableError();
      }

      let existingState: UserRevocationState | null = null;
      let existingUpdateTime: string | undefined;
      if (txRead.status === 'FOUND') {
        existingState = parseAccountStateRecord(txRead.fields, params.uid);
        if (!existingState || !txRead.updateTime) {
          await rollbackTransaction(cleanToken, transactionId);
          throw new SessionRevocationStoreUnavailableError();
        }
        existingUpdateTime = txRead.updateTime;
      }

      const prevCutoff = existingState?.tokensValidAfterSec ?? 0;
      const requestedCutoff = Math.max(0, Math.floor(params.revokedAtSec));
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

      const fields: Record<string, FirestoreWriteValue> = {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: params.uid },
        scope: { stringValue: params.scope },
        tokensValidAfterSec: { integerValue: String(nextCutoff) },
        sessionVersion: { integerValue: String(nextVersion) },
        accountSuspended: { booleanValue: nextSuspended },
      };

      const currentDocument = existingUpdateTime
        ? { updateTime: existingUpdateTime }
        : { exists: false };

      try {
        const commitRes = await timedFetch(`${docsBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            transaction: transactionId,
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
                currentDocument,
              },
            ],
          }),
        });

        if (commitRes.ok) {
          return {
            uid: params.uid,
            tokensValidAfterSec: nextCutoff,
            sessionVersion: nextVersion,
            accountSuspended: nextSuspended,
          };
        }

        if (commitRes.status === 409) {
          await pauseBriefly(Math.min(20, (attempt + 1) * 3));
          continue;
        }

        if (commitRes.status === 400) {
          const errJson = (await commitRes.json().catch(() => null)) as {
            error?: { status?: string };
          } | null;
          if (
            errJson?.error?.status === 'ABORTED' ||
            errJson?.error?.status === 'ALREADY_EXISTS' ||
            errJson?.error?.status === 'FAILED_PRECONDITION'
          ) {
            await pauseBriefly(Math.min(20, (attempt + 1) * 3));
            continue;
          }
        }

        await rollbackTransaction(cleanToken, transactionId);
        throw new SessionRevocationStoreUnavailableError();
      } catch (err) {
        await rollbackTransaction(cleanToken, transactionId);
        if (err instanceof SessionRevocationStoreUnavailableError) {
          throw err;
        }
        throw new SessionRevocationStoreUnavailableError();
      }
    }

    throw new SessionRevocationStoreUnavailableError();
  }

  async function setAccountLifecycleAtomically(params: {
    targetUid: string;
    actorRawToken: string;
    accountStatus: 'ACTIVE' | 'SUSPENDED';
    revokedAtSec: number;
  }): Promise<AccountLifecycleResult> {
    const cleanToken = params.actorRawToken.trim();
    if (!cleanToken || !isValidResourceId(params.targetUid)) {
      throw new SessionRevocationStoreUnavailableError();
    }

    for (let attempt = 0; attempt < maxTxRetries; attempt += 1) {
      let transactionId = '';
      try {
        const beginRes = await timedFetch(`${docsBaseUrl}:beginTransaction`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });

        if (beginRes.status === 401 || beginRes.status === 403) {
          throw new AccountLifecyclePermissionDeniedError();
        }
        if (!beginRes.ok) {
          throw new SessionRevocationStoreUnavailableError();
        }

        const beginBody = (await beginRes.json().catch(() => null)) as {
          transaction?: string;
        } | null;
        if (!beginBody?.transaction) {
          throw new SessionRevocationStoreUnavailableError();
        }
        transactionId = beginBody.transaction;
      } catch (err) {
        if (
          err instanceof AccountLifecyclePermissionDeniedError ||
          err instanceof SessionRevocationStoreUnavailableError
        ) {
          throw err;
        }
        throw new SessionRevocationStoreUnavailableError();
      }

      const [userRead, stateRead] = await Promise.all([
        readDocumentPath(cleanToken, ['users', params.targetUid], transactionId),
        readDocumentPath(
          cleanToken,
          ['users', params.targetUid, 'revocations', 'account_state'],
          transactionId,
        ),
      ]);

      if (userRead.status === 'NOT_FOUND') {
        await rollbackTransaction(cleanToken, transactionId);
        throw new AccountLifecycleTargetNotFoundError();
      }
      if (userRead.status === 'PERMISSION_DENIED' || stateRead.status === 'PERMISSION_DENIED') {
        await rollbackTransaction(cleanToken, transactionId);
        throw new AccountLifecyclePermissionDeniedError();
      }
      if (userRead.status !== 'FOUND' || stateRead.status === 'UNAVAILABLE') {
        await rollbackTransaction(cleanToken, transactionId);
        throw new SessionRevocationStoreUnavailableError();
      }

      const targetDocUid =
        typeof userRead.fields.uid === 'string' ? userRead.fields.uid.trim() : '';
      if (targetDocUid !== params.targetUid || !userRead.updateTime) {
        await rollbackTransaction(cleanToken, transactionId);
        throw new SessionRevocationStoreUnavailableError();
      }

      let existingState: UserRevocationState | null = null;
      let existingStateUpdateTime: string | undefined;
      if (stateRead.status === 'FOUND') {
        existingState = parseAccountStateRecord(stateRead.fields, params.targetUid);
        if (!existingState || !stateRead.updateTime) {
          await rollbackTransaction(cleanToken, transactionId);
          throw new SessionRevocationStoreUnavailableError();
        }
        existingStateUpdateTime = stateRead.updateTime;
      }

      const prevCutoff = existingState?.tokensValidAfterSec ?? 0;
      const requestedCutoff = Math.max(0, Math.floor(params.revokedAtSec));
      const nextCutoff = Math.max(prevCutoff, requestedCutoff);
      const nextVersion = (existingState?.sessionVersion ?? 0) + 1;
      const nextSuspended = params.accountStatus === 'SUSPENDED';

      const stateFields: Record<string, FirestoreWriteValue> = {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: params.targetUid },
        scope: { stringValue: 'ACCOUNT_STATE' },
        tokensValidAfterSec: { integerValue: String(nextCutoff) },
        sessionVersion: { integerValue: String(nextVersion) },
        accountSuspended: { booleanValue: nextSuspended },
      };

      const stateCurrentDocument = existingStateUpdateTime
        ? { updateTime: existingStateUpdateTime }
        : { exists: false };

      try {
        const commitRes = await timedFetch(`${docsBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            transaction: transactionId,
            writes: [
              {
                update: {
                  name: buildUserDocName(params.targetUid),
                  fields: {
                    accountStatus: { stringValue: params.accountStatus },
                  },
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
                  fields: stateFields,
                },
                updateTransforms: [
                  { fieldPath: 'revokedAt', setToServerValue: 'REQUEST_TIME' },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
                currentDocument: stateCurrentDocument,
              },
            ],
          }),
        });

        if (commitRes.ok) {
          return {
            uid: params.targetUid,
            accountStatus: params.accountStatus,
            accountSuspended: nextSuspended,
            tokensValidAfterSec: nextCutoff,
            sessionVersion: nextVersion,
            updatedAtIso: new Date().toISOString(),
          };
        }

        if (commitRes.status === 401 || commitRes.status === 403) {
          await rollbackTransaction(cleanToken, transactionId);
          throw new AccountLifecyclePermissionDeniedError();
        }

        if (commitRes.status === 409) {
          await pauseBriefly(Math.min(20, (attempt + 1) * 3));
          continue;
        }

        if (commitRes.status === 400) {
          const errJson = (await commitRes.json().catch(() => null)) as {
            error?: { status?: string };
          } | null;
          if (
            errJson?.error?.status === 'ABORTED' ||
            errJson?.error?.status === 'ALREADY_EXISTS' ||
            errJson?.error?.status === 'FAILED_PRECONDITION'
          ) {
            await pauseBriefly(Math.min(20, (attempt + 1) * 3));
            continue;
          }
        }

        await rollbackTransaction(cleanToken, transactionId);
        throw new SessionRevocationStoreUnavailableError();
      } catch (err) {
        await rollbackTransaction(cleanToken, transactionId);
        if (
          err instanceof AccountLifecyclePermissionDeniedError ||
          err instanceof AccountLifecycleTargetNotFoundError ||
          err instanceof SessionRevocationStoreUnavailableError
        ) {
          throw err;
        }
        throw new SessionRevocationStoreUnavailableError();
      }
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

      const fields: Record<string, FirestoreWriteValue> = {
        revocationId: { stringValue: revocationId },
        uid: { stringValue: uid },
        scope: { stringValue: 'SINGLE_SESSION' },
        tokenHash: { stringValue: tokenHash },
        expiresAtMs: { integerValue: String(safeExpMs) },
        expiresAtIso: { stringValue: expiresAtIso },
      };

      try {
        const response = await timedFetch(`${docsBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            writes: [
              {
                update: {
                  name: buildDocName(uid, revocationId),
                  fields,
                },
                updateTransforms: [
                  { fieldPath: 'revokedAt', setToServerValue: 'REQUEST_TIME' },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
                currentDocument: { exists: false },
              },
            ],
          }),
        });

        if (response.ok) {
          return {
            revocationId,
            tokenHash,
            uid,
            scope: 'SINGLE_SESSION',
            expiresAtMs: safeExpMs,
            expiresAtIso,
          };
        }

        if (response.status === 409 || response.status === 400) {
          if (response.status === 400) {
            const errJson = (await response.json().catch(() => null)) as {
              error?: { status?: string };
            } | null;
            if (
              errJson?.error?.status !== 'ALREADY_EXISTS' &&
              errJson?.error?.status !== 'FAILED_PRECONDITION'
            ) {
              throw new SessionRevocationStoreUnavailableError();
            }
          }

          const existingRead = await readRevocationDocument(cleanToken, uid, revocationId);
          if (existingRead.status === 'FOUND') {
            const parsed = parseRevokedTokenRecord(existingRead.fields, uid, tokenHash);
            if (parsed) {
              return parsed;
            }
          }
        }

        throw new SessionRevocationStoreUnavailableError();
      } catch (err) {
        if (err instanceof SessionRevocationStoreUnavailableError) {
          throw err;
        }
        throw new SessionRevocationStoreUnavailableError();
      }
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
