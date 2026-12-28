import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Briefcase,
  Calendar,
  CheckSquare,
  CreditCard,
  FileText,
  FolderKanban,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  Scale,
  Settings,
  ShieldAlert,
  Sun,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import {
  getRoleLabel,
  hasPermission,
  isStaffRoleList,
  type PermissionCode,
} from '../../shared/auth/roles.ts';
import type { CurrencyUnit } from '../../shared/localization/currency.ts';
import type { TranslationKey } from '../../shared/localization/i18n.ts';
import { SHELL_EN, SHELL_FA } from '../../shared/localization/dictionaries/shell.ts';
import { getFirstZodErrorMessage } from '../../shared/validation/zodLocale.ts';
import {
  iranianMobileSchema,
  iranianNationalIdSchema,
  nonEmptyPersianTextSchema,
  safeEmailSchema,
} from '../../shared/validation/primitives.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AuthModal } from '../components/AuthModal.tsx';
import { BrandMark } from '../design-system/BrandMark.tsx';
import { Button } from '../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../design-system/DataTable.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../design-system/Input.tsx';
import { EmptyState, ErrorState, LoadingState } from '../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../design-system/StatusBadge.tsx';
import { useToast } from '../design-system/ToastProvider.tsx';
import type { AppView } from '../layouts/PublicTopBar.tsx';
import { fetchApiWithTimeout } from '../lib/apiClient.ts';
import { useFirmNotifications } from '../modules/messaging/useFirmMessaging.ts';
import { useI18n, useTheme } from '../theme/ThemeProvider.tsx';

const FirmOnboardingView = lazy(() =>
  import('../modules/identity/FirmOnboardingView.tsx').then((m) => ({ default: m.FirmOnboardingView })),
);
const FirmSettingsSection = lazy(() =>
  import('../modules/identity/FirmSettingsSection.tsx').then((m) => ({ default: m.FirmSettingsSection })),
);
const ProfileSecuritySection = lazy(() =>
  import('../modules/identity/ProfileSecuritySection.tsx').then((m) => ({ default: m.ProfileSecuritySection })),
);
const TeamSection = lazy(() =>
  import('../modules/identity/TeamSection.tsx').then((m) => ({ default: m.TeamSection })),
);
const ClientsCrmSection = lazy(() =>
  import('../modules/crm/ClientsCrmSection.tsx').then((m) => ({ default: m.ClientsCrmSection })),
);
const IntakeAndConsultationsSection = lazy(() =>
  import('../modules/crm/IntakeAndConsultationsSection.tsx').then((m) => ({
    default: m.IntakeAndConsultationsSection,
  })),
);
const MattersSection = lazy(() =>
  import('../modules/matters/MattersSection.tsx').then((m) => ({ default: m.MattersSection })),
);
const PortalMattersSection = lazy(() =>
  import('../modules/matters/PortalMattersSection.tsx').then((m) => ({ default: m.PortalMattersSection })),
);
const DocumentsSection = lazy(() =>
  import('../modules/documents/DocumentsSection.tsx').then((m) => ({ default: m.DocumentsSection })),
);
const PortalDocumentsSection = lazy(() =>
  import('../modules/documents/PortalDocumentsSection.tsx').then((m) => ({
    default: m.PortalDocumentsSection,
  })),
);
const AiAssistantSection = lazy(() =>
  import('../modules/ai/AiAssistantSection.tsx').then((m) => ({ default: m.AiAssistantSection })),
);
const FinanceSection = lazy(() =>
  import('../modules/finance/FinanceSection.tsx').then((m) => ({ default: m.FinanceSection })),
);
const PortalInvoicesSection = lazy(() =>
  import('../modules/finance/PortalInvoicesSection.tsx').then((m) => ({
    default: m.PortalInvoicesSection,
  })),
);
const CommunicationsSection = lazy(() =>
  import('../modules/messaging/CommunicationsSection.tsx').then((m) => ({
    default: m.CommunicationsSection,
  })),
);
const PortalMessagesSection = lazy(() =>
  import('../modules/messaging/PortalMessagesSection.tsx').then((m) => ({
    default: m.PortalMessagesSection,
  })),
);
const CalendarSection = lazy(() =>
  import('../modules/schedule/CalendarSection.tsx').then((m) => ({ default: m.CalendarSection })),
);
const PortalScheduleSection = lazy(() =>
  import('../modules/schedule/PortalScheduleSection.tsx').then((m) => ({
    default: m.PortalScheduleSection,
  })),
);
const TasksSection = lazy(() =>
  import('../modules/schedule/TasksSection.tsx').then((m) => ({ default: m.TasksSection })),
);
const WorkspaceOverviewSection = lazy(() =>
  import('../modules/schedule/WorkspaceOverviewSection.tsx').then((m) => ({
    default: m.WorkspaceOverviewSection,
  })),
);
const FirmReportsSection = lazy(() =>
  import('../modules/reports/FirmReportsSection.tsx').then((m) => ({ default: m.FirmReportsSection })),
);

interface NavSectionItem {
  id: string;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  label: string;
  labelEn: string;
  description: string;
  icon: React.ReactNode;
  requiredAnyPermissions?: PermissionCode[];
}

