import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { fetchApiWithTimeout } from '../lib/apiClient.ts';
import { auth, db, googleAuthProvider, testFirestoreConnection } from '../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors.ts';
import { clearRagCaches } from '../modules/rag/knowledgeService.ts';
import {
  revokeServerSession,
  revokeSession,
  syncUserOnLogin,
  type AuditLogDoc,
  type FirmDoc,
  type FirmMembershipDoc,
  type InvitationDoc,
  type UserFirmLinkDoc,
  type UserPrivateInfoDoc,
  type UserProfileDoc,
  type UserSessionDoc,
} from '../modules/identity/identityService.ts';

interface ServerSessionStatus {
  verified: boolean;
  uid: string | null;
  traceId: string | null;
}

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  idToken: string | null;
  serverSession: ServerSessionStatus | null;
  profile: UserProfileDoc | null;
  privateInfo: UserPrivateInfoDoc | null;
  sessions: UserSessionDoc[];
  currentSessionId: string | null;
  personalAuditLogs: AuditLogDoc[];
  userFirmLinks: UserFirmLinkDoc[];
  pendingInvitations: InvitationDoc[];
  activeFirmId: string | null;
  setActiveFirmId: (firmId: string) => void;
  activeFirm: FirmDoc | null;
  activeMembership: FirmMembershipDoc | null;
  firmMemberships: FirmMembershipDoc[];
  firmInvitations: InvitationDoc[];
  firmAuditLogs: AuditLogDoc[];
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  markCurrentSessionRevoked: () => void;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [serverSession, setServerSession] = useState<ServerSessionStatus | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfoDoc | null>(null);
  const [sessions, setSessions] = useState<UserSessionDoc[]>([]);
  const [personalAuditLogs, setPersonalAuditLogs] = useState<AuditLogDoc[]>([]);
  const [userFirmLinks, setUserFirmLinks] = useState<UserFirmLinkDoc[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<InvitationDoc[]>([]);

  const [activeFirmId, setActiveFirmId] = useState<string | null>(null);
  const [activeFirm, setActiveFirm] = useState<FirmDoc | null>(null);
  const [firmMemberships, setFirmMemberships] = useState<FirmMembershipDoc[]>([]);
  const [firmInvitations, setFirmInvitations] = useState<InvitationDoc[]>([]);
  const [firmAuditLogs, setFirmAuditLogs] = useState<AuditLogDoc[]>([]);

  const prevUserUidRef = useRef<string | null>(null);
  const currentSessionRevokedRef = useRef(false);

  useEffect(() => {
    void testFirestoreConnection();

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const nextUid = nextUser?.uid ?? null;
      if (prevUserUidRef.current !== nextUid) {
        currentSessionRevokedRef.current = false;
      }
      if (prevUserUidRef.current && prevUserUidRef.current !== nextUid) {
        clearRagCaches();
      }
      prevUserUidRef.current = nextUid;
      setUser(nextUser);
      if (!nextUser) {
        clearRagCaches();
        setIdToken(null);
        setServerSession(null);
        setCurrentSessionId(null);
        setProfile(null);
        setPrivateInfo(null);
        setSessions([]);
        setPersonalAuditLogs([]);
        setUserFirmLinks([]);
        setPendingInvitations([]);
        setActiveFirmId(null);
        setActiveFirm(null);
        setFirmMemberships([]);
        setFirmInvitations([]);
        setFirmAuditLogs([]);
        setAuthReady(true);
        return;
      }

      try {
        // Hold ID token strictly in React memory (never localStorage)
        const token = await nextUser.getIdToken();
        setIdToken(token);

        if (nextUser.emailVerified) {
          const res = await fetchApiWithTimeout(
            fetch,
            '/api/v1/auth/session',
            { headers: { Authorization: `Bearer ${token}` } },
            { timeoutMs: 15_000, retryOnGetOnly: true, maxGetRetries: 1 },
          );
          if (res.ok) {
            const verifiedData = (await res.json()) as ServerSessionStatus;
            setServerSession(verifiedData);
            const sessionId = await syncUserOnLogin(nextUser);
            setCurrentSessionId(sessionId);
          } else {
            const errBody = (await res.json().catch(() => null)) as {
              error?: { code?: string };
            } | null;
            if (res.status === 403 && errBody?.error?.code === 'USER_ACCOUNT_NOT_FOUND') {
              const sessionId = await syncUserOnLogin(nextUser);
              setCurrentSessionId(sessionId);
              const retryRes = await fetchApiWithTimeout(
                fetch,
                '/api/v1/auth/session',
                { headers: { Authorization: `Bearer ${token}` } },
                { timeoutMs: 15_000, retryOnGetOnly: true, maxGetRetries: 1 },
              );
              if (retryRes.ok) {
                const verifiedData = (await retryRes.json()) as ServerSessionStatus;
                setServerSession(verifiedData);
              }
            } else {
              setServerSession(null);
            }
          }
        }
      } catch (err) {
        console.error('Auth state initialization warning:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // User-scoped Firestore listeners (only attached when authenticated & email verified)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const email = (user.email ?? '').trim().toLowerCase();

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as UserProfileDoc) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users/${user.uid}`),
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'users', user.uid, 'private', 'info'),
      (snap) => {
        setPrivateInfo(snap.exists() ? (snap.data() as UserPrivateInfoDoc) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users/${user.uid}/private/info`),
    );

    const unsubSessions = onSnapshot(
      query(collection(db, 'users', user.uid, 'sessions'), where('uid', '==', user.uid), limit(25)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserSessionDoc);
        list.sort((a, b) => (b.lastActiveAt?.toMillis() ?? 0) - (a.lastActiveAt?.toMillis() ?? 0));
        setSessions(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/sessions`),
    );

    const unsubPersonalAudit = onSnapshot(
      query(collection(db, 'users', user.uid, 'auditLogs'), where('actorUid', '==', user.uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AuditLogDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setPersonalAuditLogs(list.slice(0, 30));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/auditLogs`),
    );

    const unsubLinks = onSnapshot(
      query(collection(db, 'users', user.uid, 'memberships'), where('uid', '==', user.uid), limit(30)),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.hasPendingWrites) {
          return;
        }
        const list = snap.docs
          .map((d) => d.data() as UserFirmLinkDoc)
          .filter((link) => link.status === 'ACTIVE');
        setUserFirmLinks(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/memberships`),
    );

    const unsubInvites = email
      ? onSnapshot(
          query(collection(db, 'invitations'), where('inviteeEmail', '==', email), limit(30)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as InvitationDoc)
              .filter((inv) => inv.status === 'PENDING');
            setPendingInvitations(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'invitations'),
        )
      : () => {};

    return () => {
      unsubProfile();
      unsubPrivate();
      unsubSessions();
      unsubPersonalAudit();
      unsubLinks();
      unsubInvites();
    };
  }, [authReady, user]);

  // Select default activeFirmId when userFirmLinks change
  useEffect(() => {
    if (userFirmLinks.length === 0) {
      setActiveFirmId(null);
      return;
    }
    if (!activeFirmId || !userFirmLinks.some((l) => l.firmId === activeFirmId)) {
      setActiveFirmId(userFirmLinks[0].firmId);
    }
  }, [userFirmLinks, activeFirmId]);

  const prevFirmIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prevFirmId = prevFirmIdRef.current;
    if (prevFirmId && prevFirmId !== activeFirmId) {
      clearRagCaches(prevFirmId);
    }
    prevFirmIdRef.current = activeFirmId;
  }, [activeFirmId]);

  // Firm-scoped Firestore listeners (strictly scoped to activeFirmId)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !activeFirmId) {
      setActiveFirm(null);
      setFirmMemberships([]);
      setFirmInvitations([]);
      setFirmAuditLogs([]);
      return;
    }

    setActiveFirm(null);
    setFirmMemberships([]);

    const unsubFirm = onSnapshot(
      doc(db, 'firms', activeFirmId),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.hasPendingWrites) {
          return;
        }
        setActiveFirm(snap.exists() ? (snap.data() as FirmDoc) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `firms/${activeFirmId}`),
    );

    return () => {
      unsubFirm();
    };
  }, [authReady, user, activeFirmId]);

  // Secondary firm subcollection listeners once activeFirm metadata is loaded
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !activeFirm) {
      return;
    }

    const isOwner = activeFirm.ownerUid === user.uid;

    const memberQuery = isOwner
      ? query(
          collection(db, 'firms', activeFirm.firmId, 'memberships'),
          where('firmOwnerUid', '==', user.uid),
          limit(100),
        )
      : query(
          collection(db, 'firms', activeFirm.firmId, 'memberships'),
          where('uid', '==', user.uid),
          limit(20),
        );

    const unsubMembers = onSnapshot(
      memberQuery,
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.hasPendingWrites) {
          return;
        }
        const list = snap.docs.map((d) => d.data() as FirmMembershipDoc);
        setFirmMemberships(list);
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, `firms/${activeFirm.firmId}/memberships`),
    );

    const invQuery = isOwner
      ? query(collection(db, 'invitations'), where('firmOwnerUid', '==', user.uid), limit(100))
      : query(collection(db, 'invitations'), where('invitedByUid', '==', user.uid), limit(100));

    const unsubFirmInvites = onSnapshot(
      invQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as InvitationDoc)
          .filter((inv) => inv.firmId === activeFirm.firmId);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setFirmInvitations(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'invitations'),
    );

    const auditQuery = isOwner
      ? query(
          collection(db, 'firms', activeFirm.firmId, 'auditLogs'),
          where('firmOwnerUid', '==', user.uid),
          limit(100),
        )
      : query(
          collection(db, 'firms', activeFirm.firmId, 'auditLogs'),
          where('actorUid', '==', user.uid),
          limit(100),
        );

    const unsubAudit = onSnapshot(
      auditQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AuditLogDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setFirmAuditLogs(list.slice(0, 50));
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, `firms/${activeFirm.firmId}/auditLogs`),
    );

    return () => {
      unsubMembers();
      unsubFirmInvites();
      unsubAudit();
    };
  }, [authReady, user, activeFirm]);

  const activeMembership = useMemo(() => {
    if (!user || !activeFirmId) return null;
    return firmMemberships.find((m) => m.uid === user.uid && m.firmId === activeFirmId) ?? null;
  }, [firmMemberships, user, activeFirmId]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleAuthProvider);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  }, []);

  const registerWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      await updateProfile(cred.user, { displayName: displayName.trim() });
      await sendEmailVerification(cred.user);
    },
    [],
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  }, []);

  const markCurrentSessionRevoked = useCallback(() => {
    currentSessionRevokedRef.current = true;
  }, []);

  const signOutUser = useCallback(async () => {
    if (user) {
      const currentSessionDoc = currentSessionId
        ? sessions.find((s) => s.sessionId === currentSessionId)
        : undefined;
      const alreadyRevoked =
        currentSessionRevokedRef.current || currentSessionDoc?.status === 'REVOKED';
      if (!alreadyRevoked) {
        try {
          await revokeServerSession(user, 'CURRENT_TOKEN');
        } catch {
          // Continue client logout even if offline
        }
        if (currentSessionId) {
          try {
            await revokeSession(user.uid, currentSessionId);
          } catch {
            // Proceed with local signOut even if session revocation fails
          }
        }
      }
    }
    currentSessionRevokedRef.current = false;
    await signOut(auth);
  }, [user, currentSessionId, sessions]);

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      user,
      idToken,
      serverSession,
      profile,
      privateInfo,
      sessions,
      currentSessionId,
      personalAuditLogs,
      userFirmLinks,
      pendingInvitations,
      activeFirmId,
      setActiveFirmId,
      activeFirm,
      activeMembership,
      firmMemberships,
      firmInvitations,
      firmAuditLogs,
      signInWithGoogle,
      signInWithEmail,
      registerWithEmail,
      sendPasswordReset,
      markCurrentSessionRevoked,
      signOutUser,
    }),
    [
      authReady,
      user,
      idToken,
      serverSession,
      profile,
      privateInfo,
      sessions,
      currentSessionId,
      personalAuditLogs,
      userFirmLinks,
      pendingInvitations,
      activeFirmId,
      activeFirm,
      activeMembership,
      firmMemberships,
      firmInvitations,
      firmAuditLogs,
      signInWithGoogle,
      signInWithEmail,
      registerWithEmail,
      sendPasswordReset,
      markCurrentSessionRevoked,
      signOutUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
