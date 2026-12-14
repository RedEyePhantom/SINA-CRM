import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Download,
  Lock,
  Mail,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  DELIVERY_CHANNELS,
  MESSAGE_CHANNEL_LABELS_FA,
  NOTIFICATION_CATEGORY_LABELS_FA,
  THREAD_STATUS_LABELS_FA,
  createThreadSchema,
  dispatchNotificationSchema,
  sendMessageSchema,
  type DeliveryChannel,
  type MessageChannelType,
  type ThreadStatus,
} from '../../../shared/messaging/messagingTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
    () => threads.find((t) => t.threadId === selectedThreadId) ?? null,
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
    return threads.filter((t) => channelFilter === 'ALL' || t.channelType === channelFilter);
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
        title: 'اطلاعات گفتگو معتبر نیست',
        description: parsed.error.issues[0]?.message,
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
      notify({ tone: 'success', title: 'گفتگو با موفقیت ایجاد و ثبت شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ایجاد گفتگو',
        description: err instanceof Error ? err.message : undefined,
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
        title: 'متن پیام معتبر نیست',
        description: parsed.error.issues[0]?.message,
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
        title: 'خطا در ارسال پیام',
        description: err instanceof Error ? err.message : undefined,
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
        title: `وضعیت گفتگو به «${THREAD_STATUS_LABELS_FA[nextStatus]}» تغییر یافت`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در تغییر وضعیت گفتگو',
        description: err instanceof Error ? err.message : undefined,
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
      notify({ tone: 'success', title: 'تنظیمات کانال‌های اعلان ذخیره شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ذخیره تنظیمات اعلان',
        description: err instanceof Error ? err.message : undefined,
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
        title: 'اطلاعات ارسال اعلان خارجی معتبر نیست',
        description: parsed.error.issues[0]?.message,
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
        description: res.detailFa,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در فراخوانی درگاه ارسال اعلان',
        description: err instanceof Error ? err.message : undefined,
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
      notify({ tone: 'warning', title: 'فایل پیوست در فهرست اسناد در دسترس نیست' });
      return;
    }
    await downloadPrivateDocumentVersion(activeFirm.firmId, docItem.docId, docItem.currentVersionId);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
        <div role="tablist" aria-label="بخش‌های ارتباطات" className="flex flex-wrap items-center gap-6">
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'threads'}
            onClick={() => setMainTab('threads')}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              mainTab === 'threads'
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            گفتگوهای پرونده‌محور و تیم ({toPersianDigits(threads.length)})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'notifications'}
            onClick={() => setMainTab('notifications')}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              mainTab === 'notifications'
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            <span>مرکز اعلان‌ها و ارسال ایمیل/پیامک</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-sm bg-[#991B1B] text-white text-[10px] font-mono">
                {toPersianDigits(unreadCount)}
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
              شروع گفتگوی جدید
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
                فهرست مکاتبات
              </h2>
              <div className="min-w-0 w-full sm:w-40">
                <Select
                  label=""
                  aria-label="فیلتر کانال مکاتبه"
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value as 'ALL' | MessageChannelType)}
                  options={[
                    { value: 'ALL', label: 'همه کانال‌ها' },
                    { value: 'CLIENT_PORTAL', label: 'پورتال موکل' },
                    { value: 'INTERNAL_STAFF', label: 'محرمانه تیم' },
                  ]}
                  className="min-h-[36px] text-xs"
                />
              </div>
            </div>

            {!canReadClient && (
              <div className="m-4 rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
                نقش کاربری شما تنها به گفتگوهای داخلی تیم دسترسی دارد و مکاتبات مستقیم پورتال موکل محدود شده است.
              </div>
            )}

            {loadingThreads ? (
              <div className="p-5">
                <LoadingState label="در حال بارگذاری مکاتبات..." />
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
                  title="هنوز گفتگویی ثبت نشده است"
                  description="برای هماهنگی تیم حقوقی یا مکاتبه با موکل، یک گفتگوی پرونده‌محور جدید ایجاد کنید."
                />
              </div>
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {filteredThreads.map((t) => {
                  const selected = t.threadId === selectedThreadId;
                  return (
                    <button
                      key={t.threadId}
                      type="button"
                      onClick={() => setSelectedThreadId(t.threadId)}
                      className={`w-full text-start p-4 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                          : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={t.channelType === 'CLIENT_PORTAL' ? 'success' : 'warning'}
                            label={MESSAGE_CHANNEL_LABELS_FA[t.channelType]}
                          />
                          <TestDataBadge id={t.threadId} />
                        </div>
                        <StatusBadge
                          tone={threadStatusTone(t.status)}
                          label={THREAD_STATUS_LABELS_FA[t.status]}
                        />
                      </div>
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] line-clamp-1">
                        {t.subject}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1 line-clamp-2">
                        {t.lastSenderName}: {t.lastMessagePreview}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1.5">
                        {t.matterInternalRef ? `${t.matterInternalRef} — ${t.matterTitle}` : 'موضوع داخلی موسسه'} ·{' '}
                        {toPersianDigits(t.messageCount)} پیام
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
                title="یک گفتگو را برای مشاهده پیام‌ها انتخاب کنید"
                description="پیام‌های کانال داخلی تیم هرگز در پورتال موکل نمایش داده نمی‌شوند و پیام‌های پورتال با رسید مشاهده و اطلاع‌رسانی خودکار ثبت می‌گردند."
              />
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <StatusBadge
                        tone={activeThread.channelType === 'CLIENT_PORTAL' ? 'success' : 'warning'}
                        label={MESSAGE_CHANNEL_LABELS_FA[activeThread.channelType]}
                      />
                      <StatusBadge
                        tone={threadStatusTone(activeThread.status)}
                        label={THREAD_STATUS_LABELS_FA[activeThread.status]}
                      />
                      <TestDataBadge id={activeThread.threadId} />
                    </div>
                    <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {activeThread.subject}
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {activeThread.matterInternalRef
                        ? `پرونده ${activeThread.matterInternalRef} (${activeThread.matterTitle})`
                        : 'مکاتبه عمومی تیم موسسه'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeThread.status !== 'CLOSED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggleThreadStatus(activeThread, 'CLOSED')}
                      >
                        بستن گفتگو
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggleThreadStatus(activeThread, 'OPEN')}
                      >
                        بازگشایی گفتگو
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
                            subtitle: MESSAGE_CHANNEL_LABELS_FA[activeThread.channelType],
                            record: activeThread as unknown as Record<string, unknown>,
                          })
                        }
                      >
                        حذف گفتگو
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-3 max-h-[420px] overflow-y-auto pe-1">
                  {loadingMessages && messages.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">در حال دریافت پیام‌ها...</p>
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
                                label={msg.senderRoleType === 'CLIENT' ? 'موکل' : 'تیم موسسه'}
                              />
                            </div>
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {msg.createdAt ? formatJalaliDateTime(msg.createdAt.toDate()) : 'در حال ثبت'}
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
                                دریافت سند پیوست: {msg.attachedDocTitle ?? msg.attachedDocId}
                              </Button>
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {activeThread.channelType === 'CLIENT_PORTAL' && msg.senderRoleType === 'STAFF' ? (
                              <>
                                <CheckCheck
                                  className={`h-3.5 w-3.5 ${
                                    clientHasRead ? 'text-[#14533C] dark:text-[#6EE7B7]' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {clientHasRead ? 'مشاهده‌شده توسط موکل' : 'در انتظار مشاهده موکل'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {othersReadCount > 0
                                    ? `مشاهده‌شده توسط ${toPersianDigits(othersReadCount)} عضو`
                                    : 'ثبت‌شده'}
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
                        label="پاسخ جدید"
                        placeholder={
                          activeThread.channelType === 'CLIENT_PORTAL'
                            ? 'پاسخ رسمی قابل مشاهده برای موکل را بنویسید...'
                            : 'یادداشت محرمانه داخلی بین اعضای تیم حقوقی...'
                        }
                        required
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                      />

                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="w-full sm:w-64">
                          <Select
                            label="پیوست سند از مخزن (اختیاری)"
                            value={replyDocId}
                            onChange={(e) => setReplyDocId(e.target.value)}
                            options={[
                              { value: '', label: 'بدون پیوست سند' },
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
                          ارسال پیام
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
                  مرکز اعلان‌های من ({toPersianDigits(notifications.length)})
                </h2>
              </div>
              {unreadCount > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void markAllNotificationsRead(activeFirm.firmId, notifications)}
                >
                  علامت‌گذاری همه به‌عنوان خوانده‌شده
                </Button>
              )}
            </div>

            {loadingNotifs ? (
              <LoadingState label="در حال بارگذاری اعلان‌ها..." />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" aria-hidden="true" />}
                title="اعلان جدیدی ثبت نشده است"
                description="با دریافت پیام جدید از موکل یا تغییر وضعیت مکاتبات، اعلان مرتبط بلافاصله اینجا نمایش داده می‌شود."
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
                          label={n.isRead ? 'خوانده‌شده' : NOTIFICATION_CATEGORY_LABELS_FA[n.category]}
                        />
                      </div>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">{n.body}</p>
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {n.createdAt ? formatJalaliDateTime(n.createdAt.toDate()) : ''}
                      </span>
                    </button>
                    {(n.recipientUid === user.uid || isAdminRole) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[#991B1B] dark:text-[#FCA5A5] shrink-0"
                        aria-label="حذف اعلان"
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
                        حذف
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
                تنظیمات دریافت اعلان‌ها
              </h3>
              <form onSubmit={handleSavePrefs} className="flex flex-col gap-3 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={inAppEnabled}
                    onChange={(e) => setInAppEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>نمایش اعلان‌های آنی در میز کار سامانه</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={emailDigestEnabled}
                    onChange={(e) => setEmailDigestEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>فعال‌سازی ارسال ایمیل پیام‌های پورتال و مهلت‌ها</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#334155] dark:text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={smsCriticalAlertsEnabled}
                    onChange={(e) => setSmsCriticalAlertsEnabled(e.target.checked)}
                    className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>فعال‌سازی پیامک فوری برای مهلت‌های دادگاه و نوبت‌ها</span>
                </label>
                <div className="pt-2">
                  <Button type="submit" size="sm" loading={savingPrefs}>
                    ذخیره تنظیمات شخصی
                  </Button>
                </div>
              </form>
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <div className="flex items-center gap-2 mb-3">
                <Mail className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  ارسال اعلان بیرونی (ایمیل / پیامک)
                </h3>
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-4">
                واسط امن ارسال اعلان از طریق سرور موسسه؛ در صورت عدم پیکربندی درگاه بیرونی، وضعیت بدون ارسال واقعی و به‌صورت شفاف گزارش می‌شود.
              </p>

              <form onSubmit={handleExternalDispatch} className="flex flex-col gap-3">
                <Select
                  label="کانال ارسال"
                  value={dispatchChannel}
                  onChange={(e) => setDispatchChannel(e.target.value as DeliveryChannel)}
                  options={DELIVERY_CHANNELS.map((c) => ({
                    value: c,
                    label: c === 'EMAIL' ? 'ایمیل اطلاع‌رسانی' : 'پیامک فوری (SMS)',
                  }))}
                />
                <Input
                  label="عنوان گیرنده (موکل یا همکار)"
                  required
                  placeholder="مثلاً: خانم مریم رضایی"
                  value={dispatchRecipient}
                  onChange={(e) => setDispatchRecipient(e.target.value)}
                />
                <Input
                  label="موضوع اعلان"
                  required
                  placeholder="مثلاً: یادآور جلسه رسیدگی فردا"
                  value={dispatchSubject}
                  onChange={(e) => setDispatchSubject(e.target.value)}
                />
                <Input
                  label="شماره پرونده (اختیاری)"
                  placeholder="M-1404-001"
                  dir="ltr"
                  className="text-end font-mono"
                  value={dispatchMatterRef}
                  onChange={(e) => setDispatchMatterRef(e.target.value)}
                />
                <Textarea
                  label="متن پیام ارسالی"
                  required
                  placeholder="لطفاً جهت هماهنگی جلسه رسیدگی به پورتال موکل مراجعه فرمایید."
                  value={dispatchBody}
                  onChange={(e) => setDispatchBody(e.target.value)}
                />

                {dispatchOutcome && (
                  <div className="rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
                    <strong>وضعیت درگاه: </strong>
                    {dispatchOutcome.detailFa}
                  </div>
                )}

                <Button type="submit" size="sm" loading={dispatching}>
                  ارسال آزمایشی از طریق سرور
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
        title="شروع گفتگوی پرونده‌محور جدید"
        description="انتخاب کانال بین گفتگوی محرمانه داخلی تیم و مکاتبه مستقیم پورتال موکل."
        footer={
          <>
            <Button variant="ghost" onClick={() => setThreadModalOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-thread-form" loading={savingThread}>
              ایجاد و ارسال پیام
            </Button>
          </>
        }
      >
        <form id="create-thread-form" onSubmit={handleCreateThread} className="flex flex-col gap-4">
          <Select
            label="کانال گفتگو"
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
                ? [{ value: 'INTERNAL_STAFF', label: MESSAGE_CHANNEL_LABELS_FA.INTERNAL_STAFF }]
                : []),
              ...(canWriteClient
                ? [{ value: 'CLIENT_PORTAL', label: MESSAGE_CHANNEL_LABELS_FA.CLIENT_PORTAL }]
                : []),
            ]}
          />

          {newChannelType === 'CLIENT_PORTAL' && portalMatters.length === 0 && (
            <div className="rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] inline-flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                هیچ پرونده‌ای به حساب کاربری پورتال موکل متصل نیست. برای پیام به موکل، ابتدا پرونده را در بخش پرونده‌ها به پورتال متصل کنید.
              </span>
            </div>
          )}

          <Select
            label={
              newChannelType === 'CLIENT_PORTAL'
                ? 'پرونده متصل به پورتال موکل'
                : 'پرونده مرتبط (اختیاری)'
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
                    { value: '', label: 'گفتگوی عمومی تیم موسسه (بدون پرونده)' },
                    ...matters.map((m) => ({
                      value: m.matterId,
                      label: `${m.internalRef} — ${m.title}`,
                    })),
                  ]
            }
          />

          <Input
            label="موضوع گفتگو"
            required
            placeholder="مثلاً: هماهنگی مدارک جلسه رسیدگی هفته آینده"
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
          />

          <Textarea
            label="متن پیام آغازین"
            required
            placeholder="متن پیام..."
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
          />

          <Select
            label="پیوست سند از مخزن (اختیاری)"
            value={newDocId}
            onChange={(e) => setNewDocId(e.target.value)}
            options={[
              { value: '', label: 'بدون پیوست' },
              ...attachableDocsForNewThread.map((d) => ({
                value: d.docId,
                label: d.title,
              })),
            ]}
            hint={
              newChannelType === 'CLIENT_PORTAL'
                ? 'در مکاتبات پورتال، تنها اسنادی قابل پیوست هستند که دسترسی مشاهده آن‌ها برای موکل فعال باشد.'
                : undefined
            }
          />
        </form>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
