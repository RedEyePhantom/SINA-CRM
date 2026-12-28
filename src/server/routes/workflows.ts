import { Router } from 'express';
import {
  workflowClientTransitionSchema,
  workflowConflictReviewSchema,
  workflowConflictRunSchema,
  workflowConsultationConvertSchema,
  workflowConsultationCreateSchema,
  workflowConsultationRescheduleSchema,
  workflowConsultationStatusSchema,
  workflowDeadlineCreateSchema,
  workflowDeadlineVerifySchema,
  workflowInquiryCreateSchema,
  workflowMatterCreateSchema,
  workflowMatterTransitionSchema,
  workflowNotificationEmitSchema,
  workflowTaskActionSchema,
  workflowTaskCreateSchema,
} from '../../shared/workflow/workflowTypes.ts';
import {
  createFirestoreRestAuthorizationStore,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import { type SessionRevocationStore } from '../lib/sessionRevocation.ts';
import { defaultWorkflowEngine, type WorkflowEngine } from '../lib/workflowStore.ts';
import {
  asyncRouteHandler,
  authorizeFirmRequest,
  type FirmAuthorizedRequest,
} from '../middleware/authorizeFirmOperation.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createRequireFirebaseAuth,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

function getActorDisplayName(req: FirmAuthorizedRequest): string {
  const email = req.authUser?.email?.trim();
  const name = (req.authUser as { name?: string } | undefined)?.name?.trim();
  return name || email || req.authUser?.uid || 'کاربر موسسه';
}

function getHeaderIdempotencyKey(req: FirmAuthorizedRequest): string | undefined {
  const raw = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key'];
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function requireValidParamId(value: string | undefined, label: string): string {
  const clean = (value ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(clean)) {
    throw new AppHttpError(400, 'INVALID_RESOURCE_ID', `${label} معتبر نیست.`);
  }
  return clean;
}

function parseOrThrow<T>(
  parsed: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } },
): T {
  if (!parsed.success) {
    throw new AppHttpError(
      400,
      'VALIDATION_FAILED',
      parsed.error.issues[0]?.message ?? 'اطلاعات ارسالی معتبر نیست.',
    );
  }
  return parsed.data;
}

