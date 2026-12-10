import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';

export class SessionRevocationStore {
  private readonly revokedTokenHashes = new Map<string, number>();
  private readonly revokedUidBeforeSec = new Map<string, number>();

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  private pruneExpired(nowMs: number): void {
    for (const [tokenHash, expiresAtMs] of this.revokedTokenHashes.entries()) {
      if (expiresAtMs <= nowMs) {
        this.revokedTokenHashes.delete(tokenHash);
      }
    }
  }

  public revokeToken(rawToken: string, expiresAtMs: number = Date.now() + 2 * 60 * 60 * 1000): void {
    const clean = rawToken.trim();
    if (!clean) return;
    this.pruneExpired(Date.now());
    this.revokedTokenHashes.set(this.hashToken(clean), expiresAtMs);
  }

  public revokeAllForUid(uid: string, revokedAtSec: number = Math.floor(Date.now() / 1000)): void {
    const cleanUid = uid.trim();
    if (!cleanUid) return;
    const prev = this.revokedUidBeforeSec.get(cleanUid) ?? 0;
    this.revokedUidBeforeSec.set(cleanUid, Math.max(prev, revokedAtSec));
  }

  public isRevoked(rawToken: string, decoded: DecodedIdToken): boolean {
    const nowMs = Date.now();
    this.pruneExpired(nowMs);

    const tokenHash = this.hashToken(rawToken.trim());
    const expMs = this.revokedTokenHashes.get(tokenHash);
    if (expMs !== undefined && expMs > nowMs) {
      return true;
    }

    const revokedBeforeSec = this.revokedUidBeforeSec.get(decoded.uid);
    if (revokedBeforeSec !== undefined) {
      const issuedAtSec =
        typeof decoded.iat === 'number' && Number.isFinite(decoded.iat)
          ? decoded.iat
          : typeof decoded.auth_time === 'number' && Number.isFinite(decoded.auth_time)
            ? decoded.auth_time
            : 0;
      if (issuedAtSec <= revokedBeforeSec) {
        return true;
      }
    }

    return false;
  }
}

export const defaultSessionRevocationStore = new SessionRevocationStore();
