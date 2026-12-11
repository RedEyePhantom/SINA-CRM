import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

describe('Firebase Blueprint and Firestore Security Rules Invariants', () => {
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  it('declares explicit Firestore rules for every blueprint collection', () => {
    const paths = Object.keys(blueprint.firestore);
    expect(paths).toEqual([
      '/users/{userId}',
      '/users/{userId}/private/{docId}',
      '/users/{userId}/sessions/{sessionId}',
      '/users/{userId}/revocations/{revocationId}',
      '/users/{userId}/memberships/{firmId}',
      '/users/{userId}/auditLogs/{logId}',
      '/firms/{firmId}',
      '/firms/{firmId}/memberships/{memberUid}',
      '/firms/{firmId}/auditLogs/{logId}',
      '/firms/{firmId}/settings/{docId}',
      '/firms/{firmId}/departments/{departmentId}',
      '/firms/{firmId}/holidays/{holidayId}',
      '/firms/{firmId}/clients/{clientId}',
      '/firms/{firmId}/inquiries/{inquiryId}',
      '/firms/{firmId}/opposingParties/{partyId}',
      '/firms/{firmId}/conflictChecks/{checkId}',
      '/firms/{firmId}/consultations/{consultationId}',
      '/firms/{firmId}/matters/{matterId}',
      '/firms/{firmId}/matters/{matterId}/proceedings/{proceedingId}',
      '/firms/{firmId}/matters/{matterId}/caseReferences/{referenceId}',
      '/firms/{firmId}/matters/{matterId}/parties/{partyId}',
      '/firms/{firmId}/matters/{matterId}/events/{eventId}',
      '/firms/{firmId}/matters/{matterId}/notes/{noteId}',
      '/firms/{firmId}/tasks/{taskId}',
      '/firms/{firmId}/deadlines/{deadlineId}',
      '/firms/{firmId}/calendarEvents/{eventId}',
      '/firms/{firmId}/documents/{docId}',
      '/firms/{firmId}/documents/{docId}/versions/{versionId}',
      '/firms/{firmId}/documents/{docId}/versions/{versionId}/chunks/{chunkId}',
      '/firms/{firmId}/documents/{docId}/ocrRecords/{ocrId}',
      '/firms/{firmId}/threads/{threadId}',
      '/firms/{firmId}/threads/{threadId}/messages/{messageId}',
      '/firms/{firmId}/notifications/{notificationId}',
      '/firms/{firmId}/notificationPrefs/{prefUid}',
      '/firms/{firmId}/invoices/{invoiceId}',
      '/firms/{firmId}/installments/{installmentId}',
      '/firms/{firmId}/payments/{paymentId}',
      '/firms/{firmId}/paymentSessions/{sessionId}',
      '/firms/{firmId}/expenses/{expenseId}',
      '/firms/{firmId}/ledger/{entryId}',
      '/firms/{firmId}/aiPolicies/{policyId}',
      '/firms/{firmId}/aiSessions/{sessionId}',
      '/firms/{firmId}/aiSessions/{sessionId}/messages/{messageId}',
      '/firms/{firmId}/aiUsageLogs/{logId}',
      '/firms/{firmId}/knowledgeSources/{sourceId}',
      '/firms/{firmId}/knowledgeChunks/{chunkId}',
      '/firms/{firmId}/aiDrafts/{draftId}',
      '/firms/{firmId}/aiDrafts/{draftId}/versions/{versionId}',
      '/firms/{firmId}/trash/{trashId}',
      '/firms/{firmId}/backups/{backupId}',
      '/firms/{firmId}/backups/{backupId}/chunks/{chunkId}',
      '/invitations/{invitationId}',
      '/systemAdmins/{adminUid}',
    ]);

    expect(rulesText).toContain('match /systemAdmins/{adminUid}');
    expect(rulesText).toContain('match /users/{userId}');
    expect(rulesText).toContain('match /private/{docId}');
    expect(rulesText).toContain('match /sessions/{sessionId}');
    expect(rulesText).toContain('match /revocations/{revocationId}');
    expect(rulesText).toContain('isValidUserRevocation(');
    expect(rulesText).toContain('match /memberships/{firmId}');
    expect(rulesText).toContain('match /auditLogs/{logId}');
    expect(rulesText).toContain('match /firms/{firmId}');
    expect(rulesText).toContain('match /memberships/{memberUid}');
    expect(rulesText).toContain('match /settings/{docId}');
    expect(rulesText).toContain('match /departments/{departmentId}');
    expect(rulesText).toContain('match /holidays/{holidayId}');
    expect(rulesText).toContain('match /clients/{clientId}');
    expect(rulesText).toContain('match /inquiries/{inquiryId}');
    expect(rulesText).toContain('match /opposingParties/{partyId}');
    expect(rulesText).toContain('match /conflictChecks/{checkId}');
    expect(rulesText).toContain('match /consultations/{consultationId}');
    expect(rulesText).toContain('match /matters/{matterId}');
    expect(rulesText).toContain('match /proceedings/{proceedingId}');
    expect(rulesText).toContain('match /caseReferences/{referenceId}');
    expect(rulesText).toContain('match /parties/{partyId}');
    expect(rulesText).toContain('match /events/{eventId}');
    expect(rulesText).toContain('match /notes/{noteId}');
    expect(rulesText).toContain('match /tasks/{taskId}');
    expect(rulesText).toContain('match /deadlines/{deadlineId}');
    expect(rulesText).toContain('match /calendarEvents/{eventId}');
    expect(rulesText).toContain('match /documents/{docId}');
    expect(rulesText).toContain('match /versions/{versionId}');
    expect(rulesText).toContain('match /chunks/{chunkId}');
    expect(rulesText).toContain('match /ocrRecords/{ocrId}');
    expect(rulesText).toContain('match /threads/{threadId}');
    expect(rulesText).toContain('match /messages/{messageId}');
    expect(rulesText).toContain('match /notifications/{notificationId}');
    expect(rulesText).toContain('match /notificationPrefs/{prefUid}');
    expect(rulesText).toContain('match /invoices/{invoiceId}');
    expect(rulesText).toContain('match /installments/{installmentId}');
    expect(rulesText).toContain('match /payments/{paymentId}');
    expect(rulesText).toContain('match /paymentSessions/{sessionId}');
    expect(rulesText).toContain('match /expenses/{expenseId}');
    expect(rulesText).toContain('match /ledger/{entryId}');
    expect(rulesText).toContain('match /aiPolicies/{policyId}');
    expect(rulesText).toContain('match /aiSessions/{sessionId}');
    expect(rulesText).toContain('match /aiUsageLogs/{logId}');
    expect(rulesText).toContain('match /knowledgeSources/{sourceId}');
    expect(rulesText).toContain('match /knowledgeChunks/{chunkId}');
    expect(rulesText).toContain('match /aiDrafts/{draftId}');
    expect(rulesText).toContain('match /trash/{trashId}');
    expect(rulesText).toContain('match /backups/{backupId}');
    expect(rulesText).toContain('match /invitations/{invitationId}');
  });

  it('enforces global default-deny and verified-user gates', () => {
    expect(rulesText).toMatch(/match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain('match /test/connection');
    expect(rulesText).toContain('allow list, write: if false;');
  });

  it('prevents get() or exists() lookups inside allow list rules (Pillar 8)', () => {
    const listRuleMatches = [...rulesText.matchAll(/allow list:\s*if\s*([^;]+);/g)];
    expect(listRuleMatches.length).toBeGreaterThan(0);

    for (const match of listRuleMatches) {
      const ruleBody = match[1] ?? '';
      expect(ruleBody).not.toContain('get(');
      expect(ruleBody).not.toContain('exists(');
    }
  });

  it('enforces Dirty Dozen, Phase 3 CRM, and Phase 4 Matter/Internal Notes security invariants', () => {
    // Audit logs cannot ever be updated or deleted; financial/version/OCR/timeline/usage logs forbid updates
    const immutableCount = (rulesText.match(/allow update, delete: if false;/g) ?? []).length;
    expect(immutableCount).toBeGreaterThanOrEqual(2);
    const updateLockedCount = (rulesText.match(/allow update: if false;/g) ?? []).length;
    expect(updateLockedCount).toBeGreaterThanOrEqual(8);
    expect(rulesText).toContain('isValidTrashEntry(');
    expect(rulesText).toContain('isValidFirmBackup(');
    expect(rulesText).toContain('isValidFirmBackupChunk(');

    // Invitations cannot mint FIRM_OWNER and role escalation is blocked on accept
    expect(rulesText).toContain("!incoming().roles.hasAny(['FIRM_OWNER'])");
    expect(rulesText).toContain('.data.roles == incoming().roles');
    expect(rulesText).toContain('.data.inviteeEmail == request.auth.token.email');

    // Phase 3: CLIENT role excluded from staff CRM & conflict checks require human review
    expect(rulesText).toContain('function isStaffFirmMember(firmId)');
    expect(rulesText).toContain('function canWriteCrm(firmId)');
    expect(rulesText).toContain('function canReviewConflict(firmId)');
    expect(rulesText).toContain("incoming().reviewStatus == 'PENDING_HUMAN_REVIEW'");
    expect(rulesText).toContain("incoming().reviewStatus in ['CLEARED', 'CONFIRMED_CONFLICT']");

    // Phase 4: Strict Matter state machine, transition reason, and INTERNAL_STAFF_ONLY notes
    expect(rulesText).toContain('function canWriteMatter(firmId)');
    expect(rulesText).toContain('function canTransitionMatter(firmId)');
    expect(rulesText).toContain('function isAllowedMatterTransition(prevStatus, nextStatus)');
    expect(rulesText).toContain('function requiresMatterTransitionReason(prevStatus, nextStatus)');
    expect(rulesText).toContain("incoming().visibility == 'INTERNAL_STAFF_ONLY'");
    expect(rulesText).toContain('isValidMatterInternalNote(');

    // Phase 5: Tasks, Calculated Deadlines Verification & Calendar Window Invariants
    expect(rulesText).toContain('function canWriteTask(firmId)');
    expect(rulesText).toContain('function canWriteSchedule(firmId)');
    expect(rulesText).toContain('function canVerifyDeadline(firmId)');
    expect(rulesText).toContain("incoming().sourceType != 'CALCULATED' || incoming().isVerified == false");
    expect(rulesText).toContain('data.endTime > data.startTime');
    expect(rulesText).toContain('isValidMatterTask(');
    expect(rulesText).toContain('isValidLegalDeadline(');
    expect(rulesText).toContain('isValidCalendarEvent(');

    // Phase 6: Private Document Vault, Immutable Versions/Chunks & Staff-Only OCR
    expect(rulesText).toContain('function canWriteDocuments(firmId)');
    expect(rulesText).toContain('function canManageDocumentVisibility(firmId)');
    expect(rulesText).toContain('function canRunDocumentOcr(firmId)');
    expect(rulesText).toContain('function isAllowedDocumentMime(mime)');
    expect(rulesText).toContain('isValidFirmDocument(');
    expect(rulesText).toContain('isValidDocumentVersion(');
    expect(rulesText).toContain('isValidDocumentChunk(');
    expect(rulesText).toContain('isValidDocumentOcrRecord(');

    // Phase 7: Channel-Isolated Messaging, Read Receipts & Recipient Notifications
    expect(rulesText).toContain('function canAccessClientMessages(firmId)');
    expect(rulesText).toContain('function canWriteInternalMessages(firmId)');
    expect(rulesText).toContain('isValidMessageThread(');
    expect(rulesText).toContain('isValidThreadMessage(');
    expect(rulesText).toContain('isValidFirmNotification(');
    expect(rulesText).toContain('isValidNotificationPref(');
    expect(rulesText).toContain("affectedKeys().hasOnly(['readByUids'])");

    // Phase 8: Finance, Single-Currency Lock, Immutable Payments/Ledger & Atomic Sandbox Settlement
    expect(rulesText).toContain('function canReadFinance(firmId)');
    expect(rulesText).toContain('function canManageFinance(firmId)');
    expect(rulesText).toContain('isValidInvoice(');
    expect(rulesText).toContain('isValidInvoiceInstallment(');
    expect(rulesText).toContain('isValidPaymentRecord(');
    expect(rulesText).toContain('isValidPaymentSession(');
    expect(rulesText).toContain("existing().status == 'PENDING'");
    expect(rulesText).toContain("incoming().status == 'CONSUMED'");
    expect(rulesText).toContain('isValidCaseExpense(');
    expect(rulesText).toContain('isValidLedgerEntry(');
    expect(rulesText).toContain('incoming().currencyUnit == firmDoc(firmId).data.currencyUnit');
    expect(rulesText).toContain("incoming().paymentMethod == 'SANDBOX_GATEWAY'");

    // Phase 9: AI Governance Policy, Isolated Legal Assistant Sessions, Mandatory Human Approval & Usage Logs
    expect(rulesText).toContain('function canManageAiConfig(firmId)');
    expect(rulesText).toContain('function canUseAiAssistant(firmId)');
    expect(rulesText).toContain('function canApproveAiDraft(firmId)');
    expect(rulesText).toContain('function isAiEnabledForFirm(firmId)');
    expect(rulesText).toContain('isValidAiGovernancePolicy(');
    expect(rulesText).toContain('isValidAiAssistantSession(');
    expect(rulesText).toContain('isValidAiAssistantMessage(');
    expect(rulesText).toContain('isValidAiUsageLog(');
    expect(rulesText).toContain("incoming().reviewStatus == 'PENDING_LAWYER_REVIEW'");
    expect(rulesText).toContain('data.requireLawyerApproval == true');

    // Phase 10: Legal Knowledge Base, Verification Ceiling & Immutable Vectors
    expect(rulesText).toContain('function canVerifyKnowledge(firmId)');
    expect(rulesText).toContain('isValidKnowledgeSource(');
    expect(rulesText).toContain('isValidKnowledgeChunk(');
    expect(rulesText).toContain("incoming().verificationStatus in ['PENDING_VERIFICATION', 'UNVERIFIED_EXTERNAL']");
    expect(rulesText).toContain("affectedKeys().hasOnly([\n            'verificationStatus', 'isActive', 'staffAccessUids', 'updatedAt'\n          ])");

    // Phase 11: AI Legal Drafting, Atomic Version History & Two-Step Finalization Lock
    expect(rulesText).toContain('isValidAiDraft(');
    expect(rulesText).toContain('isValidAiDraftVersion(');
    expect(rulesText).toContain("incoming().status == 'PENDING_LAWYER_REVIEW'");
    expect(rulesText).toContain("existing().status != 'FINALIZED'");
    expect(rulesText).toContain("existing().status == 'APPROVED'");
    expect(rulesText).toContain("incoming().status == 'FINALIZED'");
    expect(rulesText).toContain('incoming().currentVersionNumber == existing().currentVersionNumber + 1');

    // Phase 13: Membership escalation/self-lockout guard, deadline verification tamper guard & portal visibility elevation locks
    expect(rulesText).toContain("memberUid != existing().firmOwnerUid && !incoming().roles.hasAny(['FIRM_OWNER'])");
    expect(rulesText).toContain("'FIRM_OWNER' in incoming().roles\n              && incoming().status == 'ACTIVE'");
    expect(rulesText).toContain("!incoming().diff(existing()).affectedKeys().hasAny(['verifiedByUid', 'verifiedByName', 'verifiedAt'])");
    const portalVisibilityLocks = (
      rulesText.match(/!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['client(?:Portal)?Visible', 'linkedClientPortalUid'\]\)/g) ?? []
    ).length;
    expect(portalVisibilityLocks).toBeGreaterThanOrEqual(4);

    // Onboarding & invitation atomic batch audit log creation
    expect(rulesText).toContain('existsAfter(/databases/$(database)/documents/firms/$(firmId))');

    // Server timestamps and strict field allowlists
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain('incoming().updatedAt == request.time');
    expect(rulesText).toContain('keys().hasOnly(');
    expect(rulesText).toContain('affectedKeys().hasOnly(');
  });

  it('enforces BOTH required fields (hasAll) AND strict field allowlists (hasOnly) across all Block 03-FIX validators', () => {
    const validatorsWithBothHasAllAndHasOnly = [
      'isValidUserProfile',
      'isValidUserPrivateInfo',
      'isValidUserSession',
      'isValidUserRevocation',
      'isValidFirm',
      'isValidFirmMembership',
      'isValidUserFirmLink',
      'isValidInvitation',
      'isValidAuditLog',
      'isValidClientRecord',
      'isValidConsultation',
      'isValidMatter',
      'isValidFirmDocument',
      'isValidInvoice',
      'isValidPaymentRecord',
      'isValidAiAssistantMessage',
      'isValidKnowledgeSource',
      'isValidKnowledgeChunk',
      'isValidAiDraft',
      'isValidTrashEntry',
      'isValidFirmBackup',
      'isValidFirmBackupChunk',
    ];

    for (const fnName of validatorsWithBothHasAllAndHasOnly) {
      const fnStart = rulesText.indexOf(`function ${fnName}(`);
      expect(fnStart, `${fnName} missing`).toBeGreaterThan(-1);
      const nextFnStart = rulesText.indexOf('\n    function ', fnStart + 10);
      const collectionStart = rulesText.indexOf('// --- Collection Rules ---');
      const endBound =
        nextFnStart > -1 && nextFnStart < collectionStart ? nextFnStart : collectionStart;
      const body = rulesText.slice(fnStart, endBound);
      expect(body, `${fnName} missing keys().hasAll`).toContain('keys().hasAll(');
      expect(body, `${fnName} missing keys().hasOnly`).toContain('keys().hasOnly(');
    }

    // Hardened revocation scope mutual exclusion & admin-only account suspension/reactivation
    expect(rulesText).toContain("revocationId.matches('^tok_[a-f0-9]{56}$')");
    expect(rulesText).toContain("&& !('accountSuspended' in data)");
    expect(rulesText).toContain("&& !('tokenHash' in data)");
    expect(rulesText).toContain('function isSystemAdmin()');
    expect(rulesText).toContain(
      "getAfter(/databases/$(database)/documents/users/$(userId)/revocations/account_state).data.accountSuspended == (incoming().accountStatus == 'SUSPENDED')",
    );
    expect(rulesText).toContain(
      '(existing().accountSuspended == true && incoming().accountSuspended == false)',
    );
    expect(rulesText).toContain('incoming().tokensValidAfterSec >= existing().tokensValidAfterSec');
    expect(rulesText).toContain('incoming().sessionVersion > existing().sessionVersion');
  });

  it('requires active /systemAdmins/{uid} Firestore record in isSystemAdmin() and never accepts platformAdmin claim alone (A1)', () => {
    const fnStart = rulesText.indexOf('function isSystemAdmin(');
    expect(fnStart).toBeGreaterThan(-1);
    const nextFnStart = rulesText.indexOf('\n    function ', fnStart + 10);
    const body = rulesText.slice(fnStart, nextFnStart);

    expect(body).not.toContain('platformAdmin');
    expect(body).toContain('exists(/databases/$(database)/documents/systemAdmins/$(request.auth.uid))');
    expect(body).toContain('get(/databases/$(database)/documents/systemAdmins/$(request.auth.uid)).data.active == true');
    expect(body).toContain('get(/databases/$(database)/documents/systemAdmins/$(request.auth.uid)).data.uid == request.auth.uid');
    expect(body).toContain("get(/databases/$(database)/documents/systemAdmins/$(request.auth.uid)).data.role == 'PLATFORM_SUPER_ADMIN'");
  });
});