export function createWorkflowsRouter(
  verifyToken?: TokenVerifier,
  revocationStore?: SessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
  workflowEngine: WorkflowEngine = defaultWorkflowEngine,
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(
    verifyToken,
    revocationStore,
    authorizationStore,
  );

  // 1. Client Intake / Inquiry creation with duplicate check + optional conflict screening queue
  router.post(
    '/workflows/inquiries',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowInquiryCreateSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.inquiries.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.createInquiry(authCtx, getActorDisplayName(req), input);
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 2. Client Lifecycle Transition (enforces cleared conflict check before engagement/active)
  router.post(
    '/workflows/clients/:clientId/transition',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const clientId = requireValidParamId(req.params.clientId, 'شناسه موکل');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowClientTransitionSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.clients.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.transitionClientLifecycle(
        authCtx,
        getActorDisplayName(req),
        clientId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 3. Conflict Screening (always enters PENDING_HUMAN_REVIEW; never auto-declares conflict)
  router.post(
    '/workflows/conflicts/run',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConflictRunSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.conflicts.run'],
        requireStaff: true,
      });
      const data = await workflowEngine.runConflictCheck(authCtx, getActorDisplayName(req), input);
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 4. Conflict Human Review Decision
  router.post(
    '/workflows/conflicts/:checkId/review',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const checkId = requireValidParamId(req.params.checkId, 'شناسه بررسی تعارض');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConflictReviewSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.conflicts.review'],
        requireStaff: true,
      });
      const data = await workflowEngine.reviewConflictCheck(
        authCtx,
        getActorDisplayName(req),
        checkId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 5. Consultation Scheduling (atomic 15-min slot locks + hours/holiday validation)
  router.post(
    '/workflows/consultations',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConsultationCreateSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.consultations.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.scheduleConsultation(
        authCtx,
        getActorDisplayName(req),
        input,
      );
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 6. Consultation Reschedule
  router.post(
    '/workflows/consultations/:consultationId/reschedule',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const consultationId = requireValidParamId(req.params.consultationId, 'شناسه مشاوره');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConsultationRescheduleSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.consultations.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.rescheduleConsultation(
        authCtx,
        getActorDisplayName(req),
        consultationId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 7. Consultation Status (cancel/no-show releases atomic slot locks)
  router.post(
    '/workflows/consultations/:consultationId/status',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const consultationId = requireValidParamId(req.params.consultationId, 'شناسه مشاوره');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConsultationStatusSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.consultations.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.updateConsultationStatus(
        authCtx,
        getActorDisplayName(req),
        consultationId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 8. Consultation Conversion to Client (strictly requires CLEARED conflict check doc)
  router.post(
    '/workflows/consultations/:consultationId/convert',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const consultationId = requireValidParamId(req.params.consultationId, 'شناسه مشاوره');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowConsultationConvertSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['crm.clients.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.convertConsultation(
        authCtx,
        getActorDisplayName(req),
        consultationId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 9. Matter Creation (atomic sequential firm-scoped ref counter + conflict gate)
  router.post(
    '/workflows/matters',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowMatterCreateSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['matter.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.createMatter(authCtx, getActorDisplayName(req), input);
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 10. Matter State Transition
  router.post(
    '/workflows/matters/:matterId/transition',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const matterId = requireValidParamId(req.params.matterId, 'شناسه پرونده');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowMatterTransitionSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['matter.transition'],
        requireStaff: true,
      });
      const data = await workflowEngine.transitionMatter(
        authCtx,
        getActorDisplayName(req),
        matterId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 11. Deadline Calculation (always unverified until human lawyer verification)
  router.post(
    '/workflows/deadlines',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowDeadlineCreateSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['calendar.write', 'tasks.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.createDeadline(authCtx, getActorDisplayName(req), input);
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 12. Deadline Human Verification (strictly deadlines.verify)
  router.post(
    '/workflows/deadlines/:deadlineId/verify',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const deadlineId = requireValidParamId(req.params.deadlineId, 'شناسه مهلت');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowDeadlineVerifySchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['deadlines.verify'],
        requireStaff: true,
      });
      const data = await workflowEngine.verifyDeadline(
        authCtx,
        getActorDisplayName(req),
        deadlineId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 13. Task Creation
  router.post(
    '/workflows/tasks',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowTaskCreateSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['tasks.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.createTask(authCtx, getActorDisplayName(req), input);
      res.status(data.idempotentReplay ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 14. Task Complete (idempotent recurring task rollover)
  router.post(
    '/workflows/tasks/:taskId/complete',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const taskId = requireValidParamId(req.params.taskId, 'شناسه وظیفه');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowTaskActionSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['tasks.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.completeTask(
        authCtx,
        getActorDisplayName(req),
        taskId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 15. Task Overdue Escalation
  router.post(
    '/workflows/tasks/:taskId/escalate',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const taskId = requireValidParamId(req.params.taskId, 'شناسه وظیفه');
      const body = { ...(req.body ?? {}) };
      if (!body.idempotencyKey) {
        const hdr = getHeaderIdempotencyKey(req);
        if (hdr) body.idempotencyKey = hdr;
      }
      const input = parseOrThrow(workflowTaskActionSchema.safeParse(body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: ['tasks.write'],
        requireStaff: true,
      });
      const data = await workflowEngine.escalateTask(
        authCtx,
        getActorDisplayName(req),
        taskId,
        input,
      );
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 16. Deterministic In-App Notification Emission
  router.post(
    '/workflows/notifications/emit',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const input = parseOrThrow(workflowNotificationEmitSchema.safeParse(req.body));
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: input.firmId,
        requiredAnyPermissions: [
          'crm.inquiries.write',
          'crm.conflicts.review',
          'matter.write',
          'tasks.write',
          'messages.client.write',
        ],
        requireStaff: true,
      });
      const data = await workflowEngine.emitNotification(authCtx, input);
      res.status(data.deduplicated ? 200 : 201).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 17. Live Authorized Work Queues (staff only)
  router.get(
    '/workflows/queues',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const firmId = requireValidParamId(
        typeof req.query.firmId === 'string' ? req.query.firmId : undefined,
        'شناسه موسسه',
      );
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId,
        requiredAnyPermissions: [
          'matter.read',
          'crm.clients.read',
          'crm.inquiries.read',
          'tasks.read',
        ],
        requireStaff: true,
      });
      const data = await workflowEngine.getWorkQueues(authCtx);
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  // 18. Strict Client Portal Summary (only explicitly shared records linked to authenticated client UID)
  router.get(
    '/workflows/portal-summary',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const firmId = requireValidParamId(
        typeof req.query.firmId === 'string' ? req.query.firmId : undefined,
        'شناسه موسسه',
      );
      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId,
        requiredAnyPermissions: ['client.portal.access', 'matter.read'],
        requireStaff: false,
      });
      const requestedUid =
        typeof req.query.clientUid === 'string' && req.query.clientUid.trim()
          ? requireValidParamId(req.query.clientUid, 'شناسه موکل')
          : authCtx.uid;

      const isClientOnly = !authCtx.membership.roles.some((r) => r !== 'CLIENT');
      if (isClientOnly && requestedUid !== authCtx.uid) {
        throw new AppHttpError(
          403,
          'PORTAL_ACCESS_DENIED',
          'شما تنها مجاز به مشاهده خلاصه پرونده‌های متصل به حساب خود هستید.',
        );
      }

      const data = await workflowEngine.getPortalSummary(authCtx, requestedUid);
      res.status(200).json({ ...data, traceId: req.traceId ?? null });
    }),
  );

  return router;
}
