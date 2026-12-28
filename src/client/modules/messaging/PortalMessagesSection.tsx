import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Download,
  MessageSquare,
  Plus,
  Send,
} from 'lucide-react';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import {
  createThreadSchema,
  getNotificationCategoryLabel,
  getThreadStatusLabel,
  sendMessageSchema,
  type ThreadStatus,
} from '../../../shared/messaging/messagingTypes.ts';
import { getFirstZodErrorMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { downloadPrivateDocumentVersion } from '../documents/documentService.ts';
import { useFirmDocuments } from '../documents/useFirmDocuments.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createMessageThread,
  markAllNotificationsRead,
  markNotificationRead,
  markThreadMessagesRead,
  saveNotificationPreferences,
  sendThreadReply,
} from './messagingService.ts';
import { useFirmMessaging, useFirmNotifications } from './useFirmMessaging.ts';

function threadTone(status: ThreadStatus): StatusTone {
  if (status === 'OPEN') return 'info';
  if (status === 'WAITING_CLIENT') return 'warning';
  return 'neutral';
}

interface PortalMessagesSectionProps {
  initialTab?: 'messages' | 'notifications';
}

export function PortalMessagesSection({ initialTab = 'messages' }: PortalMessagesSectionProps) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { matters } = useFirmMatters(null, 'portal');
  const { documents } = useFirmDocuments(null, 'portal');
  const { notify } = useToast();
  const { locale, t, formatDateTime, formatDigits } = useI18n();

  const [tab, setTab] = useState<'messages' | 'notifications'>(initialTab);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const { loadingThreads, loadingMessages, threads, messages } = useFirmMessaging(
    selectedThreadId,
    'portal',
  );
  const {
    loading: loadingNotifs,
    notifications,
    unreadCount,
    preferences,
  } = useFirmNotifications();

  const [replyBody, setReplyBody] = useState('');
  const [replyDocId, setReplyDocId] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [savingThread, setSavingThread] = useState(false);
  const [newMatterId, setNewMatterId] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newBody, setNewBody] = useState('');

  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [emailDigestEnabled, setEmailDigestEnabled] = useState(true);
  const [smsCriticalAlertsEnabled, setSmsCriticalAlertsEnabled] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (preferences) {
      setInAppEnabled(preferences.inAppEnabled);
      setEmailDigestEnabled(preferences.emailDigestEnabled);
      setSmsCriticalAlertsEnabled(preferences.smsCriticalAlertsEnabled);
    }
  }, [preferences]);

  const activeThread = useMemo(
    () => threads.find((t) => t.threadId === selectedThreadId) ?? null,
    [threads, selectedThreadId],
  );

  useEffect(() => {
    if (!user || !activeFirm || !activeThread || messages.length === 0) return;
    const hasUnread = messages.some((m) => !m.readByUids.includes(user.uid));
    if (hasUnread) {
      void markThreadMessagesRead(
        activeFirm.firmId,
        activeThread.threadId,
        user.uid,
        messages,
        undefined,
        activeFirm.ownerUid,
      );
    }
  }, [user, activeFirm, activeThread, messages]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const actorName = profile?.displayName ?? activeMembership.memberDisplayName;

  const handleOpenNew = () => {
    setNewMatterId(matters[0]?.matterId ?? '');
    setNewSubject('');
    setNewBody('');
    setNewModalOpen(true);
  };

  const handleCreatePortalThread = async (e: React.FormEvent) => {
    e.preventDefault();
    const matter = matters.find((m) => m.matterId === newMatterId);
    if (!matter) {
      notify({
        tone: 'error',
        title: t('msg.portalErrNeedMatter'),
      });
      return;
    }

    const parsed = createThreadSchema.safeParse({
      matterId: matter.matterId,
      channelType: 'CLIENT_PORTAL',
      subject: newSubject,
      initialBody: newBody,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('msg.portalErrInvalidMsg'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSavingThread(true);
    try {
      const { threadId } = await createMessageThread(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        {
          matter,
          channelType: 'CLIENT_PORTAL',
          subject: parsed.data.subject,
          initialBody: parsed.data.initialBody,
        },
      );
      setNewModalOpen(false);
      setSelectedThreadId(threadId);
      notify({ tone: 'success', title: t('msg.portalToastSent') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.portalErrSend'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSavingThread(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;

    const parsed = sendMessageSchema.safeParse({
      threadId: activeThread.threadId,
      body: replyBody,
      attachedDocId: replyDocId || undefined,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('msg.portalErrInvalidReply'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSendingReply(true);
    try {
      const attachedDoc = documents.find((d) => d.docId === parsed.data.attachedDocId) ?? null;
      await sendThreadReply(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        activeThread,
        {
          body: parsed.data.body,
          attachedDoc,
        },
      );
      setReplyBody('');
      setReplyDocId('');
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.portalErrSendReply'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleDownloadAttachment = async (docId: string) => {
    const docItem = documents.find((d) => d.docId === docId);
    if (!docItem?.currentVersionId) {
      notify({ tone: 'warning', title: t('msg.warnAttachmentUnavailable') });
      return;
    }
    await downloadPrivateDocumentVersion(activeFirm.firmId, docItem.docId, docItem.currentVersionId);
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await saveNotificationPreferences(activeFirm, user.uid, {
        inAppEnabled,
        emailDigestEnabled,
        smsCriticalAlertsEnabled,
      });
      notify({ tone: 'success', title: t('msg.portalToastPrefsSaved') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.portalErrSavePrefs'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('msg.portalTablistAria')}
          className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'messages'}
            onClick={() => setTab('messages')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === 'messages'
                ? 'bg-[#FDFCF9] dark:bg-[#101723] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#222E42]'
                : 'text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            {t('msg.portalTabMessages', { count: threads.length })}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'notifications'}
            onClick={() => setTab('notifications')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'notifications'
                ? 'bg-[#FDFCF9] dark:bg-[#101723] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#222E42]'
                : 'text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            <span>{t('msg.portalTabNotifications')}</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-sm bg-[#991B1B] text-[#FDFCF9] text-[10px] font-mono">
                {formatDigits(unreadCount)}
              </span>
            )}
          </button>
        </div>

        {tab === 'messages' && matters.length > 0 && (
          <Button
            size="sm"
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={handleOpenNew}
          >
            {t('msg.portalBtnNewMessage')}
          </Button>
        )}
      </div>

      {tab === 'messages' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-3 min-w-0">
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              {t('msg.portalThreadsHeading')}
            </h2>
            {loadingThreads ? (
              <LoadingState label={t('msg.portalLoadingThreads')} />
            ) : threads.length === 0 ? (
              <EmptyState
                icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
                title={t('msg.portalEmptyThreadsTitle')}
                description={t('msg.portalEmptyThreadsDesc')}
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {threads.map((item) => (
                  <button
                    key={item.threadId}
                    type="button"
                    onClick={() => setSelectedThreadId(item.threadId)}
                    className={`text-start px-3 py-3 transition-colors cursor-pointer rounded-md ${
                      item.threadId === selectedThreadId
                        ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                        : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] truncate">
                          {item.subject}
                        </span>
                        <TestDataBadge id={item.threadId} />
                      </div>
                      <StatusBadge
                        tone={threadTone(item.status)}
                        label={getThreadStatusLabel(item.status, locale)}
                      />
                    </div>
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA] line-clamp-2">
                      {item.lastSenderName}: {item.lastMessagePreview}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1">
                      {item.matterInternalRef} — {item.matterTitle}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 flex flex-col gap-4 min-w-0">
            {!activeThread ? (
              <EmptyState
                icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
                title={t('msg.portalSelectThreadTitle')}
                description={t('msg.portalSelectThreadDesc')}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {activeThread.subject}
                    </h3>
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                      {t('msg.portalMatterLine', {
                        ref: activeThread.matterInternalRef ?? '',
                        title: activeThread.matterTitle ?? '',
                      })}
                    </p>
                  </div>
                  <StatusBadge
                    tone={threadTone(activeThread.status)}
                    label={getThreadStatusLabel(activeThread.status, locale)}
                  />
                </div>

                <div className="flex flex-col gap-3 max-h-[400px] overflow-y-auto pe-1">
                  {loadingMessages && messages.length === 0 ? (
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                      {t('msg.loadingMessages')}
                    </p>
                  ) : (
                    messages.map((msg) => {
                      const staffReadCount = msg.readByUids.filter((u) => u !== user.uid).length;
                      return (
                        <div
                          key={msg.messageId}
                          className={`rounded-md border p-3.5 flex flex-col gap-1.5 ${
                            msg.senderRoleType === 'CLIENT'
                              ? 'border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D]'
                              : 'border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                              {msg.senderName} (
                              {msg.senderRoleType === 'CLIENT'
                                ? t('msg.portalSenderYou')
                                : t('msg.portalSenderTeam')}
                              )
                            </span>
                            <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                              {msg.createdAt ? formatDateTime(msg.createdAt.toDate()) : ''}
                            </span>
                          </div>
                          <p className="text-sm text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap leading-relaxed">
                            {msg.body}
                          </p>
                          {msg.attachedDocId && (
                            <div>
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() => void handleDownloadAttachment(msg.attachedDocId!)}
                              >
                                {t('msg.portalDownloadAttachment', {
                                  title: msg.attachedDocTitle ?? msg.attachedDocId,
                                })}
                              </Button>
                            </div>
                          )}
                          {msg.senderRoleType === 'CLIENT' && (
                            <div className="flex items-center justify-end gap-1 text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                              <CheckCheck
                                className={`h-3.5 w-3.5 ${
                                  staffReadCount > 0 ? 'text-[#14533C] dark:text-[#6EE7B7]' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>
                                {staffReadCount > 0
                                  ? t('msg.portalSeenByTeam')
                                  : t('msg.portalWaitingTeamReview')}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {activeThread.status !== 'CLOSED' && (
                  <form
                    onSubmit={handleReply}
                    className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3"
                  >
                    <Textarea
                      label={t('msg.portalReplyLabel')}
                      required
                      placeholder={t('msg.portalReplyPlaceholder')}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                    />
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div className="w-full sm:w-64">
                        <Select
                          label={t('msg.portalAttachLabel')}
                          value={replyDocId}
                          onChange={(e) => setReplyDocId(e.target.value)}
                          options={[
                            { value: '', label: t('msg.dialogAttachNone') },
                            ...documents
                              .filter((d) => Boolean(d.currentVersionId))
                              .map((d) => ({ value: d.docId, label: d.title })),
                          ]}
                        />
                      </div>
                      <Button
                        type="submit"
                        loading={sendingReply}
                        icon={<Send className="h-4 w-4" aria-hidden="true" />}
                      >
                        {t('msg.portalBtnSendReply')}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('msg.portalInboxTitle', { count: notifications.length })}
                </h2>
              </div>
              {unreadCount > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void markAllNotificationsRead(activeFirm.firmId, notifications)}
                >
                  {t('msg.btnMarkAllRead')}
                </Button>
              )}
            </div>

            {loadingNotifs ? (
              <LoadingState label={t('msg.portalLoadingNotifs')} />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" aria-hidden="true" />}
                title={t('msg.portalEmptyNotifsTitle')}
                description={t('msg.portalEmptyNotifsDesc')}
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {notifications.map((n) => (
                  <button
                    key={n.notificationId}
                    type="button"
                    onClick={async () => {
                      if (!n.isRead) {
                        await markNotificationRead(activeFirm.firmId, n.notificationId);
                      }
                      if (n.threadId) {
                        setTab('messages');
                        setSelectedThreadId(n.threadId);
                      }
                    }}
                    className={`py-3 text-start flex flex-col gap-1 cursor-pointer transition-colors ${
                      n.isRead ? 'opacity-75' : 'bg-[#FAF3E4] dark:bg-[#1A2333] px-3 rounded-md'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                          {n.title}
                        </span>
                        <TestDataBadge id={n.notificationId} />
                      </div>
                      <StatusBadge
                        tone={n.isRead ? 'neutral' : 'warning'}
                        label={
                          n.isRead
                            ? t('msg.statusRead')
                            : getNotificationCategoryLabel(n.category, locale)
                        }
                      />
                    </div>
                    <p className="text-xs text-[#334155] dark:text-[#CBD5E1]">{n.body}</p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 h-fit min-w-0">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-3">
              {t('msg.portalPrefsTitle')}
            </h3>
            <form onSubmit={handleSavePrefs} className="flex flex-col gap-3 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={inAppEnabled}
                  onChange={(e) => setInAppEnabled(e.target.checked)}
                  className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{t('msg.portalPrefInApp')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={emailDigestEnabled}
                  onChange={(e) => setEmailDigestEnabled(e.target.checked)}
                  className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{t('msg.portalPrefEmail')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={smsCriticalAlertsEnabled}
                  onChange={(e) => setSmsCriticalAlertsEnabled(e.target.checked)}
                  className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{t('msg.portalPrefSms')}</span>
              </label>
              <div className="pt-2">
                <Button type="submit" size="sm" loading={savingPrefs}>
                  {t('msg.portalBtnSavePrefs')}
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}

      <Dialog
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title={t('msg.portalDialogTitle')}
        description={t('msg.portalDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="portal-new-thread-form" loading={savingThread}>
              {t('common.send')}
            </Button>
          </>
        }
      >
        <form
          id="portal-new-thread-form"
          onSubmit={handleCreatePortalThread}
          className="flex flex-col gap-4"
        >
          <Select
            label={t('msg.portalSelectMatterLabel')}
            required
            value={newMatterId}
            onChange={(e) => setNewMatterId(e.target.value)}
            options={matters.map((m) => ({
              value: m.matterId,
              label: `${m.internalRef} — ${m.title}`,
            }))}
          />
          <Input
            label={t('msg.portalSubjectLabel')}
            required
            placeholder={t('msg.portalSubjectPlaceholder')}
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
          />
          <Textarea
            label={t('msg.portalBodyLabel')}
            required
            placeholder={t('msg.portalBodyPlaceholder')}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
          />
        </form>
      </Dialog>
    </div>
  );
}
