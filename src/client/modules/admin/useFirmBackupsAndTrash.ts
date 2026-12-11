import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import type {
  BackupMetadataRecord,
  TrashEntryRecord,
} from '../../../shared/admin/dataLifecycle.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';

export interface TrashEntryItem extends TrashEntryRecord {
  deletedAt?: Timestamp;
}

export interface BackupMetadataItem extends BackupMetadataRecord {
  createdAt?: Timestamp;
}

function toMillis(ts?: Timestamp): number {
  return ts ? ts.toMillis() : 0;
}

export function useFirmBackupsAndTrash(enabled = true) {
  const { user, activeFirm } = useAuth();
  const [trashEntries, setTrashEntries] = useState<TrashEntryItem[]>([]);
  const [backups, setBackups] = useState<BackupMetadataItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled || !user || !activeFirm) {
      setTrashEntries([]);
      setBackups([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let trashReady = false;
    let backupsReady = false;
    const markReady = () => {
      if (trashReady && backupsReady) {
        setLoading(false);
      }
    };

    const trashQ = query(
      collection(db, 'firms', activeFirm.firmId, 'trash'),
      where('staffAccessUids', 'array-contains', user.uid),
      limit(100),
    );
    const backupsQ = query(
      collection(db, 'firms', activeFirm.firmId, 'backups'),
      where('staffAccessUids', 'array-contains', user.uid),
      limit(100),
    );

    const unsubTrash = onSnapshot(
      trashQ,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as TrashEntryItem)
          .sort((a, b) => toMillis(b.deletedAt) - toMillis(a.deletedAt));
        setTrashEntries(list);
        trashReady = true;
        markReady();
      },
      () => {
        setTrashEntries([]);
        trashReady = true;
        markReady();
      },
    );

    const unsubBackups = onSnapshot(
      backupsQ,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as BackupMetadataItem)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setBackups(list);
        backupsReady = true;
        markReady();
      },
      () => {
        setBackups([]);
        backupsReady = true;
        markReady();
      },
    );

    return () => {
      unsubTrash();
      unsubBackups();
    };
  }, [enabled, user, activeFirm]);

  return {
    trashEntries,
    backups,
    loading,
  };
}
