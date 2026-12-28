import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type {
  CalendarEventDoc,
  LegalDeadlineDoc,
  MatterTaskDoc,
} from './scheduleService.ts';

export interface FirmScheduleState {
  loading: boolean;
  error: string | null;
  tasks: MatterTaskDoc[];
  deadlines: LegalDeadlineDoc[];
  calendarEvents: CalendarEventDoc[];
}

export function useFirmSchedule(audience: 'staff' | 'portal' = 'staff'): FirmScheduleState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const i18n = useOptionalI18n();
  const locale: LocaleMode = i18n?.locale ?? 'fa';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<MatterTaskDoc[]>([]);
  const [deadlines, setDeadlines] = useState<LegalDeadlineDoc[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventDoc[]>([]);

  const isStaff = Boolean(
    activeMembership && activeMembership.status === 'ACTIVE' && isStaffRoleList(activeMembership.roles),
  );
  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      (audience === 'staff' && !isStaff)
    ) {
      setTasks([]);
      setDeadlines([]);
      setCalendarEvents([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const clientVisibleQuery = (subcollection: string) =>
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, subcollection),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(200),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, subcollection),
              where('firmOwnerUid', '==', user.uid),
              limit(200),
            )
          : query(
              collection(db, 'firms', firmId, subcollection),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(200),
            );

    const onScheduleErr = (sub: string) => (err: unknown) => {
      console.error(`[useFirmSchedule] listener error on ${sub}`, err);
      setError(localizeErrorMessage(err, locale, 'schedule.syncErr'));
      setLoading(false);
    };

    let unsubTasks: (() => void) | undefined;
    if (audience === 'staff') {
      const tasksQuery = isOwner
        ? query(collection(db, 'firms', firmId, 'tasks'), where('firmOwnerUid', '==', user.uid), limit(200))
        : query(
            collection(db, 'firms', firmId, 'tasks'),
            where('staffAccessUids', 'array-contains', user.uid),
            limit(200),
          );

      unsubTasks = onSnapshot(
        tasksQuery,
        (snap) => {
          const list = snap.docs.map((d) => d.data() as MatterTaskDoc);
          list.sort((a, b) => a.dueDateGregorian.localeCompare(b.dueDateGregorian));
          setTasks(list);
          setLoading(false);
        },
        onScheduleErr('tasks'),
      );
    } else {
      setTasks([]);
    }

    const unsubDeadlines = onSnapshot(
      clientVisibleQuery('deadlines'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as LegalDeadlineDoc);
        list.sort((a, b) => a.dueDateGregorian.localeCompare(b.dueDateGregorian));
        setDeadlines(list);
      },
      onScheduleErr('deadlines'),
    );

    const unsubCalendar = onSnapshot(
      clientVisibleQuery('calendarEvents'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CalendarEventDoc);
        list.sort((a, b) => {
          const dCmp = a.dateGregorian.localeCompare(b.dateGregorian);
          return dCmp !== 0 ? dCmp : a.startTime.localeCompare(b.startTime);
        });
        setCalendarEvents(list);
        setLoading(false);
      },
      onScheduleErr('calendarEvents'),
    );

    return () => {
      unsubTasks?.();
      unsubDeadlines();
      unsubCalendar();
    };
  }, [authReady, user, activeFirm, isActiveMember, isStaff, audience, locale]);

  return {
    loading,
    error,
    tasks,
    deadlines,
    calendarEvents,
  };
}
