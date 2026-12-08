import React from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';
import { toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  CALENDAR_EVENT_KIND_LABELS_FA,
  CALENDAR_EVENT_STATUS_LABELS_FA,
  DEADLINE_STATUS_LABELS_FA,
} from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useFirmSchedule } from './useFirmSchedule.ts';

export function PortalScheduleSection() {
  const { user, activeFirm, activeMembership } = useAuth();
  const { loading, calendarEvents, deadlines } = useFirmSchedule('portal');

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  if (loading) {
    return <LoadingState label="در حال دریافت زمان‌بندی جلسات و موعدها..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#111827] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-4 mb-3 border-b border-[#E6E4DD] dark:border-[#1F293D]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#111827] dark:text-[#F5F2EB]">
              نوبت‌ها و جلسات دادگاه ({toPersianDigits(calendarEvents.length)})
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-1">
              تنها جلسات و زمان‌بندی‌هایی که وکیل پرونده برای مشاهده در پورتال موکل تایید کرده است نمایش داده می‌شوند.
            </p>
          </div>
          <Calendar className="h-5 w-5 text-[#A87B2D] dark:text-[#CFA55B] shrink-0" aria-hidden="true" />
        </div>

        {calendarEvents.length === 0 ? (
          <EmptyState
            title="جلسه‌ای برای نمایش در پورتال ثبت نشده است"
            description="در صورت تعیین وقت رسیدگی یا جلسه مشاوره حضوری، جزئیات ساعت و نشانی در این بخش قرار می‌گیرد."
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#E6E4DD] dark:divide-[#1F293D]">
            {calendarEvents.map((ev) => (
              <div key={ev.eventId} className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[#111827] dark:text-[#F5F2EB]">
                      {ev.title}
                    </span>
                    <TestDataBadge id={ev.eventId} />
                    <StatusBadge
                      tone={ev.status === 'COMPLETED' ? 'success' : ev.status === 'CANCELLED' ? 'danger' : 'info'}
                      label={CALENDAR_EVENT_STATUS_LABELS_FA[ev.status]}
                    />
                  </div>
                  <p className="text-xs text-[#6B7280] dark:text-[#94A3B8]">
                    {CALENDAR_EVENT_KIND_LABELS_FA[ev.eventKind]} · وکیل: {ev.assignedLawyerName}
                    {ev.location ? (
                      <span className="inline-flex items-center gap-1 ms-2">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {ev.location}
                      </span>
                    ) : null}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-[#111827] dark:text-[#F5F2EB]">
                  {toPersianDigits(ev.dateJalali)} · {toPersianDigits(ev.startTime)} تا {toPersianDigits(ev.endTime)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#111827] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-4 mb-3 border-b border-[#E6E4DD] dark:border-[#1F293D]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#111827] dark:text-[#F5F2EB]">
              موعدها و مهلت‌های اعلام‌شده ({toPersianDigits(deadlines.length)})
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-1">
              اطلاع‌رسانی سررسیدهای قانونی تاییدشده برای اقدام یا پیگیری موکل.
            </p>
          </div>
          <Clock className="h-5 w-5 text-[#A87B2D] dark:text-[#CFA55B] shrink-0" aria-hidden="true" />
        </div>

        {deadlines.length === 0 ? (
          <EmptyState
            title="مهلت عمومی فعالی برای پورتال شما ثبت نشده است"
            description="موعدهای داخلی و محاسبات تخصصی تیم حقوقی تا زمان تایید نمایش عمومی، محرمانه باقی می‌مانند."
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#E6E4DD] dark:divide-[#1F293D]">
            {deadlines.map((d) => (
              <div key={d.deadlineId} className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[#111827] dark:text-[#F5F2EB]">{d.title}</p>
                    <TestDataBadge id={d.deadlineId} />
                  </div>
                  <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-0.5">
                    پرونده {d.matterInternalRef} — {d.matterTitle}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs font-semibold text-[#111827] dark:text-[#F5F2EB]">
                    {toPersianDigits(d.dueDateJalali)}
                  </span>
                  <StatusBadge
                    tone={d.status === 'MET' ? 'success' : d.status === 'MISSED' ? 'danger' : 'info'}
                    label={DEADLINE_STATUS_LABELS_FA[d.status]}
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