export const WORKSPACE_NAV_CONFIG: NavSectionItem[] = [
  { id: 'overview', labelKey: 'nav.overview.label', descKey: 'nav.overview.desc', label: SHELL_FA['nav.overview.label'], labelEn: SHELL_EN['nav.overview.label'], description: SHELL_FA['nav.overview.desc'], icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'matters', labelKey: 'nav.matters.label', descKey: 'nav.matters.desc', label: SHELL_FA['nav.matters.label'], labelEn: SHELL_EN['nav.matters.label'], description: SHELL_FA['nav.matters.desc'], icon: <Briefcase className="h-4 w-4" />, requiredAnyPermissions: ['matter.read'] },
  { id: 'clients', labelKey: 'nav.clients.label', descKey: 'nav.clients.desc', label: SHELL_FA['nav.clients.label'], labelEn: SHELL_EN['nav.clients.label'], description: SHELL_FA['nav.clients.desc'], icon: <Users className="h-4 w-4" />, requiredAnyPermissions: ['crm.clients.read'] },
  { id: 'intake', labelKey: 'nav.intake.label', descKey: 'nav.intake.desc', label: SHELL_FA['nav.intake.label'], labelEn: SHELL_EN['nav.intake.label'], description: SHELL_FA['nav.intake.desc'], icon: <UserPlus className="h-4 w-4" />, requiredAnyPermissions: ['crm.inquiries.read', 'crm.conflicts.run', 'crm.consultations.read'] },
  { id: 'calendar', labelKey: 'nav.calendar.label', descKey: 'nav.calendar.desc', label: SHELL_FA['nav.calendar.label'], labelEn: SHELL_EN['nav.calendar.label'], description: SHELL_FA['nav.calendar.desc'], icon: <Calendar className="h-4 w-4" />, requiredAnyPermissions: ['calendar.read'] },
  { id: 'tasks', labelKey: 'nav.tasks.label', descKey: 'nav.tasks.desc', label: SHELL_FA['nav.tasks.label'], labelEn: SHELL_EN['nav.tasks.label'], description: SHELL_FA['nav.tasks.desc'], icon: <CheckSquare className="h-4 w-4" />, requiredAnyPermissions: ['tasks.read', 'deadlines.verify'] },
  { id: 'documents', labelKey: 'nav.documents.label', descKey: 'nav.documents.desc', label: SHELL_FA['nav.documents.label'], labelEn: SHELL_EN['nav.documents.label'], description: SHELL_FA['nav.documents.desc'], icon: <FileText className="h-4 w-4" />, requiredAnyPermissions: ['documents.read'] },
  { id: 'communication', labelKey: 'nav.communication.label', descKey: 'nav.communication.desc', label: SHELL_FA['nav.communication.label'], labelEn: SHELL_EN['nav.communication.label'], description: SHELL_FA['nav.communication.desc'], icon: <MessageSquare className="h-4 w-4" />, requiredAnyPermissions: ['messages.internal.read', 'messages.client.read', 'notifications.read'] },
  { id: 'finance', labelKey: 'nav.finance.label', descKey: 'nav.finance.desc', label: SHELL_FA['nav.finance.label'], labelEn: SHELL_EN['nav.finance.label'], description: SHELL_FA['nav.finance.desc'], icon: <CreditCard className="h-4 w-4" />, requiredAnyPermissions: ['finance.read', 'finance.manage'] },
  { id: 'ai-assistant', labelKey: 'nav.ai-assistant.label', descKey: 'nav.ai-assistant.desc', label: SHELL_FA['nav.ai-assistant.label'], labelEn: SHELL_EN['nav.ai-assistant.label'], description: SHELL_FA['nav.ai-assistant.desc'], icon: <Bot className="h-4 w-4" />, requiredAnyPermissions: ['ai.assistant.use', 'ai.config.manage'] },
  { id: 'reports', labelKey: 'nav.reports.label', descKey: 'nav.reports.desc', label: SHELL_FA['nav.reports.label'], labelEn: SHELL_EN['nav.reports.label'], description: SHELL_FA['nav.reports.desc'], icon: <Activity className="h-4 w-4" />, requiredAnyPermissions: ['reports.firm.read', 'reports.team.read', 'reports.own.read', 'reports.finance.read', 'reports.schedule.read', 'firm.audit.read'] },
  { id: 'team', labelKey: 'nav.team.label', descKey: 'nav.team.desc', label: SHELL_FA['nav.team.label'], labelEn: SHELL_EN['nav.team.label'], description: SHELL_FA['nav.team.desc'], icon: <Scale className="h-4 w-4" />, requiredAnyPermissions: ['firm.members.manage', 'firm.invitations.manage'] },
  { id: 'settings', labelKey: 'nav.settings.label', descKey: 'nav.settings.desc', label: SHELL_FA['nav.settings.label'], labelEn: SHELL_EN['nav.settings.label'], description: SHELL_FA['nav.settings.desc'], icon: <Settings className="h-4 w-4" />, requiredAnyPermissions: ['firm.settings.manage', 'firm.data.manage'] },
  { id: 'profile', labelKey: 'nav.profile.label', descKey: 'nav.profile.desc', label: SHELL_FA['nav.profile.label'], labelEn: SHELL_EN['nav.profile.label'], description: SHELL_FA['nav.profile.desc'], icon: <UserCog className="h-4 w-4" /> },
];

export function canAccessWorkspaceSection(sectionId: string, roles: readonly string[]): boolean {
  if (sectionId === 'design-kit' || sectionId === 'overview' || sectionId === 'profile') {
    return true;
  }
  const item = WORKSPACE_NAV_CONFIG.find((n) => n.id === sectionId);
  if (!item) {
    return false;
  }
  if (!item.requiredAnyPermissions || item.requiredAnyPermissions.length === 0) {
    return true;
  }
  return item.requiredAnyPermissions.some((perm) => hasPermission(roles, perm));
}

