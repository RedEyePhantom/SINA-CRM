import React, { useMemo, useState } from 'react';
import { ArrowRight, FolderKanban, Gavel, History, Scale } from 'lucide-react';
import {
  getMatterCategoryLabel,
  getMatterEventTypeLabel,
  getMatterStatusLabel,
  getProceedingStageLabel,
  getProceedingStatusLabel,
  type MatterStatus,
} from '../../../shared/matters/matterTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import type { MatterDoc } from './matterService.ts';
import { useFirmMatters } from './useFirmMatters.ts';

function portalStatusTone(status: MatterStatus): StatusTone {
  if (status === 'ACTIVE') return 'success';
  if (status === 'CLOSED' || status === 'ARCHIVED') return 'neutral';
  if (status === 'SUSPENDED') return 'danger';
  if (status === 'PENDING_CLIENT' || status === 'PENDING_COURT' || status === 'APPEAL') {
    return 'warning';
  }
  return 'info';
}

export function PortalMattersSection() {
  const { user, activeFirm, activeMembership } = useAuth();
  const { locale, t, formatDateTime, formatDigits } = useI18n();
  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);

  const {
    loadingMatters,
    loadingDetails,
    matters,
    proceedings,
    caseReferences,
    events,
  } = useFirmMatters(selectedMatterId, 'portal');

  const activeMatter = useMemo(
    () => matters.find((m) => m.matterId === selectedMatterId) ?? null,
    [matters, selectedMatterId],
  );

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const columns: ColumnDef<MatterDoc>[] = [
    {
      key: 'ref',
      header: t('matters.portal.colRef'),
      sortValue: (row) => row.internalRef,
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          {row.internalRef}
        </span>
      ),
    },
    {
      key: 'title',
      header: t('matters.portal.colTitle'),
      sortValue: (row) => row.title,
      render: (row) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</p>
            <TestDataBadge id={row.matterId} />
          </div>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5">
            {t('matters.portal.lawyerMeta', {
              category: getMatterCategoryLabel(row.category, locale),
              lawyer: row.leadLawyerName,
            })}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: t('matters.portal.colStatus'),
      render: (row) => (
        <StatusBadge
          tone={portalStatusTone(row.status)}
          label={getMatterStatusLabel(row.status, locale)}
        />
      ),
    },
    {
      key: 'actions',
      header: t('matters.portal.colView'),
      align: 'end',
      render: (row) => (
        <Button size="sm" variant="outline" onClick={() => setSelectedMatterId(row.matterId)}>
          {t('matters.portal.viewDetailsBtn')}
        </Button>
      ),
    },
  ];

  if (activeMatter) {
    return (
      <div className="flex flex-col gap-6">
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Button
                size="sm"
                variant="ghost"
                icon={<ArrowRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />}
                onClick={() => setSelectedMatterId(null)}
              >
                {t('matters.portal.backBtn')}
              </Button>
              <span className="font-mono text-xs px-2 py-0.5 rounded-sm bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] text-[#0F172A] dark:text-[#F4EFE6]">
                {activeMatter.internalRef}
              </span>
              <StatusBadge
                tone={portalStatusTone(activeMatter.status)}
                label={getMatterStatusLabel(activeMatter.status, locale)}
              />
            </div>
          </div>

          <div className="pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {activeMatter.title}
              </h2>
              <TestDataBadge id={activeMatter.matterId} />
            </div>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('matters.portal.detailMeta', {
                category: getMatterCategoryLabel(activeMatter.category, locale),
                lawyer: activeMatter.leadLawyerName,
              })}
            </p>
            {activeMatter.description && (
              <p className="mt-3 text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                {activeMatter.description}
              </p>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
            <div className="flex items-center gap-2 pb-3 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <Gavel className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('matters.portal.procCardTitle')}
              </h3>
            </div>
            {proceedings.length === 0 && caseReferences.length === 0 ? (
              <EmptyState
                icon={<Scale className="h-5 w-5" aria-hidden="true" />}
                title={t('matters.portal.procEmptyTitle')}
                description={t('matters.portal.procEmptyDesc')}
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {proceedings.map((p) => (
                  <div key={p.proceedingId} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] min-w-0 truncate">
                        {p.title}
                      </span>
                      <StatusBadge tone="info" label={getProceedingStatusLabel(p.status, locale)} />
                    </div>
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                      {getProceedingStageLabel(p.stage, locale)} · {p.courtName}
                      {p.branchName ? t('matters.procBranchSuffix', { branch: p.branchName }) : ''}
                    </p>
                  </div>
                ))}

                {caseReferences.map((refItem) => (
                  <div key={refItem.referenceId} className="pt-3 text-xs text-[#414E61] dark:text-[#CBD5E1]">
                    {t('matters.portal.officialCaseNoPrefix')}{' '}
                    <span className="font-mono font-semibold">{refItem.officialCaseNumber}</span> ({refItem.courtName})
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
            <div className="flex items-center gap-2 pb-3 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <History className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('matters.portal.timelineCardTitle')}
              </h3>
            </div>
            {loadingDetails && events.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('common.loading')}</p>
            ) : events.length === 0 ? (
              <EmptyState
                title={t('matters.portal.timelineEmptyTitle')}
                description={t('matters.portal.timelineEmptyDesc')}
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {events.map((evt) => (
                  <div key={evt.eventId} className="py-3 first:pt-1 last:pb-1 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] min-w-0 truncate">
                        {evt.title}
                      </span>
                      <span className="font-mono text-xs text-[#526071] dark:text-[#9AA8BA] shrink-0">
                        {formatDigits(evt.occurredDateJalali)}
                      </span>
                    </div>
                    <p className="text-xs text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                      {evt.description}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                      {getMatterEventTypeLabel(evt.eventType, locale)}
                      {evt.createdAt ? ` · ${formatDateTime(evt.createdAt.toDate())}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {t('matters.portal.titleCount', { count: matters.length })}
          </h2>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
            {t('matters.portal.subtitle')}
          </p>
        </div>
        <FolderKanban className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
      </div>

      <DataTable
        columns={columns}
        rows={matters}
        rowKey={(row) => row.matterId}
        loading={loadingMatters}
        emptyTitle={t('matters.portal.emptyTitle')}
        emptyDescription={t('matters.portal.emptyDesc')}
      />
    </section>
  );
}
