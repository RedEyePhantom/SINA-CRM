import React, { useState } from 'react';
import {
  checkDeletionDependencies,
  TRASH_RESOURCE_LABELS_FA,
  type DependencyCheckResult,
  type DependencyContext,
  type TrashEntryRecord,
  type TrashResourceType,
} from '../../../shared/admin/dataLifecycle.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { ConfirmDialog } from '../../design-system/ConfirmDialog.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import {
  restoreFromTrash,
  softDeleteRecordToTrash,
} from './dataManagementService.ts';

export interface DeleteTargetRequest {
  resourceType: TrashResourceType;
  collectionPath: string;
  docId: string;
  title: string;
  subtitle?: string;
  record: Record<string, unknown>;
  dependencyContext?: DependencyContext;
}

export function useTrashableDelete(onDeleted?: (deleted: DeleteTargetRequest) => void) {
  const { user, profile, activeFirm } = useAuth();
  const { notify } = useToast();

  const [target, setTarget] = useState<DeleteTargetRequest | null>(null);
  const [depResult, setDepResult] = useState<DependencyCheckResult | null>(null);
  const [deleting, setDeleting] = useState(false);

  const requestDelete = (req: DeleteTargetRequest) => {
    const check = checkDeletionDependencies(
      req.resourceType,
      req.record,
      req.dependencyContext ?? {},
    );
    setTarget(req);
    setDepResult(check);
  };

  const closeDialog = () => {
    if (!deleting) {
      setTarget(null);
      setDepResult(null);
    }
  };

  const handleConfirm = async () => {
    if (!target || !user || !activeFirm) return;
    setDeleting(true);
    try {
      const deletedReq = target;
      const actorName = profile?.displayName ?? user.displayName ?? user.email ?? 'کاربر سامانه';
      const { trashId } = await softDeleteRecordToTrash({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        resourceType: target.resourceType,
        collectionPath: target.collectionPath,
        docId: target.docId,
        title: target.title,
        subtitle: target.subtitle,
        record: target.record,
        dependencyContext: target.dependencyContext,
      });

      const entrySnapshot: TrashEntryRecord = {
        trashId,
        firmId: activeFirm.firmId,
        firmOwnerUid: activeFirm.ownerUid,
        resourceType: target.resourceType,
        collectionPath: target.collectionPath,
        originalId: target.docId,
        title: target.title,
        subtitle: target.subtitle,
        isTestData: target.docId.startsWith('td_'),
        payloadJson: '',
        deletedByUid: user.uid,
        deletedByName: actorName,
        staffAccessUids: [activeFirm.ownerUid, user.uid],
        createdByUid: user.uid,
      };

      const label = TRASH_RESOURCE_LABELS_FA[target.resourceType];
      const deletedTitle = target.title;
      setTarget(null);
      setDepResult(null);
      onDeleted?.(deletedReq);

      // Build restore payload dynamically from server-stored trash entry if Undo is clicked
      notify({
        tone: 'success',
        title: `${label} به سطل بازیافت منتقل شد`,
        description: `«${deletedTitle}» قابل بازیابی از سطل بازیافت در تنظیمات است.`,
        action: {
          label: 'بازگردانی فوری',
          onClick: async () => {
            try {
              const { doc: fsDoc, getDoc } = await import('firebase/firestore');
              const { db } = await import('../../lib/firebase.ts');
              const snap = await getDoc(
                fsDoc(db, 'firms', activeFirm.firmId, 'trash', trashId),
              );
              if (snap.exists()) {
                await restoreFromTrash(
                  activeFirm,
                  user.uid,
                  snap.data() as TrashEntryRecord,
                );
                notify({
                  tone: 'success',
                  title: 'رکورد بازگردانی شد',
                  description: `«${deletedTitle}» به جای خود بازگشت.`,
                });
              } else {
                void entrySnapshot;
              }
            } catch (err) {
              notify({
                tone: 'error',
                title: 'خطا در بازگردانی',
                description: err instanceof Error ? err.message : 'از بخش تنظیمات > سطل بازیافت بازیابی کنید.',
              });
            }
          },
        },
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: 'حذف انجام نشد',
        description: error instanceof Error ? error.message : 'خطا در انتقال رکورد به سطل بازیافت.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const DeleteConfirmModal = (
    <ConfirmDialog
      open={Boolean(target)}
      onClose={closeDialog}
      onConfirm={handleConfirm}
      loading={deleting}
      title={
        target
          ? `حذف ${TRASH_RESOURCE_LABELS_FA[target.resourceType]}`
          : 'تأیید حذف'
      }
      description={
        target
          ? `آیا از حذف «${target.title}» مطمئن هستید؟ این مورد به سطل بازیافت منتقل می‌شود و قابل بازیابی خواهد بود.`
          : ''
      }
      blockingReasons={depResult?.blockingReasons ?? []}
      warningNotes={depResult?.warningNotes ?? []}
      confirmLabel="تأیید و انتقال به سطل بازیافت"
    />
  );

  return {
    requestDelete,
    DeleteConfirmModal,
  };
}