export function getVisibleWorkspaceNavIds(roles: readonly string[] | null | undefined): string[] {
  if (!roles || roles.length === 0) {
    return WORKSPACE_NAV_CONFIG.map((item) => item.id);
  }
  return WORKSPACE_NAV_CONFIG.filter((item) => canAccessWorkspaceSection(item.id, roles)).map(
    (item) => item.id,
  );
}

const LAWYER_NAV = WORKSPACE_NAV_CONFIG;

const PORTAL_NAV: NavSectionItem[] = [
  { id: 'portal-overview', labelKey: 'nav.portal-overview.label', descKey: 'nav.portal-overview.desc', label: SHELL_FA['nav.portal-overview.label'], labelEn: SHELL_EN['nav.portal-overview.label'], description: SHELL_FA['nav.portal-overview.desc'], icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'portal-matters', labelKey: 'nav.portal-matters.label', descKey: 'nav.portal-matters.desc', label: SHELL_FA['nav.portal-matters.label'], labelEn: SHELL_EN['nav.portal-matters.label'], description: SHELL_FA['nav.portal-matters.desc'], icon: <FolderKanban className="h-4 w-4" /> },
  { id: 'portal-documents', labelKey: 'nav.portal-documents.label', descKey: 'nav.portal-documents.desc', label: SHELL_FA['nav.portal-documents.label'], labelEn: SHELL_EN['nav.portal-documents.label'], description: SHELL_FA['nav.portal-documents.desc'], icon: <FileText className="h-4 w-4" /> },
  { id: 'portal-appointments', labelKey: 'nav.portal-appointments.label', descKey: 'nav.portal-appointments.desc', label: SHELL_FA['nav.portal-appointments.label'], labelEn: SHELL_EN['nav.portal-appointments.label'], description: SHELL_FA['nav.portal-appointments.desc'], icon: <Calendar className="h-4 w-4" /> },
  { id: 'portal-messages', labelKey: 'nav.portal-messages.label', descKey: 'nav.portal-messages.desc', label: SHELL_FA['nav.portal-messages.label'], labelEn: SHELL_EN['nav.portal-messages.label'], description: SHELL_FA['nav.portal-messages.desc'], icon: <MessageSquare className="h-4 w-4" /> },
  { id: 'portal-invoices', labelKey: 'nav.portal-invoices.label', descKey: 'nav.portal-invoices.desc', label: SHELL_FA['nav.portal-invoices.label'], labelEn: SHELL_EN['nav.portal-invoices.label'], description: SHELL_FA['nav.portal-invoices.desc'], icon: <CreditCard className="h-4 w-4" /> },
  { id: 'portal-profile', labelKey: 'nav.portal-profile.label', descKey: 'nav.portal-profile.desc', label: SHELL_FA['nav.portal-profile.label'], labelEn: SHELL_EN['nav.portal-profile.label'], description: SHELL_FA['nav.portal-profile.desc'], icon: <Settings className="h-4 w-4" /> },
];

interface ModuleShowcaseRow {
  id: string;
  orderNumber: number;
  titleKey: TranslationKey;
  status: 'active' | 'sandbox';
  statusKey: TranslationKey;
  sampleFee: number;
  currency: CurrencyUnit;
}

const ACTIVE_MODULE_ROWS: ModuleShowcaseRow[] = [
  { id: 'm1', orderNumber: 1, titleKey: 'designLab.row1Title', status: 'active', statusKey: 'designLab.statusActive', sampleFee: 0, currency: 'IRT' },
  { id: 'm2', orderNumber: 2, titleKey: 'designLab.row2Title', status: 'active', statusKey: 'designLab.statusActive', sampleFee: 15000000, currency: 'IRT' },
  { id: 'm3', orderNumber: 3, titleKey: 'designLab.row3Title', status: 'active', statusKey: 'designLab.statusActive', sampleFee: 0, currency: 'IRT' },
  { id: 'm4', orderNumber: 4, titleKey: 'designLab.row4Title', status: 'sandbox', statusKey: 'designLab.statusSandbox', sampleFee: 25000000, currency: 'IRR' },
  { id: 'm5', orderNumber: 5, titleKey: 'designLab.row5Title', status: 'active', statusKey: 'designLab.statusActive', sampleFee: 0, currency: 'IRT' },
];

interface HealthApiResponse {
  status: string;
  service: string;
  phase: string;
  environment?: string;
  timezone: string;
  issues?: string[];
  capabilities?: {
    aiConfigured: boolean;
    emailConfigured: boolean;
    smsConfigured: boolean;
    paymentGatewayMode: string;
    payment?: {
      activeGatewayMode: 'SANDBOX' | 'LIVE_PSP' | 'UNAVAILABLE';
      sandboxAvailable: boolean;
      livePspImplemented: boolean;
      livePspCredentialsPresent: boolean;
      livePspEnabled: boolean;
      livePspAvailable: boolean;
      serviceStatus: 'OPERATIONAL_SANDBOX' | 'OPERATIONAL_LIVE' | 'MISCONFIGURED' | 'UNAVAILABLE';
    };
  };
  checks?: {
    ready?: boolean;
    paymentSandboxReady?: boolean;
    paymentLiveReady?: boolean;
  };
  timestamp: string;
  traceId: string | null;
}

