import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Download,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import {
  DELIVERY_CHANNELS,
  createThreadSchema,
  dispatchNotificationSchema,
  getMessageChannelLabel,
  getNotificationCategoryLabel,
  getThreadStatusLabel,
  sendMessageSchema,
  type DeliveryChannel,
  type MessageChannelType,
  type ThreadStatus,
} from '../../../shared/messaging/messagingTypes.ts';
import {
  getFirstZodErrorMessage,
  localizeValidationMessage,
} from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { downloadPrivateDocumentVersion } from '../documents/documentService.ts';
import { useFirmDocuments } from '../documents/useFirmDocuments.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createMessageThread,
  markAllNotificationsRead,
  markNotificationRead,
  markThreadMessagesRead,
  saveNotificationPreferences,
  sendExternalChannelNotice,
  sendThreadReply,
  updateThreadStatus,
  type FirmNotificationDoc,
  type MessageThreadDoc,
} from './messagingService.ts';
import { useFirmMessaging, useFirmNotifications } from './useFirmMessaging.ts';

function threadStatusTone(status: ThreadStatus): StatusTone {
  if (status === 'OPEN') return 'info';
  if (status === 'WAITING_CLIENT') return 'warning';
  return 'neutral';
}

interface CommunicationsSectionProps {
  initialTab?: 'threads' | 'notifications';
  onOpenSection?: (sectionId: string) => void;
}

