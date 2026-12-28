import React, { useState } from 'react';
import {
  checkDeletionDependencies,
  getTrashResourceLabel,
  type DependencyCheckResult,
  type DependencyContext,
  type TrashEntryRecord,
  type TrashResourceType,
} from '../../../shared/admin/dataLifecycle.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { ConfirmDialog } from '../../design-system/ConfirmDialog.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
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
  const { locale, t, localizeError } = useI18n();

  const [target, setTarget] = useState<DeleteTargetRequest | null>(null);
  const [depResult, setDepResult] = useState<DependencyCheckResult | null>(null);
  const [deleting, setDeleting] = useState(false);

  const requestDelete = (req: DeleteTargetRequest) => {
    const check = checkDeletionDependencies(
      req.resourceType,
      req.record,
      req.dependencyContext ?? {},
      locale,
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
      const actorName = profile?.displayName ?? user.displayName ?? user.email ?? t('trash.defaultActor');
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
        locale,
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

      const label = getTrashResourceLabel(target.resourceType, locale);
      const deletedTitle = target.title;
      setTarget(null);
      setDepResult(null);
      onDeleted?.(deletedReq);

      notify({
        tone: 'success',
        title: t('trash.movedTitle', { label }),
        description: t('trash.movedDesc', { title: deletedTitle }),
        action: {
          label: t('trash.undoBtn'),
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
                  locale,
                );
                notify({
                  tone: 'success',
                  title: t('trash.restoredTitle'),
                  description: t('trash.restoredDesc', { title: deletedTitle }),
                });
              } else {
                void entrySnapshot;
              }
            } catch (err) {
              notify({
                tone: 'error',
                title: t('trash.restoreErrTitle'),
                description: localizeError(err, 'trash.restoreErrDesc'),
              });
            }
          },
        },
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: t('trash.deleteErrTitle'),
        description: localizeError(error, 'trash.deleteErrDesc'),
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
          ? t('trash.confirmTitle', { label: getTrashResourceLabel(target.resourceType, locale) })
          : t('trash.confirmDefaultTitle')
      }
      description={
        target
          ? t('trash.confirmDesc', { title: target.title })
          : ''
      }
      blockingReasons={depResult?.blockingReasons ?? []}
      warningNotes={depResult?.warningNotes ?? []}
      confirmLabel={t('trash.confirmBtn')}
    />
  );

  return {
    requestDelete,
    DeleteConfirmModal,
  };
}