interface WorkspaceShellPageProps {
  mode: 'workspace' | 'portal';
  initialSectionId?: string;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export function WorkspaceShellPage({
  mode,
  initialSectionId,
  onNavigate,
}: WorkspaceShellPageProps) {
  const { theme, toggleTheme } = useTheme();
  const {
    locale,
    isEn,
    toggleLocale,
    t,
    formatMoney,
    formatDate,
    formatDigits,
  } = useI18n();
  const { notify } = useToast();
  const { unreadCount: unreadNotificationCount } = useFirmNotifications();
  const {
    authReady,
    user,
    profile,
    userFirmLinks,
    activeFirmId,
    setActiveFirmId,
    activeFirm,
    activeMembership,
    signOutUser,
  } = useAuth();

  const navItems =
    mode === 'workspace'
      ? activeMembership
        ? LAWYER_NAV.filter((item) => canAccessWorkspaceSection(item.id, activeMembership.roles))
        : LAWYER_NAV
      : PORTAL_NAV;
  const defaultSection = initialSectionId ?? navItems[0]?.id ?? (mode === 'workspace' ? 'overview' : 'portal-overview');
  const [activeSection, setActiveSection] = useState<string>(defaultSection);
  const [intakeTab, setIntakeTab] = useState<'inquiries' | 'conflicts' | 'consultations'>('inquiries');
  const [commTab, setCommTab] = useState<'threads' | 'notifications'>('threads');
  const [portalMsgTab, setPortalMsgTab] = useState<'messages' | 'notifications'>('messages');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [createSignals, setCreateSignals] = useState({
    client: 0,
    matter: 0,
    event: 0,
    task: 0,
  });

  const drawerRef = useRef<HTMLElement>(null);
  const drawerTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const container = drawerRef.current;
    const getFocusable = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLElement>(
              'button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null)
        : [];

    const initialFocusables = getFocusable();
    initialFocusables[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (event.key === 'Tab' && container) {
        const focusables = getFocusable();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !container.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !container.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const prevOverflow = document.body.style.overflow;
    const triggerEl = drawerTriggerRef.current;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      triggerEl?.focus();
    };
  }, [drawerOpen]);

  const handleQuickAction = (action: 'client' | 'matter' | 'event' | 'task') => {
    setCreateSignals((prev) => ({ ...prev, [action]: prev[action] + 1 }));
    if (action === 'client') setActiveSection('clients');
    else if (action === 'matter') setActiveSection('matters');
    else if (action === 'event') setActiveSection('calendar');
    else if (action === 'task') setActiveSection('tasks');
  };

  useEffect(() => {
    if (initialSectionId) {
      setActiveSection(initialSectionId);
    } else {
      setActiveSection(mode === 'workspace' ? 'overview' : 'portal-overview');
    }
  }, [mode, initialSectionId]);

  // Design System Kit interactive states
  const [tableState, setTableState] = useState<'ready' | 'loading' | 'empty' | 'error'>('ready');
  const [modalOpen, setModalOpen] = useState(false);
  const [buttonLoading, setButtonLoading] = useState(false);
  const [healthInfo, setHealthInfo] = useState<HealthApiResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const [fullName, setFullName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [roleType, setRoleType] = useState('LAWYER');
  const [notes, setNotes] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const checkHealthEndpoint = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const response = await fetchApiWithTimeout(
        fetch,
        '/api/v1/health',
        {},
        { timeoutMs: 10_000, retryOnGetOnly: true, maxGetRetries: 1 },
      );
      if (!response.ok) {
        throw new Error(t('designLab.healthHttpError', { status: response.status }));
      }
      const data = (await response.json()) as HealthApiResponse;
      setHealthInfo(data);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : t('designLab.healthNetworkError'));
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    if (activeSection === 'design-kit' && !healthInfo && !healthLoading) {
      void checkHealthEndpoint();
    }
  }, [activeSection]);

  const handleValidateForm = (event: React.FormEvent) => {
    event.preventDefault();
    const errors: Record<string, string> = {};

    const nameResult = nonEmptyPersianTextSchema(3, 80).safeParse(fullName);
    if (!nameResult.success) {
      errors.fullName = getFirstZodErrorMessage(nameResult.error, locale);
    }
    const nidResult = iranianNationalIdSchema.safeParse(nationalId);
    if (!nidResult.success) {
      errors.nationalId = getFirstZodErrorMessage(nidResult.error, locale);
    }
    const mobileResult = iranianMobileSchema.safeParse(mobile);
    if (!mobileResult.success) {
      errors.mobile = getFirstZodErrorMessage(mobileResult.error, locale);
    }
    const emailResult = safeEmailSchema.safeParse(email);
    if (!emailResult.success) {
      errors.email = getFirstZodErrorMessage(emailResult.error, locale);
    }

    setFormErrors(errors);
    if (Object.keys(errors).length === 0) {
      notify({
        tone: 'success',
        title: t('designLab.validationSuccess'),
      });
    } else {
      notify({
        tone: 'error',
        title: t('designLab.validationFailTitle'),
        description: t('designLab.validationFailDesc'),
      });
    }
  };

  const columns: ColumnDef<ModuleShowcaseRow>[] = [
    {
      key: 'order',
      header: t('designLab.colOrder'),
      numeric: true,
      sortValue: (row) => row.orderNumber,
      render: (row) => formatDigits(row.orderNumber),
    },
    {
      key: 'title',
      header: t('designLab.colModule'),
      sortValue: (row) => t(row.titleKey),
      render: (row) => <span className="font-medium">{t(row.titleKey)}</span>,
    },
    {
      key: 'status',
      header: t('designLab.colStatus'),
      render: (row) => {
        const toneMap: Record<ModuleShowcaseRow['status'], StatusTone> = {
          active: 'success',
          sandbox: 'info',
        };
        return <StatusBadge tone={toneMap[row.status]} label={t(row.statusKey)} />;
      },
    },
    {
      key: 'money',
      header: t('designLab.colCurrency'),
      align: 'end',
      numeric: true,
      sortValue: (row) => row.sampleFee,
      render: (row) => (row.sampleFee > 0 ? formatMoney(row.sampleFee, row.currency) : '—'),
    },
  ];

  const matchedNavItem = navItems.find((item) => item.id === activeSection) ?? navItems[0];
  const currentTitle =
    activeSection === 'design-kit' ? t('shell.designLabTitle') : t(matchedNavItem.labelKey);
  const currentDesc =
    activeSection === 'design-kit' ? t('shell.designLabDesc') : t(matchedNavItem.descKey);

  const isClientOnlyInFirm =
    activeMembership !== null && !isStaffRoleList(activeMembership.roles);

  const renderMainBody = () => {
    if (activeSection === 'design-kit') {
      return (
        <div className="flex flex-col gap-6">
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] flex flex-wrap items-center gap-2">
                  <span>{t('designLab.healthTitle')}</span>
                  <code
                    dir="ltr"
                    className="font-mono text-xs px-1.5 py-0.5 rounded-sm bg-[#EFEAE0] dark:bg-[#162032] text-[#735118] dark:text-[#D1AA63]"
                  >
                    /api/v1/health
                  </code>
                </h2>
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                  {t('designLab.healthDesc')}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                loading={healthLoading}
                onClick={() => void checkHealthEndpoint()}
              >
                {t('designLab.healthRefresh')}
              </Button>
            </div>
            {healthLoading ? (
              <LoadingState label={t('designLab.healthLoading')} />
            ) : healthError ? (
              <ErrorState description={healthError} onRetry={() => void checkHealthEndpoint()} />
            ) : healthInfo ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] text-sm">
                <div className="py-1">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('designLab.healthStatusLabel')}
                  </p>
                  <div className="mt-1.5">
                    {healthInfo.checks?.ready === false || healthInfo.status === 'degraded' ? (
                      <StatusBadge tone="warning" label={t('designLab.healthDegraded')} />
                    ) : (
                      <StatusBadge tone="success" label={t('designLab.healthReady')} />
                    )}
                  </div>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('designLab.healthTimezone')}
                  </p>
                  <p className="mt-1.5 font-mono text-xs tabular-nums">{healthInfo.timezone}</p>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('designLab.healthCapabilitiesLabel')}
                  </p>
                  <p className="mt-1.5 text-xs text-[#0F172A] dark:text-[#F4EFE6]">
                    {healthInfo.capabilities?.aiConfigured
                      ? t('designLab.healthAiOn')
                      : t('designLab.healthAiOff')}{' '}
                    ·{' '}
                    {healthInfo.capabilities?.payment?.livePspAvailable
                      ? t('designLab.healthLivePsp')
                      : healthInfo.capabilities?.payment?.sandboxAvailable ||
                          (healthInfo.capabilities?.paymentGatewayMode === 'SANDBOX' &&
                            healthInfo.checks?.paymentSandboxReady !== false)
                        ? t('designLab.healthSandbox')
                        : t('designLab.healthGatewayOff')}
                  </p>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('designLab.healthTraceId')}
                  </p>
                  <p className="mt-1.5 font-mono text-xs tabular-nums truncate">
                    {healthInfo.traceId ?? '—'}
                  </p>
                </div>
              </div>
            ) : null}
          </section>

          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-4">
              {t('designLab.controlsTitle')}
            </h2>
            <div className="flex flex-wrap items-center gap-3 pb-6 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <Button
                onClick={() => {
                  setButtonLoading(true);
                  window.setTimeout(() => setButtonLoading(false), 1000);
                }}
                loading={buttonLoading}
              >
                {t('designLab.primaryAction')}
              </Button>
              <Button variant="secondary" onClick={() => setModalOpen(true)}>
                {t('designLab.openDialog')}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  notify({
                    tone: 'info',
                    title: t('designLab.toastTitle'),
                    description: t('designLab.toastDesc'),
                  })
                }
              >
                {t('designLab.showToast')}
              </Button>
              <Button variant="ghost">{t('designLab.ghostAction')}</Button>
              <Button variant="danger">{t('designLab.dangerAction')}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-5">
              <StatusBadge tone="neutral" label={t('designLab.badgeDraft')} />
              <StatusBadge tone="info" label={t('designLab.badgeReview')} />
              <StatusBadge tone="success" label={t('designLab.badgeApproved')} />
              <StatusBadge tone="warning" label={t('designLab.badgeWaitingClient')} />
              <StatusBadge tone="danger" label={t('designLab.badgeUrgent')} />
            </div>
          </section>

          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-4">
              {t('designLab.zodFormTitle')}
            </h2>
            <form onSubmit={handleValidateForm} noValidate className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label={t('designLab.fullNameLabel')}
                placeholder={t('designLab.fullNamePlaceholder')}
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                error={formErrors.fullName}
              />
              <Input
                label={t('designLab.nationalIdLabel')}
                placeholder={t('designLab.nationalIdPlaceholder')}
                dir="ltr"
                className={`${isEn ? 'text-start' : 'text-end'} font-mono tabular-nums`}
                required
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                error={formErrors.nationalId}
              />
              <Input
                label={t('designLab.mobileLabel')}
                placeholder="09123456789"
                dir="ltr"
                className={`${isEn ? 'text-start' : 'text-end'} font-mono tabular-nums`}
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                error={formErrors.mobile}
              />
              <Input
                label={t('designLab.emailLabel')}
                type="email"
                placeholder="name@example.com"
                dir="ltr"
                className={isEn ? 'text-start' : 'text-end'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={formErrors.email}
              />
              <div className="md:col-span-2">
                <Select
                  label={t('designLab.sampleRoleLabel')}
                  value={roleType}
                  onChange={(e) => setRoleType(e.target.value)}
                  options={[
                    { value: 'LAWYER', label: getRoleLabel('LAWYER', locale) },
                    { value: 'LEGAL_ASSISTANT', label: getRoleLabel('LEGAL_ASSISTANT', locale) },
                    { value: 'FIRM_ADMIN', label: getRoleLabel('FIRM_ADMIN', locale) },
                    { value: 'CLIENT', label: getRoleLabel('CLIENT', locale) },
                  ]}
                />
              </div>
              <div className="md:col-span-2">
                <Textarea
                  label={t('designLab.notesLabel')}
                  placeholder={t('designLab.notesPlaceholder')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="md:col-span-2 flex justify-end pt-2">
                <Button type="submit">{t('designLab.validateBtn')}</Button>
              </div>
            </form>
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('designLab.tableSectionTitle')}
              </h2>
              <div className="flex items-center gap-1 p-1 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                {(
                  [
                    ['ready', t('designLab.stateData')],
                    ['loading', t('designLab.stateLoading')],
                    ['empty', t('designLab.stateEmpty')],
                    ['error', t('designLab.stateError')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={tableState === key}
                    onClick={() => setTableState(key)}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                      tableState === key
                        ? 'bg-[#FDFCF9] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#2C3A52]'
                        : 'text-[#526071] dark:text-[#9AA8BA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {tableState === 'error' ? (
              <ErrorState
                title={t('designLab.tableErrTitle')}
                description={t('designLab.tableErrDesc')}
                onRetry={() => setTableState('ready')}
              />
            ) : (
              <DataTable
                columns={columns}
                rows={tableState === 'empty' ? [] : ACTIVE_MODULE_ROWS}
                rowKey={(row) => row.id}
                loading={tableState === 'loading'}
              />
            )}
          </section>
        </div>
      );
    }

    if (!authReady) {
      return <LoadingState label={t('shell.checkingAuth')} />;
    }

    if (!user) {
      return (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<Lock className="h-5 w-5" aria-hidden="true" />}
            title={t('shell.signInRequiredTitle')}
            description={t('shell.signInRequiredDesc')}
            action={
              <Button onClick={() => setAuthModalOpen(true)}>
                {t('shell.signInAccount')}
              </Button>
            }
          />
        </div>
      );
    }

    if (!user.emailVerified) {
      return (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
            title={t('shell.emailUnverifiedTitle')}
            description={t('shell.emailUnverifiedDesc')}
            action={
              <div className="flex flex-wrap gap-3 justify-center">
                <Button
                  onClick={() => {
                    void sendEmailVerification(user).then(() => {
                      notify({
                        tone: 'success',
                        title: t('shell.verificationResentToast'),
                      });
                    });
                  }}
                >
                  {t('shell.resendVerification')}
                </Button>
                <Button variant="outline" onClick={() => void signOutUser()}>
                  {t('shell.signOutAccount')}
                </Button>
              </div>
            }
          />
        </div>
      );
    }

    // Personal profile & sessions can be edited even before joining a firm
    if (activeSection === 'profile' || activeSection === 'portal-profile') {
      return <ProfileSecuritySection />;
    }

    // If user belongs to no firm yet, show onboarding view
    if (userFirmLinks.length === 0 || !activeFirm || !activeMembership) {
      return <FirmOnboardingView />;
    }

    // Enforce separation between Staff Workspace and Client-only role
    if (mode === 'workspace' && isClientOnlyInFirm) {
      return (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
            title={t('shell.clientRestrictedTitle')}
            description={t('shell.clientRestrictedDesc')}
            action={
              <Button onClick={() => onNavigate('portal', 'portal-overview')}>
                {t('shell.goToPortal')}
              </Button>
            }
          />
        </div>
      );
    }

    if (mode === 'workspace' && !canAccessWorkspaceSection(activeSection, activeMembership.roles)) {
      return (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
            title={t('shell.noPermissionTitle')}
            description={t('shell.noPermissionDesc')}
            action={
              <Button variant="outline" onClick={() => setActiveSection('overview')}>
                {t('shell.returnOverview')}
              </Button>
            }
          />
        </div>
      );
    }

    if (activeSection === 'overview') {
      return (
        <WorkspaceOverviewSection
          mode="workspace"
          onOpenSection={setActiveSection}
          onQuickAction={handleQuickAction}
        />
      );
    }

    if (activeSection === 'portal-overview') {
      return <WorkspaceOverviewSection mode="portal" onOpenSection={setActiveSection} />;
    }

    if (activeSection === 'calendar') {
      return <CalendarSection autoOpenCreateSignal={createSignals.event} />;
    }

    if (activeSection === 'tasks') {
      return <TasksSection autoOpenCreateTaskSignal={createSignals.task} />;
    }

    if (activeSection === 'portal-appointments') {
      return <PortalScheduleSection />;
    }

    if (activeSection === 'matters') {
      return <MattersSection autoOpenCreateSignal={createSignals.matter} />;
    }

    if (activeSection === 'portal-matters') {
      return <PortalMattersSection />;
    }

    if (activeSection === 'documents') {
      return <DocumentsSection />;
    }

    if (activeSection === 'portal-documents') {
      return <PortalDocumentsSection />;
    }

    if (activeSection === 'communication') {
      return (
        <CommunicationsSection
          initialTab={commTab}
          onOpenSection={setActiveSection}
        />
      );
    }

    if (activeSection === 'portal-messages') {
      return <PortalMessagesSection initialTab={portalMsgTab} />;
    }

    if (activeSection === 'finance') {
      return <FinanceSection />;
    }

    if (activeSection === 'portal-invoices') {
      return <PortalInvoicesSection />;
    }

    if (activeSection === 'ai-assistant') {
      return <AiAssistantSection />;
    }

    if (activeSection === 'reports') {
      return <FirmReportsSection />;
    }

    if (activeSection === 'clients') {
      return (
        <ClientsCrmSection
          autoOpenCreateSignal={createSignals.client}
          onOpenConflictsTab={() => {
            setIntakeTab('conflicts');
            setActiveSection('intake');
          }}
        />
      );
    }

    if (activeSection === 'intake') {
      return <IntakeAndConsultationsSection key={intakeTab} initialTab={intakeTab} />;
    }

    if (activeSection === 'team') {
      return <TeamSection />;
    }

    if (activeSection === 'settings') {
      return <FirmSettingsSection />;
    }

    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6 mb-6 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {currentTitle}
            </h2>
            <p className="mt-1 text-xs text-[#526071] dark:text-[#9AA8BA]">
              {t('shell.activeFirmLabel', { firm: activeFirm.name })}
            </p>
          </div>
          <StatusBadge tone="neutral" label={t('shell.unavailableBadge')} />
        </div>

        <EmptyState
          title={t('shell.sectionUnavailableTitle', { section: currentTitle })}
          description={currentDesc}
          action={
            mode === 'workspace' ? (
              <Button variant="outline" onClick={() => setActiveSection('overview')}>
                {t('shell.returnWorkspaceOverview')}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setActiveSection('portal-overview')}>
                {t('shell.returnPortalOverview')}
              </Button>
            )
          }
        />
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#FDFCF9] dark:bg-[#0D1420] border-e border-[#DFD9CB] dark:border-[#222E42]">
      <div className="h-14 px-5 flex items-center justify-between border-b border-[#DFD9CB] dark:border-[#222E42]">
        <button
          type="button"
          onClick={() => onNavigate('public')}
          className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63] rounded-md"
        >
          <BrandMark />
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label={t('shell.closeDrawerAria')}
          className="lg:hidden min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-[#526071] hover:bg-[#EFEAE0] dark:text-[#9AA8BA] dark:hover:bg-[#162032] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Multi-Firm Tenant Switcher when authenticated */}
      {user && userFirmLinks.length > 0 && (
        <div className="px-4 py-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <label
            htmlFor="firm-switcher"
            className="block text-[11px] font-medium text-[#526071] dark:text-[#9AA8BA] mb-1.5"
          >
            {t('shell.activeFirm')}
          </label>
          <select
            id="firm-switcher"
            value={activeFirmId ?? ''}
            onChange={(e) => setActiveFirmId(e.target.value)}
            className="sina-select-chevron w-full min-h-[38px] rounded-[5px] border border-[#DFD9CB] dark:border-[#26354C] bg-[#F7F4EC] dark:bg-[#101723] ps-2.5 pe-8 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8C6623]/25 dark:focus-visible:ring-[#D1AA63]/25 focus:border-[#8C6623] dark:focus:border-[#D1AA63]"
          >
            {userFirmLinks.map((link) => (
              <option key={link.firmId} value={link.firmId}>
                {link.firmName} ({link.roles.map((r) => getRoleLabel(r, locale)).join(t('common.listSeparator'))})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="px-4 py-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
        <div className={`grid ${isClientOnlyInFirm ? 'grid-cols-1' : 'grid-cols-2'} gap-1 p-1 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#090E17]`}>
          {!isClientOnlyInFirm && (
            <button
              type="button"
              aria-pressed={mode === 'workspace'}
              onClick={() => {
                onNavigate('workspace', 'overview');
                setDrawerOpen(false);
              }}
              className={`min-h-[36px] py-1.5 px-2 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'workspace'
                  ? 'bg-[#FDFCF9] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#2C3A52]'
                  : 'text-[#526071] dark:text-[#9AA8BA] border border-transparent'
              }`}
            >
              {t('shell.workspaceTab')}
            </button>
          )}
          <button
            type="button"
            aria-pressed={mode === 'portal'}
            onClick={() => {
              onNavigate('portal', 'portal-overview');
              setDrawerOpen(false);
            }}
            className={`min-h-[36px] py-1.5 px-2 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'portal'
                ? 'bg-[#FDFCF9] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#2C3A52]'
                : 'text-[#526071] dark:text-[#9AA8BA] border border-transparent'
            }`}
          >
            {t('shell.portalTab')}
          </button>
        </div>
      </div>

      <nav aria-label={t('shell.navAria')} className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-0.5">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          const showUnread =
            (item.id === 'communication' || item.id === 'portal-messages') &&
            unreadNotificationCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setDrawerOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[5px] text-[13px] transition-colors cursor-pointer border ${
                active
                  ? 'bg-[#EFEAE0] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] font-semibold border-[#D4C7AE] dark:border-[#2C3A52]'
                  : 'border-transparent text-[#414E61] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#141D2C]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-1.5 start-0 w-[2.5px] rounded-full bg-[#8C6623] dark:bg-[#D1AA63]"
                />
              )}
              <span className="inline-flex items-center gap-2.5 truncate">
                <span className={active ? 'text-[#8C6623] dark:text-[#D1AA63]' : 'opacity-70'}>
                  {item.icon}
                </span>
                <span className="truncate">{t(item.labelKey)}</span>
              </span>
              {showUnread && (
                <span
                  className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-mono tabular-nums shrink-0 bg-[#0F172A] text-[#FDFCF9] dark:bg-[#D1AA63] dark:text-[#090E17]"
                >
                  {formatDigits(unreadNotificationCount)}
                </span>
              )}
            </button>
          );
        })}

        <div className="my-3 border-t border-[#DFD9CB] dark:border-[#222E42]" />

        <button
          type="button"
          onClick={() => {
            setActiveSection('design-kit');
            setDrawerOpen(false);
          }}
          aria-current={activeSection === 'design-kit' ? 'page' : undefined}
          className={`relative w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[5px] text-[13px] transition-colors cursor-pointer border ${
            activeSection === 'design-kit'
              ? 'bg-[#EFEAE0] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] font-semibold border-[#D4C7AE] dark:border-[#2C3A52]'
              : 'border-transparent text-[#414E61] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#141D2C]'
          }`}
        >
          {activeSection === 'design-kit' && (
            <span
              aria-hidden="true"
              className="absolute inset-y-1.5 start-0 w-[2.5px] rounded-full bg-[#8C6623] dark:bg-[#D1AA63]"
            />
          )}
          <span className="inline-flex items-center gap-2.5 truncate">
            <Palette className={`h-4 w-4 shrink-0 ${activeSection === 'design-kit' ? 'text-[#8C6623] dark:text-[#D1AA63]' : 'opacity-75'}`} />
            <span className="truncate">{t('shell.designKit')}</span>
          </span>
        </button>
      </nav>

      <div className="p-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-2">
        {user ? (
          <div className="flex items-center justify-between gap-2 px-1 pb-1">
            <span className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
              {profile?.displayName ?? user.email}
            </span>
            <button
              type="button"
              onClick={() => void signOutUser()}
              title={t('shell.signOutAria')}
              className="text-xs text-[#991B1B] dark:text-[#FCA5A5] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('shell.signOut')}</span>
              <span className="sr-only"> ({t('shell.signOutAria')})</span>
            </button>
          </div>
        ) : (
          <Button size="sm" className="w-full" onClick={() => setAuthModalOpen(true)}>
            {t('shell.signIn')}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => onNavigate('public')}
          icon={<Home className="h-4 w-4" aria-hidden="true" />}
        >
          {t('shell.home')}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F4EC] dark:bg-[#090E17]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-[5px] focus:bg-[#0F172A] focus:text-[#FDFCF9] dark:focus:bg-[#D1AA63] dark:focus:text-[#090E17] focus:text-xs focus:font-semibold focus:outline-2 focus:outline-offset-2 focus:outline-[#8C6623]"
      >
        {t('shell.skipToContent')}
      </a>

      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('shell.drawerAria')}
          className="fixed inset-0 z-50 lg:hidden flex bg-[#090E17]/60 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerOpen(false);
            }
          }}
        >
          <aside ref={drawerRef} className="w-[272px] max-w-[85vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC]/94 dark:bg-[#090E17]/94 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={drawerTriggerRef}
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t('shell.openDrawerAria')}
              aria-expanded={drawerOpen}
              className="lg:hidden min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-[5px] text-[#414E61] hover:bg-[#EFEAE0] dark:text-[#CBD5E1] dark:hover:bg-[#162032] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#526071] dark:text-[#9AA8BA] hidden sm:inline whitespace-nowrap">
                {activeFirm
                  ? activeFirm.name
                  : mode === 'workspace'
                    ? t('shell.firmWorkspace')
                    : t('shell.clientPortal')}
              </span>
              <span className="text-[#526071] dark:text-[#9AA8BA] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-[#526071] dark:text-[#9AA8BA] tabular-nums whitespace-nowrap">
              {formatDate(new Date())}
            </span>
            {user && activeFirm && activeMembership && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (mode === 'workspace') {
                    setCommTab('notifications');
                    setActiveSection('communication');
                  } else {
                    setPortalMsgTab('notifications');
                    setActiveSection('portal-messages');
                  }
                }}
                title={t('shell.notificationsAria')}
                icon={<Bell className="h-4 w-4" aria-hidden="true" />}
              >
                <span className="sr-only">{t('shell.notificationsAria')} </span>
                <span className="text-xs font-mono">
                  {unreadNotificationCount > 0
                    ? formatDigits(unreadNotificationCount)
                    : t('shell.zeroCount')}
                </span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={toggleLocale}
              title={t('shell.switchLangAria')}
            >
              <span>{t('shell.switchLangLabel')}</span>
              <span className="sr-only"> ({t('shell.switchLangAria')})</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={toggleTheme}
              title={t('shell.toggleThemeAria')}
              icon={
                theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-[#D1AA63]" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 text-[#8C6623]" aria-hidden="true" />
                )
              }
            >
              <span className="hidden sm:inline">
                {theme === 'dark' ? t('shell.themeLight') : t('shell.themeDark')}
              </span>
              <span className="sr-only"> ({t('shell.toggleThemeAria')})</span>
            </Button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto focus:outline-none">
          <Suspense fallback={<LoadingState label={t('shell.loadingSection')} />}>
            {renderMainBody()}
          </Suspense>
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        roleHint={mode === 'portal' ? 'client' : 'lawyer'}
      />

      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('designLab.dialogTitle')}
        description={t('designLab.dialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                setModalOpen(false);
                notify({
                  tone: 'success',
                  title: t('designLab.dialogConfirmedToast'),
                });
              }}
            >
              {t('designLab.dialogConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
          {t('designLab.dialogBody')}
        </p>
      </Dialog>
    </div>
  );
}
