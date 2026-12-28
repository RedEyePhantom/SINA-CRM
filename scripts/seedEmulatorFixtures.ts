import { createHash } from 'node:crypto';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { encodeFirestoreFields } from '../src/server/lib/firestoreRestClient.ts';
import { DEFAULT_CONSENT_NOTICE_FA } from '../src/shared/ai/aiTypes.ts';
import { addGregorianDays, getJalaliPartsFromGregorian } from '../src/shared/schedule/deadlineCalculator.ts';

export const AUTH_EMULATOR_ORIGIN = (
  process.env.FIREBASE_AUTH_EMULATOR_HOST
    ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST.replace(/^https?:\/\//, '')}`
    : 'http://127.0.0.1:19099'
).replace(/\/$/, '');

export const FIRESTORE_EMULATOR_ORIGIN = (
  process.env.FIRESTORE_EMULATOR_HOST
    ? `http://${process.env.FIRESTORE_EMULATOR_HOST.replace(/^https?:\/\//, '')}`
    : 'http://127.0.0.1:18080'
).replace(/\/$/, '');

export const E2E_USERS = {
  owner: {
    uid: 'e2e_owner_1',
    email: 'owner@sina-e2e.test',
    password: 'SinaE2E!2026',
    displayName: 'Cyrus Shirazi',
    workspacePreference: 'LAWYER' as const,
  },
  lawyer: {
    uid: 'e2e_lawyer_1',
    email: 'counsel@sina-e2e.test',
    password: 'SinaE2E!2026',
    displayName: 'Nazanin Rahimi',
    workspacePreference: 'LAWYER' as const,
  },
  client: {
    uid: 'e2e_client_1',
    email: 'client@sina-e2e.test',
    password: 'SinaE2E!2026',
    displayName: 'Sara Mohammadi',
    workspacePreference: 'CLIENT' as const,
  },
  otherFirmOwner: {
    uid: 'e2e_other_1',
    email: 'other@sina-e2e.test',
    password: 'SinaE2E!2026',
    displayName: 'Dariush Kiani',
    workspacePreference: 'LAWYER' as const,
  },
} as const;

export const E2E_FIRMS = {
  primary: {
    firmId: 'firm_e2e_sina',
    name: 'Sina Chambers International',
    slug: 'sina-chambers-e2e',
    firmType: 'LAW_FIRM' as const,
    currencyUnit: 'IRR' as const,
    ownerUid: E2E_USERS.owner.uid,
  },
  secondary: {
    firmId: 'firm_e2e_alborz',
    name: 'Alborz Legal Group',
    slug: 'alborz-legal-e2e',
    firmType: 'LAW_FIRM' as const,
    currencyUnit: 'IRR' as const,
    ownerUid: E2E_USERS.otherFirmOwner.uid,
  },
} as const;

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export async function clearEmulators(): Promise<void> {
  const projectId = firebaseConfig.projectId;
  const dbId = firebaseConfig.firestoreDatabaseId;

  const authClearUrl = `${AUTH_EMULATOR_ORIGIN}/emulator/v1/projects/${encodeURIComponent(projectId)}/accounts`;
  const fsClearUrl = `${FIRESTORE_EMULATOR_ORIGIN}/emulator/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;

  const [authRes, fsRes] = await Promise.all([
    fetch(authClearUrl, { method: 'DELETE' }),
    fetch(fsClearUrl, { method: 'DELETE' }),
  ]);

  if (!authRes.ok) {
    throw new Error(`Failed to clear Auth Emulator (${authRes.status}): ${await authRes.text()}`);
  }
  if (!fsRes.ok) {
    throw new Error(`Failed to clear Firestore Emulator (${fsRes.status}): ${await fsRes.text()}`);
  }
}

async function seedAuthUser(user: {
  uid: string;
  email: string;
  password: string;
  displayName: string;
}): Promise<string> {
  const projectId = firebaseConfig.projectId;
  // Create verified account with deterministic localId using Auth Emulator Admin Accounts endpoint
  const adminCreateUrl = `${AUTH_EMULATOR_ORIGIN}/identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/accounts`;
  const createRes = await fetch(adminCreateUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({
      localId: user.uid,
      email: user.email,
      password: user.password,
      displayName: user.displayName,
      emailVerified: true,
    }),
  });

  if (!createRes.ok) {
    throw new Error(
      `Failed to seed Auth Emulator user ${user.email} (${createRes.status}): ${await createRes.text()}`,
    );
  }

  // Also exchange email/password for an ID token to verify login succeeds and return fresh token
  const signInUrl = `${AUTH_EMULATOR_ORIGIN}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
    firebaseConfig.apiKey,
  )}`;
  const signInRes = await fetch(signInUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: user.email,
      password: user.password,
      returnSecureToken: true,
    }),
  });
  if (!signInRes.ok) {
    throw new Error(
      `Failed to sign in seeded user ${user.email} (${signInRes.status}): ${await signInRes.text()}`,
    );
  }
  const signInBody = (await signInRes.json()) as { idToken: string };
  return signInBody.idToken;
}

async function writeEmulatorDoc(
  segments: readonly string[],
  data: Record<string, unknown>,
  bearerToken = 'owner',
): Promise<void> {
  const projectId = firebaseConfig.projectId;
  const dbId = firebaseConfig.firestoreDatabaseId;
  const docPath = segments.map((s) => encodeURIComponent(s)).join('/');
  const url = `${FIRESTORE_EMULATOR_ORIGIN}/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(dbId)}/documents/${docPath}`;

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearerToken}`,
    },
    body: JSON.stringify({
      fields: encodeFirestoreFields(data),
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Failed writing ${segments.join('/')} (${res.status}): ${await res.text()}`,
    );
  }
}

export async function seedAllEmulatorFixtures(options: { reset?: boolean } = {}): Promise<{
  tokens: Record<keyof typeof E2E_USERS, string>;
}> {
  if (options.reset !== false) {
    await clearEmulators();
  }

  const [ownerToken, lawyerToken, clientToken, otherToken] = await Promise.all([
    seedAuthUser(E2E_USERS.owner),
    seedAuthUser(E2E_USERS.lawyer),
    seedAuthUser(E2E_USERS.client),
    seedAuthUser(E2E_USERS.otherFirmOwner),
  ]);

  const now = new Date();
  const todayG = now.toISOString().slice(0, 10);
  const plus3G = addGregorianDays(todayG, 3);
  const plus10G = addGregorianDays(todayG, 10);
  const plus15G = addGregorianDays(todayG, 15);
  const plus20G = addGregorianDays(todayG, 20);
  const minus4G = addGregorianDays(todayG, -4);

  const todayJ = getJalaliPartsFromGregorian(todayG).jalaliYmd;
  const plus3J = getJalaliPartsFromGregorian(plus3G).jalaliYmd;
  const plus10J = getJalaliPartsFromGregorian(plus10G).jalaliYmd;
  const plus15J = getJalaliPartsFromGregorian(plus15G).jalaliYmd;
  const plus20J = getJalaliPartsFromGregorian(plus20G).jalaliYmd;
  const minus4J = getJalaliPartsFromGregorian(minus4G).jalaliYmd;

  const firm = E2E_FIRMS.primary;
  const otherFirm = E2E_FIRMS.secondary;
  const staffUids = [E2E_USERS.owner.uid, E2E_USERS.lawyer.uid];

  const docText = `Sina Legal Chambers E2E Service Agreement (${todayG}) — Commercial Arbitration & Advisory.`;
  const docSha = sha256Hex(docText);
  const docBytes = Buffer.byteLength(docText, 'utf8');

  const writes: Array<[readonly string[], Record<string, unknown>]> = [
    // Users & private PII
    [
      ['users', E2E_USERS.owner.uid],
      {
        uid: E2E_USERS.owner.uid,
        displayName: E2E_USERS.owner.displayName,
        workspacePreference: E2E_USERS.owner.workspacePreference,
        accountStatus: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.owner.uid, 'private', 'info'],
      {
        uid: E2E_USERS.owner.uid,
        email: E2E_USERS.owner.email,
        mobile: '09121110001',
        nationalId: '0079421792',
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.owner.uid, 'memberships', firm.firmId],
      {
        uid: E2E_USERS.owner.uid,
        firmId: firm.firmId,
        firmName: firm.name,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.lawyer.uid],
      {
        uid: E2E_USERS.lawyer.uid,
        displayName: E2E_USERS.lawyer.displayName,
        workspacePreference: E2E_USERS.lawyer.workspacePreference,
        accountStatus: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.lawyer.uid, 'private', 'info'],
      {
        uid: E2E_USERS.lawyer.uid,
        email: E2E_USERS.lawyer.email,
        mobile: '09121110002',
        nationalId: '0079421792',
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.lawyer.uid, 'memberships', firm.firmId],
      {
        uid: E2E_USERS.lawyer.uid,
        firmId: firm.firmId,
        firmName: firm.name,
        roles: ['SENIOR_LAWYER'],
        status: 'ACTIVE',
        joinedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.client.uid],
      {
        uid: E2E_USERS.client.uid,
        displayName: E2E_USERS.client.displayName,
        workspacePreference: E2E_USERS.client.workspacePreference,
        accountStatus: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.client.uid, 'private', 'info'],
      {
        uid: E2E_USERS.client.uid,
        email: E2E_USERS.client.email,
        mobile: '09121110003',
        nationalId: '0012345678',
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.client.uid, 'memberships', firm.firmId],
      {
        uid: E2E_USERS.client.uid,
        firmId: firm.firmId,
        firmName: firm.name,
        roles: ['CLIENT'],
        status: 'ACTIVE',
        joinedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.otherFirmOwner.uid],
      {
        uid: E2E_USERS.otherFirmOwner.uid,
        displayName: E2E_USERS.otherFirmOwner.displayName,
        workspacePreference: E2E_USERS.otherFirmOwner.workspacePreference,
        accountStatus: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.otherFirmOwner.uid, 'private', 'info'],
      {
        uid: E2E_USERS.otherFirmOwner.uid,
        email: E2E_USERS.otherFirmOwner.email,
        mobile: '09121110004',
        nationalId: '0079421792',
        updatedAt: now,
      },
    ],
    [
      ['users', E2E_USERS.otherFirmOwner.uid, 'memberships', otherFirm.firmId],
      {
        uid: E2E_USERS.otherFirmOwner.uid,
        firmId: otherFirm.firmId,
        firmName: otherFirm.name,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: now,
      },
    ],

    // Firms + Memberships
    [
      ['firms', firm.firmId],
      {
        firmId: firm.firmId,
        name: firm.name,
        slug: firm.slug,
        firmType: firm.firmType,
        currencyUnit: firm.currencyUnit,
        ownerUid: firm.ownerUid,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'memberships', E2E_USERS.owner.uid],
      {
        uid: E2E_USERS.owner.uid,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        memberDisplayName: E2E_USERS.owner.displayName,
        memberEmail: E2E_USERS.owner.email,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'memberships', E2E_USERS.lawyer.uid],
      {
        uid: E2E_USERS.lawyer.uid,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        memberDisplayName: E2E_USERS.lawyer.displayName,
        memberEmail: E2E_USERS.lawyer.email,
        roles: ['SENIOR_LAWYER'],
        status: 'ACTIVE',
        joinedAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'memberships', E2E_USERS.client.uid],
      {
        uid: E2E_USERS.client.uid,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        memberDisplayName: E2E_USERS.client.displayName,
        memberEmail: E2E_USERS.client.email,
        roles: ['CLIENT'],
        status: 'ACTIVE',
        joinedAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', otherFirm.firmId],
      {
        firmId: otherFirm.firmId,
        name: otherFirm.name,
        slug: otherFirm.slug,
        firmType: otherFirm.firmType,
        currencyUnit: otherFirm.currencyUnit,
        ownerUid: otherFirm.ownerUid,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', otherFirm.firmId, 'memberships', E2E_USERS.otherFirmOwner.uid],
      {
        uid: E2E_USERS.otherFirmOwner.uid,
        firmId: otherFirm.firmId,
        firmOwnerUid: otherFirm.ownerUid,
        memberDisplayName: E2E_USERS.otherFirmOwner.displayName,
        memberEmail: E2E_USERS.otherFirmOwner.email,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: now,
        updatedAt: now,
      },
    ],

    // Practice setup, departments, holidays
    [
      ['firms', firm.firmId, 'settings', 'practice'],
      {
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        specialties: ['Commercial Arbitration', 'Real Estate Litigation', 'Corporate Contracts'],
        startHour: '09:00',
        endHour: '17:30',
        workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED'],
        defaultConsultationFee: 3_500_000,
        conflictMatchThreshold: 75,
        onboardingCompleted: true,
        staffAccessUids: staffUids,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'departments', 'dept_e2e_comm'],
      {
        departmentId: 'dept_e2e_comm',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        name: 'Commercial & Corporate Arbitration',
        code: 'COMM_ARB',
        status: 'ACTIVE',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'holidays', 'hol_e2e_1'],
      {
        holidayId: 'hol_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'Annual Chambers Bar Assembly',
        jalaliDate: plus15J,
        gregorianDate: plus15G,
        isRecurringAnnual: false,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],

    // Clients, Inquiries, Opposing Parties, Conflict Checks, Consultations
    [
      ['firms', firm.firmId, 'clients', 'cli_e2e_1'],
      {
        clientId: 'cli_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: E2E_USERS.client.displayName,
        clientType: 'NATURAL_PERSON',
        nationalId: '0012345678',
        mobile: '09121110003',
        email: E2E_USERS.client.email,
        address: 'Valiasr Ave, Suite 402, Tehran',
        category: 'Commercial Litigation',
        lifecycleStage: 'ACTIVE_CLIENT',
        assignedLawyerUid: E2E_USERS.owner.uid,
        assignedLawyerName: E2E_USERS.owner.displayName,
        internalNotes: 'Retained client for supply chain arbitration & portal verification.',
        followUpDateJalali: plus3J,
        conflictCheckStatus: 'CLEARED',
        onboardingIdentityVerified: true,
        onboardingConflictCleared: true,
        onboardingContactConfirmed: true,
        onboardingEngagementSigned: true,
        linkedPortalUid: E2E_USERS.client.uid,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'inquiries', 'inq_e2e_1'],
      {
        inquiryId: 'inq_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        applicantName: 'Parham Farhadi',
        applicantMobile: '09125550199',
        opposingPartyName: 'Pars Logistics Co.',
        subject: 'Breach of Exclusive Distribution Agreement',
        summary: 'Seeking urgent counsel and provisional injunction consultation.',
        status: 'NEW',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'opposingParties', 'opp_e2e_1'],
      {
        partyId: 'opp_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: 'Pars Logistics Co.',
        partyRole: 'OPPOSING_PARTY',
        relatedCaseTitle: 'Mohammadi vs. Pars Logistics Arbitration',
        notes: 'Tracked for ongoing conflict-of-interest screening.',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'conflictChecks', 'chk_e2e_1'],
      {
        checkId: 'chk_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        subjectName: E2E_USERS.client.displayName,
        opposingPartyName: 'Kasra Trading LLC',
        linkedClientId: 'cli_e2e_1',
        thresholdPercent: 75,
        highestScore: 12,
        matches: [],
        reviewStatus: 'CLEARED',
        reviewNotes: 'Cleared by senior partner after full party review.',
        reviewedByUid: E2E_USERS.owner.uid,
        reviewedByName: E2E_USERS.owner.displayName,
        reviewedAt: now,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'consultations', 'cns_e2e_1'],
      {
        consultationId: 'cns_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        clientId: 'cli_e2e_1',
        clientName: E2E_USERS.client.displayName,
        consultationType: 'IN_PERSON',
        consultationStage: 'INITIAL',
        scheduledAtIso: `${plus3G}T10:30:00`,
        durationMinutes: 45,
        assignedLawyerUid: E2E_USERS.owner.uid,
        assignedLawyerName: E2E_USERS.owner.displayName,
        status: 'SCHEDULED',
        feeAmount: 3_500_000,
        currencyUnit: firm.currencyUnit,
        paymentStatus: 'UNPAID',
        notes: 'Initial strategy session for commercial contract claim.',
        postConsultationAction: 'NONE',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],

    // Matters (1 Staff+Portal matter, 1 Staff-only internal matter, 1 Other-Firm isolated matter)
    [
      ['firms', firm.firmId, 'matters', 'mat_e2e_portal_1'],
      {
        matterId: 'mat_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        internalRef: 'SIN-1405-101',
        isTemporary: false,
        title: 'Commercial Supply Contract Arbitration',
        category: 'COMMERCIAL',
        status: 'ACTIVE',
        priority: 'HIGH',
        jurisdiction: 'Tehran Commercial Court Complex',
        departmentName: 'Commercial & Corporate Arbitration',
        description: 'Client-shared matter covering arbitration claims, verified deadlines, and portal payments.',
        primaryClientId: 'cli_e2e_1',
        primaryClientName: E2E_USERS.client.displayName,
        leadLawyerUid: E2E_USERS.owner.uid,
        leadLawyerName: E2E_USERS.owner.displayName,
        assignedLawyerUids: [E2E_USERS.owner.uid, E2E_USERS.lawyer.uid],
        assignedLawyerNames: [E2E_USERS.owner.displayName, E2E_USERS.lawyer.displayName],
        clientPortalVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'matters', 'mat_e2e_portal_1', 'notes', 'note_e2e_internal_1'],
      {
        noteId: 'note_e2e_internal_1',
        matterId: 'mat_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'Confidential Settlement Leverage Memo',
        content: 'Internal attorney-only strategy note. Never visible in Client Portal.',
        isPrivileged: true,
        authorUid: E2E_USERS.owner.uid,
        authorName: E2E_USERS.owner.displayName,
        staffAccessUids: staffUids,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'matters', 'mat_e2e_internal_2'],
      {
        matterId: 'mat_e2e_internal_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        internalRef: 'SIN-1405-102',
        isTemporary: true,
        title: 'Corporate Asset Escrow Review',
        category: 'PROPERTY',
        status: 'UNDER_REVIEW',
        priority: 'NORMAL',
        jurisdiction: 'Branch 12 Civil Court',
        departmentName: 'Commercial & Corporate Arbitration',
        description: 'Staff-only matter undergoing initial evidentiary verification.',
        primaryClientId: 'cli_e2e_1',
        primaryClientName: E2E_USERS.client.displayName,
        leadLawyerUid: E2E_USERS.owner.uid,
        leadLawyerName: E2E_USERS.owner.displayName,
        assignedLawyerUids: [E2E_USERS.owner.uid],
        assignedLawyerNames: [E2E_USERS.owner.displayName],
        clientPortalVisible: false,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', otherFirm.firmId, 'matters', 'mat_other_secret_1'],
      {
        matterId: 'mat_other_secret_1',
        firmId: otherFirm.firmId,
        firmOwnerUid: otherFirm.ownerUid,
        internalRef: 'ALB-1405-901',
        isTemporary: false,
        title: 'Alborz Confidential Merger File',
        category: 'COMMERCIAL',
        status: 'ACTIVE',
        priority: 'NORMAL',
        jurisdiction: 'Tehran Corporate Registry',
        primaryClientId: 'cli_other_1',
        primaryClientName: 'Alborz Holdings Corp',
        leadLawyerUid: E2E_USERS.otherFirmOwner.uid,
        leadLawyerName: E2E_USERS.otherFirmOwner.displayName,
        assignedLawyerUids: [E2E_USERS.otherFirmOwner.uid],
        assignedLawyerNames: [E2E_USERS.otherFirmOwner.displayName],
        clientPortalVisible: false,
        staffAccessUids: [E2E_USERS.otherFirmOwner.uid],
        createdByUid: E2E_USERS.otherFirmOwner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],

    // Tasks, Deadlines, Calendar
    [
      ['firms', firm.firmId, 'tasks', 'tsk_e2e_1'],
      {
        taskId: 'tsk_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        title: 'Finalize First Statement of Claim',
        description: 'Attach notarized contract and delivery invoices.',
        priority: 'URGENT',
        status: 'IN_PROGRESS',
        recurrence: 'NONE',
        dueDateGregorian: plus3G,
        dueDateJalali: plus3J,
        dueTime: '14:00',
        assigneeUid: E2E_USERS.owner.uid,
        assigneeName: E2E_USERS.owner.displayName,
        overdueEscalated: false,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'deadlines', 'ddl_e2e_1'],
      {
        deadlineId: 'ddl_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        sourceType: 'COURT_SPECIFIED',
        title: 'Supplemental Pleading Statutory Window',
        notes: 'Verified by lead counsel and shared in Client Portal.',
        baseDateGregorian: todayG,
        baseDateJalali: todayJ,
        statutoryDays: 10,
        ruleDescription: 'Civil Procedure Code Art. 336',
        holidayAdjusted: false,
        dueDateGregorian: plus10G,
        dueDateJalali: plus10J,
        isVerified: true,
        verifiedByUid: E2E_USERS.owner.uid,
        verifiedByName: E2E_USERS.owner.displayName,
        verifiedAt: now,
        status: 'OPEN',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'deadlines', 'ddl_e2e_2'],
      {
        deadlineId: 'ddl_e2e_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_internal_2',
        matterInternalRef: 'SIN-1405-102',
        matterTitle: 'Corporate Asset Escrow Review',
        sourceType: 'CALCULATED',
        title: 'Escrow Objection Statutory Period',
        notes: 'Pending partner verification.',
        baseDateGregorian: todayG,
        baseDateJalali: todayJ,
        statutoryDays: 20,
        ruleDescription: '20-day Appeal Window',
        holidayAdjusted: true,
        dueDateGregorian: plus20G,
        dueDateJalali: plus20J,
        isVerified: false,
        status: 'OPEN',
        clientVisible: false,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'calendarEvents', 'cal_e2e_1'],
      {
        eventId: 'cal_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        eventKind: 'CLIENT_MEETING',
        title: 'Pre-Hearing Strategy Briefing',
        location: 'Sina Chambers — Conference Room A',
        dateGregorian: plus3G,
        dateJalali: plus3J,
        startTime: '11:00',
        endTime: '12:00',
        assignedLawyerUid: E2E_USERS.owner.uid,
        assignedLawyerName: E2E_USERS.owner.displayName,
        status: 'SCHEDULED',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],

    // Documents (1 shared portal document, 1 upload request, 1 internal-only confidential document)
    [
      ['firms', firm.firmId, 'documents', 'doc_e2e_portal_1'],
      {
        docId: 'doc_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        title: 'Signed Supply Contract Brief',
        description: 'Client-shared summary and executed arbitration agreement.',
        category: 'CONTRACT',
        confidentiality: 'CLIENT_PORTAL',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        currentVersionNumber: 1,
        currentVersionId: 'docv_e2e_1',
        latestFileName: 'supply_contract_brief.txt',
        latestMimeType: 'text/plain',
        latestSizeBytes: docBytes,
        latestSha256: docSha,
        ocrStatus: 'COMPLETED',
        ocrSummary: 'Executed supply contract with arbitration clause.',
        extractedTextPreview: docText,
        isPortalUploadRequest: false,
        portalRequestStatus: 'NONE',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'documents', 'doc_e2e_req_1'],
      {
        docId: 'doc_e2e_req_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        title: 'Certified National ID & Bank Receipt',
        description: 'Requested evidentiary document for portal upload.',
        category: 'CLIENT_UPLOAD',
        confidentiality: 'CLIENT_PORTAL',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        currentVersionNumber: 0,
        ocrStatus: 'NOT_STARTED',
        isPortalUploadRequest: true,
        portalRequestStatus: 'REQUESTED',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'documents', 'doc_e2e_secret_2'],
      {
        docId: 'doc_e2e_secret_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        title: 'Internal Risk Assessment Memorandum',
        description: 'Privileged counsel-only internal analysis.',
        category: 'INTERNAL_MEMO',
        confidentiality: 'INTERNAL_ONLY',
        clientVisible: false,
        currentVersionNumber: 1,
        currentVersionId: 'docv_e2e_secret_2',
        latestFileName: 'internal_risk_memo.txt',
        latestMimeType: 'text/plain',
        latestSizeBytes: docBytes,
        latestSha256: docSha,
        ocrStatus: 'COMPLETED',
        ocrSummary: 'Internal privileged risk assessment.',
        extractedTextPreview: 'Counsel eyes only.',
        isPortalUploadRequest: false,
        portalRequestStatus: 'NONE',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],

    // Messaging & Notifications
    [
      ['firms', firm.firmId, 'threads', 'thr_e2e_portal_1'],
      {
        threadId: 'thr_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        channelType: 'CLIENT_PORTAL',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        subject: 'Pre-Hearing Evidence & Portal Upload',
        status: 'WAITING_CLIENT',
        lastMessagePreview: 'Please review the uploaded brief and confirm meeting attendance.',
        lastSenderName: E2E_USERS.owner.displayName,
        messageCount: 1,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'threads', 'thr_e2e_portal_1', 'messages', 'msg_e2e_1'],
      {
        messageId: 'msg_e2e_1',
        threadId: 'thr_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        channelType: 'CLIENT_PORTAL',
        clientVisible: true,
        linkedClientPortalUid: E2E_USERS.client.uid,
        senderUid: E2E_USERS.owner.uid,
        senderName: E2E_USERS.owner.displayName,
        senderRole: 'FIRM_OWNER',
        body: 'Please review the uploaded brief and confirm meeting attendance.',
        staffAccessUids: staffUids,
        createdAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'notifications', 'notif_e2e_owner_1'],
      {
        notificationId: 'notif_e2e_owner_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        recipientUid: E2E_USERS.owner.uid,
        category: 'DEADLINE_ALERT',
        title: 'Statutory Deadline Review',
        body: 'Matter SIN-1405-102 has a calculated deadline pending attorney sign-off.',
        targetSection: 'deadlines',
        matterId: 'mat_e2e_internal_2',
        isRead: false,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'notifications', 'notif_e2e_client_1'],
      {
        notificationId: 'notif_e2e_client_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        recipientUid: E2E_USERS.client.uid,
        category: 'PORTAL_DOC_REQUEST',
        title: 'New Portal Document Request',
        body: 'Please upload Certified National ID & Bank Receipt for SIN-1405-101.',
        targetSection: 'portal-documents',
        matterId: 'mat_e2e_portal_1',
        isRead: false,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],

    // Finance: Portal payable invoice + Paid invoice + Installment + Expense + Ledger
    [
      ['firms', firm.firmId, 'invoices', 'inv_e2e_portal_1'],
      {
        invoiceId: 'inv_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceNumber: 'INV-1405-201',
        title: 'Arbitration Stage I Retainer Fee',
        invoiceType: 'INSTALLMENT_PLAN',
        status: 'ISSUED',
        currencyUnit: firm.currencyUnit,
        subtotalAmount: 15_000_000,
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: 15_000_000,
        paidAmount: 0,
        refundedAmount: 0,
        lineItems: [
          {
            title: 'Arbitration Filing & Counsel Fee',
            quantity: 1,
            unitPrice: 15_000_000,
            lineTotal: 15_000_000,
          },
        ],
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        clientId: 'cli_e2e_1',
        clientName: E2E_USERS.client.displayName,
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        issuedDateJalali: todayJ,
        dueDateGregorian: plus15G,
        dueDateJalali: plus15J,
        notes: 'Payable online via Sandbox Gateway in Client Portal.',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'installments', 'inst_e2e_portal_1'],
      {
        installmentId: 'inst_e2e_portal_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: 'inv_e2e_portal_1',
        invoiceNumber: 'INV-1405-201',
        installmentNumber: 1,
        title: 'First Retainer Installment',
        amount: 7_500_000,
        paidAmount: 0,
        currencyUnit: firm.currencyUnit,
        dueDateGregorian: plus3G,
        dueDateJalali: plus3J,
        status: 'PENDING',
        matterId: 'mat_e2e_portal_1',
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'invoices', 'inv_e2e_paid_2'],
      {
        invoiceId: 'inv_e2e_paid_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceNumber: 'INV-1405-202',
        title: 'Initial Contract Audit Fee',
        invoiceType: 'CONSULTATION_FEE',
        status: 'PAID',
        currencyUnit: firm.currencyUnit,
        subtotalAmount: 8_000_000,
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: 8_000_000,
        paidAmount: 8_000_000,
        refundedAmount: 0,
        lineItems: [
          {
            title: 'Contract Audit & Strategy Review',
            quantity: 1,
            unitPrice: 8_000_000,
            lineTotal: 8_000_000,
          },
        ],
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        clientId: 'cli_e2e_1',
        clientName: E2E_USERS.client.displayName,
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        issuedDateJalali: minus4J,
        dueDateGregorian: todayG,
        dueDateJalali: todayJ,
        lastPaymentId: 'pay_e2e_2',
        notes: 'Settled via bank transfer.',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'payments', 'pay_e2e_2'],
      {
        paymentId: 'pay_e2e_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        invoiceId: 'inv_e2e_paid_2',
        invoiceNumber: 'INV-1405-202',
        matterId: 'mat_e2e_portal_1',
        entryKind: 'PAYMENT',
        paymentMethod: 'BANK_TRANSFER',
        gatewayMode: 'MANUAL',
        gatewayName: 'Wire Transfer',
        status: 'VERIFIED',
        amount: 8_000_000,
        currencyUnit: firm.currencyUnit,
        clientName: E2E_USERS.client.displayName,
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        trackingRef: 'TRX-1405-8821',
        paidDateJalali: todayJ,
        notes: 'Verified wire transfer receipt.',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'expenses', 'exp_e2e_1'],
      {
        expenseId: 'exp_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        title: 'Official Court Expert Valuation Fee',
        category: 'EXPERT_FEE',
        amount: 2_500_000,
        currencyUnit: firm.currencyUnit,
        isBillableToClient: true,
        expenseDateGregorian: minus4G,
        expenseDateJalali: minus4J,
        status: 'RECORDED',
        notes: 'Paid to judicial valuation panel.',
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'ledger', 'led_e2e_1'],
      {
        entryId: 'led_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'INVOICE_ISSUED',
        direction: 'DEBIT',
        amount: 15_000_000,
        currencyUnit: firm.currencyUnit,
        invoiceId: 'inv_e2e_portal_1',
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        clientName: E2E_USERS.client.displayName,
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        gatewayMode: 'NONE',
        occurredDateJalali: todayJ,
        summary: 'Issued invoice INV-1405-201 for Sara Mohammadi',
        actorUid: E2E_USERS.owner.uid,
        actorName: E2E_USERS.owner.displayName,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'ledger', 'led_e2e_2'],
      {
        entryId: 'led_e2e_2',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        entryType: 'PAYMENT_RECEIVED',
        direction: 'CREDIT',
        amount: 8_000_000,
        currencyUnit: firm.currencyUnit,
        invoiceId: 'inv_e2e_paid_2',
        paymentId: 'pay_e2e_2',
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        clientName: E2E_USERS.client.displayName,
        linkedClientPortalUid: E2E_USERS.client.uid,
        clientVisible: true,
        gatewayMode: 'MANUAL',
        occurredDateJalali: todayJ,
        summary: 'Verified payment for invoice INV-1405-202',
        actorUid: E2E_USERS.owner.uid,
        actorName: E2E_USERS.owner.displayName,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
      },
    ],

    // AI Policies, Knowledge Base, AI Sessions, AI Drafts, Audit Logs
    [
      ['firms', firm.firmId, 'aiPolicies', 'default'],
      {
        policyId: 'default',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        aiEnabled: true,
        requireMatterConsent: true,
        requireLawyerApproval: true,
        allowPrivateFirmContext: true,
        allowOfficialLegalSources: true,
        allowInternetSources: false,
        retentionPolicy: 'ZERO_DATA_RETENTION',
        consentNoticeFa: DEFAULT_CONSENT_NOTICE_FA,
        updatedByUid: E2E_USERS.owner.uid,
        staffAccessUids: staffUids,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'knowledgeSources', 'ks_e2e_1'],
      {
        sourceId: 'ks_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'Civil Code Articles 219-230 Binding Force of Contracts',
        sourceType: 'STATUTE',
        sourceCategory: 'OFFICIAL_LEGAL',
        verificationStatus: 'VERIFIED_OFFICIAL_STATUTE',
        citationRef: 'Iranian Civil Code Art. 219-230',
        chunkCount: 1,
        charCount: 185,
        embeddingModel: 'gemini-embedding-001',
        embeddingDimensions: 8,
        isActive: true,
        verifiedByUid: E2E_USERS.owner.uid,
        verifiedByName: E2E_USERS.owner.displayName,
        verifiedAt: now,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'knowledgeChunks', 'kch_e2e_1'],
      {
        chunkId: 'kch_e2e_1',
        sourceId: 'ks_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        chunkIndex: 0,
        sourceTitle: 'Civil Code Articles 219-230 Binding Force of Contracts',
        sourceType: 'STATUTE',
        sourceCategory: 'OFFICIAL_LEGAL',
        verificationStatus: 'VERIFIED_OFFICIAL_STATUTE',
        citationRef: 'Civil Code Art. 219',
        textContent:
          'Contracts concluded in accordance with law are binding upon the contracting parties and their legal successors unless rescinded by mutual consent or statutory cause.',
        normalizedKeywords: ['contract', 'binding', 'civil code', 'rescission'],
        tokenEstimate: 36,
        embeddingModel: 'gemini-embedding-001',
        embeddingDimensions: 8,
        embeddingVector: [0.24, 0.51, 0.12, 0.67, 0.33, 0.19, 0.44, 0.28],
        isActive: true,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'aiSessions', 'ais_e2e_1'],
      {
        sessionId: 'ais_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'Rescission Remedies & Force Majeure Analysis',
        taskMode: 'LEGAL_QNA',
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        consentAcknowledged: true,
        lastModelName: 'gemini-2.5-flash',
        messageCount: 1,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'aiDrafts', 'aid_e2e_1'],
      {
        draftId: 'aid_e2e_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: 'Statement of Claim for Supply Delay Damages',
        documentType: 'PETITION',
        matterId: 'mat_e2e_portal_1',
        matterInternalRef: 'SIN-1405-101',
        matterTitle: 'Commercial Supply Contract Arbitration',
        status: 'PENDING_LAWYER_REVIEW',
        currentVersionNumber: 1,
        currentVersionId: 'aidv_e2e_1',
        currentContent:
          'To the Commercial Arbitration Panel: On behalf of Claimant Sara Mohammadi and pursuant to Article 220 of the Civil Code, Claimant respectfully requests specific performance and delay damages.',
        enabledSources: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL'],
        modelName: 'gemini-2.5-flash',
        needsHumanReview: true,
        staffAccessUids: staffUids,
        createdByUid: E2E_USERS.owner.uid,
        createdByName: E2E_USERS.owner.displayName,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      ['firms', firm.firmId, 'auditLogs', 'aud_e2e_seed_1'],
      {
        logId: 'aud_e2e_seed_1',
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid: E2E_USERS.owner.uid,
        action: 'E2E_FIXTURE_SEEDED',
        resourceType: 'FIRM',
        resourceId: firm.firmId,
        outcome: 'SUCCESS',
        summary: 'Initialized isolated E2E firm workspace fixtures.',
        createdAt: now,
      },
    ],
  ];

  for (const [segments, payload] of writes) {
    await writeEmulatorDoc(segments, payload);
  }

  return {
    tokens: {
      owner: ownerToken,
      lawyer: lawyerToken,
      client: clientToken,
      otherFirmOwner: otherToken,
    },
  };
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('seedEmulatorFixtures.ts');

if (isCliEntry) {
  const reset = process.argv.includes('--reset') || !process.argv.includes('--no-reset');
  seedAllEmulatorFixtures({ reset })
    .then(({ tokens }) => {
      console.log(
        JSON.stringify(
          {
            ok: true,
            projectId: firebaseConfig.projectId,
            databaseId: firebaseConfig.firestoreDatabaseId,
            authEmulator: AUTH_EMULATOR_ORIGIN,
            firestoreEmulator: FIRESTORE_EMULATOR_ORIGIN,
            users: Object.fromEntries(
              Object.entries(E2E_USERS).map(([k, v]) => [
                k,
                { uid: v.uid, email: v.email, tokenLength: tokens[k as keyof typeof E2E_USERS].length },
              ]),
            ),
          },
          null,
          2,
        ),
      );
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
