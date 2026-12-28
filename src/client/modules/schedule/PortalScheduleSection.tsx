import React from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';
import {
  getCalendarEventKindLabel,
  getCalendarEventStatusLabel,
  getDeadlineStatusLabel,
} from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useFirmSchedule } from './useFirmSchedule.ts';

export function PortalScheduleSection() {
  const { user, activeFirm, activeMembership } = useAuth();
  const { locale, t, formatDigits } = useI18n();
  const { loading, calendarEvents, deadlines } = useFirmSchedule('portal');

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  if (loading) {
    return <LoadingState label={t('schedule.portal.loading')} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-4 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('schedule.portal.eventsTitleCount', { count: calendarEvents.length })}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              {t('schedule.portal.eventsSubtitle')}
            </p>
          </div>
          <Calendar className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
        </div>

        {calendarEvents.length === 0 ? (
          <EmptyState
            title={t('schedule.portal.eventsEmptyTitle')}
            description={t('schedule.portal.eventsEmptyDesc')}
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
            {calendarEvents.map((ev) => (
              <div key={ev.eventId} className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                      {ev.title}
                    </span>
                    <TestDataBadge id={ev.eventId} />
                    <StatusBadge
                      tone={ev.status === 'COMPLETED' ? 'success' : ev.status === 'CANCELLED' ? 'danger' : 'info'}
                      label={getCalendarEventStatusLabel(ev.status, locale)}
                    />
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {t('schedule.portal.eventMeta', {
                      kind: getCalendarEventKindLabel(ev.eventKind, locale),
                      lawyer: ev.assignedLawyerName,
                    })}
                    {ev.location ? (
                      <span className="inline-flex items-center gap-1 ms-2">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {ev.location}
                      </span>
                    ) : null}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {formatDigits(ev.dateJalali)} ·{' '}
                  {t('schedule.cal.timeRange', {
                    start: formatDigits(ev.startTime),
                    end: formatDigits(ev.endTime),
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-4 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('schedule.portal.deadlinesTitleCount', { count: deadlines.length })}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              {t('schedule.portal.deadlinesSubtitle')}
            </p>
          </div>
          <Clock className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
        </div>

        {deadlines.length === 0 ? (
          <EmptyState
            title={t('schedule.portal.deadlinesEmptyTitle')}
            description={t('schedule.portal.deadlinesEmptyDesc')}
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
            {deadlines.map((d) => (
              <div key={d.deadlineId} className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">{d.title}</p>
                    <TestDataBadge id={d.deadlineId} />
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t('schedule.portal.matterRefLine', {
                      ref: d.matterInternalRef,
                      title: d.matterTitle,
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {formatDigits(d.dueDateJalali)}
                  </span>
                  <StatusBadge
                    tone={d.status === 'MET' ? 'success' : d.status === 'MISSED' ? 'danger' : 'info'}
                    label={getDeadlineStatusLabel(d.status, locale)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