export function CommunicationsSection({
  initialTab = 'threads',
  onOpenSection,
}: CommunicationsSectionProps) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { matters } = useFirmMatters(null, 'staff');
  const { documents } = useFirmDocuments(null, 'staff');
  const { notify } = useToast();
  const { locale, t, formatDateTime, formatDigits } = useI18n();

  const [mainTab, setMainTab] = useState<'threads' | 'notifications'>(initialTab);
  const [channelFilter, setChannelFilter] = useState<'ALL' | MessageChannelType>('ALL');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.resourceType === 'THREAD' && deleted.docId === selectedThreadId) {
      setSelectedThreadId(null);
    }
  });

  const { loadingThreads, loadingMessages, threads, messages } = useFirmMessaging(
    selectedThreadId,
    'staff',
  );
  const {
    loading: loadingNotifs,
    notifications,
    unreadCount,
    preferences,
  } = useFirmNotifications();

  // Reply state
  const [replyBody, setReplyBody] = useState('');
  const [replyDocId, setReplyDocId] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Create Thread Dialog
  const [threadModalOpen, setThreadModalOpen] = useState(false);
  const [savingThread, setSavingThread] = useState(false);
  const [newChannelType, setNewChannelType] = useState<MessageChannelType>('INTERNAL_STAFF');
  const [newMatterId, setNewMatterId] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newDocId, setNewDocId] = useState('');

  // Preferences & External Adapter state
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [emailDigestEnabled, setEmailDigestEnabled] = useState(true);
  const [smsCriticalAlertsEnabled, setSmsCriticalAlertsEnabled] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [dispatchChannel, setDispatchChannel] = useState<DeliveryChannel>('EMAIL');
  const [dispatchRecipient, setDispatchRecipient] = useState('');
  const [dispatchSubject, setDispatchSubject] = useState('');
  const [dispatchBody, setDispatchBody] = useState('');
  const [dispatchMatterRef, setDispatchMatterRef] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [dispatchOutcome, setDispatchOutcome] = useState<{
    status: string;
    detailFa: string;
  } | null>(null);

  useEffect(() => {
    setMainTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (preferences) {
      setInAppEnabled(preferences.inAppEnabled);
      setEmailDigestEnabled(preferences.emailDigestEnabled);
      setSmsCriticalAlertsEnabled(preferences.smsCriticalAlertsEnabled);
    }
  }, [preferences]);

  const activeThread = useMemo(
    () => threads.find((item) => item.threadId === selectedThreadId) ?? null,
    [threads, selectedThreadId],
  );

  // Mark messages read automatically when viewing thread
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

  const filteredThreads = useMemo(() => {
    return threads.filter((item) => channelFilter === 'ALL' || item.channelType === channelFilter);
  }, [threads, channelFilter]);

  const portalMatters = useMemo(
    () => matters.filter((m) => Boolean(m.linkedClientPortalUid)),
    [matters],
  );

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const actorName = profile?.displayName ?? activeMembership.memberDisplayName;
  const isAdminRole =
    activeMembership.roles.includes('FIRM_OWNER') || activeMembership.roles.includes('FIRM_ADMIN');
  const canWriteInternal = hasPermission(activeMembership.roles, 'messages.internal.write');
  const canReadClient = hasPermission(activeMembership.roles, 'messages.client.read');
  const canWriteClient = hasPermission(activeMembership.roles, 'messages.client.write');
  const canDeleteThread = (thread: MessageThreadDoc) =>
    (thread.channelType === 'INTERNAL_STAFF' && canWriteInternal) ||
    (thread.channelType === 'CLIENT_PORTAL' && canWriteClient);

  const attachableDocsForNewThread = documents.filter((d) =>
    newChannelType === 'CLIENT_PORTAL' ? d.clientVisible : true,
  );

  const attachableDocsForActiveThread = activeThread
    ? documents.filter((d) =>
        activeThread.channelType === 'CLIENT_PORTAL' ? d.clientVisible : true,
      )
    : [];

  const handleOpenNewThread = () => {
    const defaultChannel: MessageChannelType = canWriteClient && portalMatters.length > 0
      ? 'CLIENT_PORTAL'
      : 'INTERNAL_STAFF';
    setNewChannelType(defaultChannel);
    setNewMatterId(
      defaultChannel === 'CLIENT_PORTAL'
        ? portalMatters[0]?.matterId ?? ''
        : matters[0]?.matterId ?? '',
    );
    setNewSubject('');
    setNewBody('');
    setNewDocId('');
    setThreadModalOpen(true);
  };

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createThreadSchema.safeParse({
      matterId: newMatterId || undefined,
      channelType: newChannelType,
      subject: newSubject,
      initialBody: newBody,
      attachedDocId: newDocId || undefined,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('msg.errInvalidThreadTitle'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSavingThread(true);
    try {
      const linkedMatter = matters.find((m) => m.matterId === parsed.data.matterId) ?? null;
      const attachedDoc = documents.find((d) => d.docId === parsed.data.attachedDocId) ?? null;

      const { threadId } = await createMessageThread(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        {
          matter: linkedMatter,
          channelType: parsed.data.channelType,
          subject: parsed.data.subject,
          initialBody: parsed.data.initialBody,
          attachedDoc,
        },
      );
      setThreadModalOpen(false);
      setSelectedThreadId(threadId);
      notify({ tone: 'success', title: t('msg.toastThreadCreated') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.errCreateThreadTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSavingThread(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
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
        title: t('msg.errInvalidReplyTitle'),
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
        title: t('msg.errSendReplyTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleToggleThreadStatus = async (thread: MessageThreadDoc, nextStatus: ThreadStatus) => {
    try {
      await updateThreadStatus(activeFirm, firmMemberships, user.uid, thread, nextStatus);
      notify({
        tone: 'success',
        title: t('msg.toastStatusUpdated', { status: getThreadStatusLabel(nextStatus, locale) }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.errStatusUpdateTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    }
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
      notify({ tone: 'success', title: t('msg.toastPrefsSaved') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.errSavePrefsTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExternalDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = dispatchNotificationSchema.safeParse({
      firmId: activeFirm.firmId,
      channel: dispatchChannel,
      recipientLabel: dispatchRecipient,
      subject: dispatchSubject,
      messageBody: dispatchBody,
      matterRef: dispatchMatterRef || undefined,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('msg.errInvalidExternalTitle'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setDispatching(true);
    try {
      const res = await sendExternalChannelNotice(user, parsed.data);
      setDispatchOutcome({ status: res.status, detailFa: res.detailFa });
      notify({
        tone: res.status === 'ACCEPTED_BY_PROVIDER' ? 'success' : 'info',
        title: res.providerName,
        description: localizeValidationMessage(res.detailFa, locale, res.detailFa),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('msg.errExternalCallTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setDispatching(false);
    }
  };

  const handleClickNotification = async (item: FirmNotificationDoc) => {
    if (!item.isRead) {
      await markNotificationRead(activeFirm.firmId, item.notificationId);
    }
    if (item.threadId && item.targetSection === 'communication') {
      setMainTab('threads');
      setSelectedThreadId(item.threadId);
    } else if (item.targetSection && item.targetSection !== 'communication' && onOpenSection) {
      onOpenSection(item.targetSection);
    }
  };

  const handleDownloadAttached = async (docId: string) => {
    const docItem = documents.find((d) => d.docId === docId);
    if (!docItem?.currentVersionId) {
      notify({ tone: 'warning', title: t('msg.warnAttachmentUnavailable') });
      return;
    }
    await downloadPrivateDocumentVersion(activeFirm.firmId, docItem.docId, docItem.currentVersionId);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
        <div role="tablist" aria-label={t('msg.tablistAria')} className="flex flex-wrap items-center gap-6">
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'threads'}
            onClick={() => setMainTab('threads')}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              mainTab === 'threads'
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            {t('msg.tabThreads', { count: threads.length })}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'notifications'}
            onClick={() => setMainTab('notifications')}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              mainTab === 'notifications'
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            <span>{t('msg.tabNotifications')}</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-sm bg-[#991B1B] text-white text-[10px] font-mono">
                {formatDigits(unreadCount)}
              </span>
            )}
          </button>
        </div>

        {mainTab === 'threads' && (canWriteInternal || canWriteClient) && (
          <div className="pb-2">
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={handleOpenNewThread}
            >
              {t('msg.btnNewThread')}
            </Button>
          </div>
        )}
      </div>

      {mainTab === 'threads' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Thread List */}
          <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] overflow-hidden flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('msg.listTitle')}
              </h2>
              <div className="min-w-0 w-full sm:w-40">
                <Select
                  label=""
                  aria-label={t('msg.channelFilterAria')}
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value as 'ALL' | MessageChannelType)}
                  options={[
                    { value: 'ALL', label: t('msg.channelAll') },
                    { value: 'CLIENT_PORTAL', label: t('msg.channelPortalShort') },
                    { value: 'INTERNAL_STAFF', label: t('msg.channelInternalShort') },
                  ]}
                  className="min-h-[36px] text-xs"
                />
              </div>
            </div>

            {!canReadClient && (
              <div className="m-4 rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
                {t('msg.internalOnlyNotice')}
              </div>
            )}

            {loadingThreads ? (
              <div className="p-5">
                <LoadingState label={t('msg.loadingThreads')} />
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
                  title={t('msg.emptyThreadsTitle')}
                  description={t('msg.emptyThreadsDesc')}
                />
              </div>
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {filteredThreads.map((item) => {
                  const selected = item.threadId === selectedThreadId;
                  return (
                    <button
                      key={item.threadId}
                      type="button"
                      onClick={() => setSelectedThreadId(item.threadId)}
                      className={`w-full text-start p-4 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                          : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={item.channelType === 'CLIENT_PORTAL' ? 'success' : 'warning'}
                            label={getMessageChannelLabel(item.channelType, locale)}
                          />
                          <TestDataBadge id={item.threadId} />
                        </div>
                        <StatusBadge
                          tone={threadStatusTone(item.status)}
                          label={getThreadStatusLabel(item.status, locale)}
                        />
                      </div>
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] line-clamp-1">
                        {item.subject}
                      </p>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1 line-clamp-2">
                        {item.lastSenderName}: {item.lastMessagePreview}
                      </p>
                      <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1.5">
                        {item.matterInternalRef
                          ? `${item.matterInternalRef} — ${item.matterTitle}`
                          : t('msg.firmInternalTopic')}{' '}
                        · {t('msg.messageCountLabel', { count: item.messageCount })}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Active Conversation Reader & Composer */}
          <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-4">
            {!activeThread ? (
              <EmptyState
                icon={<Lock className="h-5 w-5" aria-hidden="true" />}
                title={t('msg.noActiveThreadTitle')}
                description={t('msg.noActiveThreadDesc')}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <StatusBadge
                        tone={activeThread.channelType === 'CLIENT_PORTAL' ? 'success' : 'warning'}
                        label={getMessageChannelLabel(activeThread.channelType, locale)}
                      />
                      <StatusBadge
                        tone={threadStatusTone(activeThread.status)}
                        label={getThreadStatusLabel(activeThread.status, locale)}
                      />
                      <TestDataBadge id={activeThread.threadId} />
                    </div>
                    <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {activeThread.subject}
                    </h3>
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5">
                      {activeThread.matterInternalRef
                        ? t('msg.matterHeaderRef', {
                            ref: activeThread.matterInternalRef,
                            title: activeThread.matterTitle ?? '',
                          })
                        : t('msg.firmGeneralCorrespondence')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeThread.status !== 'CLOSED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggleThreadStatus(activeThread, 'CLOSED')}
                      >
                        {t('msg.btnCloseThread')}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggleThreadStatus(activeThread, 'OPEN')}
                      >
                        {t('msg.btnReopenThread')}
                      </Button>
                    )}
                    {canDeleteThread(activeThread) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[#991B1B] dark:text-[#FCA5A5]"
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() =>
                          requestDelete({
                            resourceType: 'THREAD',
                            collectionPath: 'threads',
                            docId: activeThread.threadId,
                            title: activeThread.subject,
                            subtitle: getMessageChannelLabel(activeThread.channelType, locale),
                            record: activeThread as unknown as Record<string, unknown>,
                          })
                        }
                      >
                        {t('msg.btnDeleteThread')}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-3 max-h-[420px] overflow-y-auto pe-1">
                  {loadingMessages && messages.length === 0 ? (
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                      {t('msg.loadingMessages')}
                    </p>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderUid === user.uid;
                      const clientHasRead = Boolean(
                        activeThread.linkedClientPortalUid &&
                          msg.readByUids.includes(activeThread.linkedClientPortalUid),
                      );
                      const othersReadCount = msg.readByUids.filter((u) => u !== msg.senderUid).length;

                      return (
                        <div
                          key={msg.messageId}
                          className={`rounded-md border p-3.5 flex flex-col gap-1.5 ${
                            msg.senderRoleType === 'CLIENT'
                              ? 'border-[#BFE0D0] dark:border-[#1E543D] bg-[#ECF7F2] dark:bg-[#0D261D]'
                              : isMine
                                ? 'border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]'
                                : 'border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                                {msg.senderName}
                              </span>
                              <StatusBadge
                                tone={msg.senderRoleType === 'CLIENT' ? 'success' : 'neutral'}
                                label={
                                  msg.senderRoleType === 'CLIENT'
                                    ? t('msg.roleClientBadge')
                                    : t('msg.roleStaffBadge')
                                }
                              />
                            </div>
                            <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                              {msg.createdAt
                                ? formatDateTime(msg.createdAt.toDate())
                                : t('msg.pendingSave')}
                            </span>
                          </div>

                          <p className="text-sm text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap leading-relaxed">
                            {msg.body}
                          </p>

                          {msg.attachedDocId && (
                            <div className="pt-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() => void handleDownloadAttached(msg.attachedDocId!)}
                              >
                                {t('msg.downloadAttachment', {
                                  title: msg.attachedDocTitle ?? msg.attachedDocId,
                                })}
                              </Button>
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-1 text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                            {activeThread.channelType === 'CLIENT_PORTAL' && msg.senderRoleType === 'STAFF' ? (
                              <>
                                <CheckCheck
                                  className={`h-3.5 w-3.5 ${
                                    clientHasRead ? 'text-[#14533C] dark:text-[#6EE7B7]' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {clientHasRead
                                    ? t('msg.readByClient')
                                    : t('msg.waitingClientRead')}
                                </span>
                              </>
                            ) : (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {othersReadCount > 0
                                    ? t('msg.readByMembers', { count: othersReadCount })
                                    : t('msg.recordedReceipt')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {activeThread.status !== 'CLOSED' &&
                  ((activeThread.channelType === 'INTERNAL_STAFF' && canWriteInternal) ||
                    (activeThread.channelType === 'CLIENT_PORTAL' && canWriteClient)) && (
                    <form
                      onSubmit={handleSendReply}
                      className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3"
                    >
                      <Textarea
                        label={t('msg.replyLabel')}
                        placeholder={
                          activeThread.channelType === 'CLIENT_PORTAL'
                            ? t('msg.replyPortalPlaceholder')
                            : t('msg.replyInternalPlaceholder')
                        }
                        required
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                      />

                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="w-full sm:w-64">
                          <Select
                            label={t('msg.attachDocOptionalLabel')}
                            value={replyDocId}
                            onChange={(e) => setReplyDocId(e.target.value)}
                            options={[
                              { value: '', label: t('msg.attachNone') },
                              ...attachableDocsForActiveThread.map((d) => ({
                                value: d.docId,
                                label: d.title,
                              })),
                            ]}
                          />
                        </div>
                        <Button
                          type="submit"
                          loading={sendingReply}
                          icon={<Send className="h-4 w-4" aria-hidden="true" />}
                        >
                          {t('msg.btnSendMessage')}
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
          {/* In-App Notifications Inbox */}
          <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('msg.inboxTitle', { count: notifications.length })}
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
              <LoadingState label={t('msg.loadingNotifs')} />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" aria-hidden="true" />}
                title={t('msg.emptyNotifsTitle')}
                description={t('msg.emptyNotifsDesc')}
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {notifications.map((n) => (
                  <div
                    key={n.notificationId}
                    className={`py-3.5 flex items-start justify-between gap-2 transition-colors ${
                      n.isRead ? 'opacity-75' : 'bg-[#FAF3E4] dark:bg-[#241B0D] px-3 rounded-md'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleClickNotification(n)}
                      className="flex-1 text-start flex flex-col gap-1 cursor-pointer min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                      <p className="text-xs text-[#414E61] dark:text-[#CBD5E1]">{n.body}</p>
                      <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                        {n.createdAt ? formatDateTime(n.createdAt.toDate()) : ''}
                      </span>
                    </button>
                    {(n.recipientUid === user.uid || isAdminRole) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[#991B1B] dark:text-[#FCA5A5] shrink-0"
                        aria-label={t('msg.deleteNotifAria')}
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() =>
                          requestDelete({
                            resourceType: 'NOTIFICATION',
                            collectionPath: 'notifications',
                            docId: n.notificationId,
                            title: n.title,
                            subtitle: n.body.slice(0, 60),
                            record: n as unknown as Record<string, unknown>,
                          })
                        }
                      >
                        {t('common.delete')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Preferences + Email/SMS Provider Adapter */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-3">
                {t('msg.prefsTitle')}
              </h3>
              <form onSubmit={handleSavePrefs} className="flex flex-col gap-3 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={inAppEnabled}
                    onChange={(e) => setInAppEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>{t('msg.prefInAppStaff')}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={emailDigestEnabled}
                    onChange={(e) => setEmailDigestEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>{t('msg.prefEmailStaff')}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={smsCriticalAlertsEnabled}
                    onChange={(e) => setSmsCriticalAlertsEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>{t('msg.prefSmsStaff')}</span>
                </label>
                <div className="pt-2">
                  <Button type="submit" size="sm" loading={savingPrefs}>
                    {t('msg.btnSavePrefs')}
                  </Button>
                </div>
              </form>
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <div className="flex items-center gap-2 mb-3">
                <Mail className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('msg.externalTitle')}
                </h3>
              </div>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mb-4">
                {t('msg.externalDesc')}
              </p>

              <form onSubmit={handleExternalDispatch} className="flex flex-col gap-3">
                <Select
                  label={t('msg.externalChannelLabel')}
                  value={dispatchChannel}
                  onChange={(e) => setDispatchChannel(e.target.value as DeliveryChannel)}
                  options={DELIVERY_CHANNELS.map((c) => ({
                    value: c,
                    label: c === 'EMAIL' ? t('msg.deliveryEmail') : t('msg.deliverySms'),
                  }))}
                />
                <Input
                  label={t('msg.externalRecipientLabel')}
                  required
                  placeholder={t('msg.externalRecipientPlaceholder')}
                  value={dispatchRecipient}
                  onChange={(e) => setDispatchRecipient(e.target.value)}
                />
                <Input
                  label={t('msg.externalSubjectLabel')}
                  required
                  placeholder={t('msg.externalSubjectPlaceholder')}
                  value={dispatchSubject}
                  onChange={(e) => setDispatchSubject(e.target.value)}
                />
                <Input
                  label={t('msg.externalMatterRefLabel')}
                  placeholder={t('msg.externalMatterRefPlaceholder')}
                  dir="ltr"
                  className="text-end font-mono"
                  value={dispatchMatterRef}
                  onChange={(e) => setDispatchMatterRef(e.target.value)}
                />
                <Textarea
                  label={t('msg.externalBodyLabel')}
                  required
                  placeholder={t('msg.externalBodyPlaceholder')}
                  value={dispatchBody}
                  onChange={(e) => setDispatchBody(e.target.value)}
                />

                {dispatchOutcome && (
                  <div className="rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
                    <strong>{t('msg.gatewayStatusPrefix')}</strong>
                    {localizeValidationMessage(
                      dispatchOutcome.detailFa,
                      locale,
                      dispatchOutcome.detailFa,
                    )}
                  </div>
                )}

                <Button type="submit" size="sm" loading={dispatching}>
                  {t('msg.btnSendTestExternal')}
                </Button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* Create Thread Dialog */}
      <Dialog
        open={threadModalOpen}
        onClose={() => setThreadModalOpen(false)}
        title={t('msg.dialogNewThreadTitle')}
        description={t('msg.dialogNewThreadDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setThreadModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-thread-form" loading={savingThread}>
              {t('msg.btnCreateAndSend')}
            </Button>
          </>
        }
      >
        <form id="create-thread-form" onSubmit={handleCreateThread} className="flex flex-col gap-4">
          <Select
            label={t('msg.dialogChannelLabel')}
            value={newChannelType}
            onChange={(e) => {
              const nextCh = e.target.value as MessageChannelType;
              setNewChannelType(nextCh);
              setNewDocId('');
              if (nextCh === 'CLIENT_PORTAL') {
                setNewMatterId(portalMatters[0]?.matterId ?? '');
              }
            }}
            options={[
              ...(canWriteInternal
                ? [
                    {
                      value: 'INTERNAL_STAFF',
                      label: getMessageChannelLabel('INTERNAL_STAFF', locale),
                    },
                  ]
                : []),
              ...(canWriteClient
                ? [
                    {
                      value: 'CLIENT_PORTAL',
                      label: getMessageChannelLabel('CLIENT_PORTAL', locale),
                    },
                  ]
                : []),
            ]}
          />

          {newChannelType === 'CLIENT_PORTAL' && portalMatters.length === 0 && (
            <div className="rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] inline-flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t('msg.noPortalMattersWarning')}</span>
            </div>
          )}

          <Select
            label={
              newChannelType === 'CLIENT_PORTAL'
                ? t('msg.dialogMatterRequiredPortal')
                : t('msg.dialogMatterOptionalInternal')
            }
            required={newChannelType === 'CLIENT_PORTAL'}
            value={newMatterId}
            onChange={(e) => setNewMatterId(e.target.value)}
            options={
              newChannelType === 'CLIENT_PORTAL'
                ? portalMatters.map((m) => ({
                    value: m.matterId,
                    label: `${m.internalRef} — ${m.title}`,
                  }))
                : [
                    { value: '', label: t('msg.dialogMatterNoneInternal') },
                    ...matters.map((m) => ({
                      value: m.matterId,
                      label: `${m.internalRef} — ${m.title}`,
                    })),
                  ]
            }
          />

          <Input
            label={t('msg.dialogSubjectLabel')}
            required
            placeholder={t('msg.dialogSubjectPlaceholder')}
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
          />

          <Textarea
            label={t('msg.dialogInitialBodyLabel')}
            required
            placeholder={t('msg.dialogInitialBodyPlaceholder')}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
          />

          <Select
            label={t('msg.dialogAttachOptional')}
            value={newDocId}
            onChange={(e) => setNewDocId(e.target.value)}
            options={[
              { value: '', label: t('msg.dialogAttachNone') },
              ...attachableDocsForNewThread.map((d) => ({
                value: d.docId,
                label: d.title,
              })),
            ]}
            hint={
              newChannelType === 'CLIENT_PORTAL' ? t('msg.dialogAttachPortalHint') : undefined
            }
          />
        </form>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
