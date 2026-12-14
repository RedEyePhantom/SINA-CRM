import React, { lazy, Suspense, useEffect, useState } from 'react';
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
  hasPermission,
  isStaffRoleList,
  ROLE_LABELS_FA,
  type PermissionCode,
} from '../../shared/auth/roles.ts';
import { formatMoney, type CurrencyUnit } from '../../shared/localization/currency.ts';
import { formatJalaliDate, toPersianDigits } from '../../shared/localization/jalali.ts';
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
import { useTheme } from '../theme/ThemeProvider.tsx';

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
  label: string;
  labelEn: string;
  icon: React.ReactNode;
  description: string;
  requiredAnyPermissions?: PermissionCode[];
}

export const WORKSPACE_NAV_CONFIG: NavSectionItem[] = [
  { id: 'overview', label: 'نمای کلی', labelEn: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, description: 'اولویت‌های روز، جلسات دادگاه و مهلت‌های فوری.' },
  { id: 'matters', label: 'پرونده‌ها', labelEn: 'Matters', icon: <Briefcase className="h-4 w-4" />, description: 'ایجاد پرونده موقت و رسمی، دادرسی‌ها، اصحاب دعوا و ماشین وضعیت حقوقی.', requiredAnyPermissions: ['matter.read'] },
  { id: 'clients', label: 'موکلین', labelEn: 'Clients', icon: <Users className="h-4 w-4" />, description: 'پرونده ارتباطی موکل، مخاطبین، سوابق و مدیریت چرخه ۱۱ مرحله‌ای حیات موکل.', requiredAnyPermissions: ['crm.clients.read'] },
  { id: 'intake', label: 'پذیرش و مشاوره‌ها', labelEn: 'Intake & Conflicts', icon: <UserPlus className="h-4 w-4" />, description: 'تقاضاهای مشاوره، پایش تعارض منافع با بررسی انسانی و تبدیل به موکل رسمی.', requiredAnyPermissions: ['crm.inquiries.read', 'crm.conflicts.run', 'crm.consultations.read'] },
  { id: 'calendar', label: 'تقویم', labelEn: 'Calendar', icon: <Calendar className="h-4 w-4" />, description: 'تقویم جلالی وکیل و موسسه، جلسات دادگاه و تشخیص تداخل زمانی.', requiredAnyPermissions: ['calendar.read'] },
  { id: 'tasks', label: 'وظایف و مهلت‌ها', labelEn: 'Tasks & Deadlines', icon: <CheckSquare className="h-4 w-4" />, description: 'وظایف ارجاعی، مهلت‌های قانونی تفکیک‌شده بر اساس منبع و تایید وکیل.', requiredAnyPermissions: ['tasks.read', 'deadlines.verify'] },
  { id: 'documents', label: 'اسناد', labelEn: 'Documents Vault', icon: <FileText className="h-4 w-4" />, description: 'نگهداری خصوصی اسناد، نسخه‌بندی، سطح دسترسی موکل و استخراج متن.', requiredAnyPermissions: ['documents.read'] },
  { id: 'communication', label: 'ارتباطات', labelEn: 'Communications', icon: <MessageSquare className="h-4 w-4" />, description: 'گفتگوهای پرونده‌محور با تفکیک کامل یادداشت‌های داخلی از پیام‌های موکل.', requiredAnyPermissions: ['messages.internal.read', 'messages.client.read', 'notifications.read'] },
  { id: 'finance', label: 'امور مالی', labelEn: 'Finance & Ledger', icon: <CreditCard className="h-4 w-4" />, description: 'صورتحساب، حق‌المشاوره، اقساط، هزینه‌ها و دفترکل ریال/تومان.', requiredAnyPermissions: ['finance.read', 'finance.manage'] },
  { id: 'ai-assistant', label: 'دستیار هوش مصنوعی', labelEn: 'AI Legal Assistant', icon: <Bot className="h-4 w-4" />, description: 'دستیار حقوقی، تحلیل عمیق اسناد، پیش‌نویس‌سازی با تاریخچه نسخه و RAG با تایید وکیل.', requiredAnyPermissions: ['ai.assistant.use', 'ai.config.manage'] },
  { id: 'reports', label: 'گزارش‌ها', labelEn: 'Reports & Audit', icon: <Activity className="h-4 w-4" />, description: 'گزارش بار کاری وکلا، وضعیت چرخه پرونده‌ها، خلاصه مالی، پایش هوش مصنوعی و ممیزی موسسه.', requiredAnyPermissions: ['reports.firm.read', 'reports.team.read', 'reports.own.read', 'reports.finance.read', 'reports.schedule.read', 'firm.audit.read'] },
  { id: 'team', label: 'تیم و مجوزها', labelEn: 'Team & RBAC', icon: <Scale className="h-4 w-4" />, description: 'مدیریت همکاران، دعوت‌نامه‌ها، نقش‌ها و ماتریس مجوزهای موسسه.', requiredAnyPermissions: ['firm.members.manage', 'firm.invitations.manage'] },
  { id: 'settings', label: 'تنظیمات موسسه', labelEn: 'Firm Settings', icon: <Settings className="h-4 w-4" />, description: 'پیکربندی موسسه، واحد پولی، پشتیبان‌گیری و مدیریت داده‌های آزمایشی.', requiredAnyPermissions: ['firm.settings.manage', 'firm.data.manage'] },
  { id: 'profile', label: 'حساب و نشست‌ها', labelEn: 'Profile & Sessions', icon: <UserCog className="h-4 w-4" />, description: 'مشخصات پروفایل، اطلاعات هویتی خصوصی و مدیریت نشست‌های فعال.' },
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
  { id: 'portal-overview', label: 'نمای کلی', labelEn: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, description: 'وضعیت کلی و اقدام بعدی مورد نیاز موکل بر اساس پرونده‌های مجاز.' },
  { id: 'portal-matters', label: 'پرونده‌های من', labelEn: 'My Matters', icon: <FolderKanban className="h-4 w-4" />, description: 'مشاهده پرونده‌ها، مراحل دادرسی و رویدادهای عمومی مجاز.' },
  { id: 'portal-documents', label: 'اسناد من', labelEn: 'My Documents', icon: <FileText className="h-4 w-4" />, description: 'دریافت اسناد تاییدشده برای موکل و بارگذاری امن مدارک درخواستی.' },
  { id: 'portal-appointments', label: 'نوبت‌ها و جلسات', labelEn: 'Hearings & Visits', icon: <Calendar className="h-4 w-4" />, description: 'مشاهده نوبت‌های مشاوره و زمان جلسات پیش‌رو.' },
  { id: 'portal-messages', label: 'پیام‌ها', labelEn: 'Messages', icon: <MessageSquare className="h-4 w-4" />, description: 'مکاتبه امن با تیم حقوقی مسئول پرونده.' },
  { id: 'portal-invoices', label: 'صورتحساب‌ها و پرداخت', labelEn: 'Invoices & Pay', icon: <CreditCard className="h-4 w-4" />, description: 'مشاهده صورتحساب‌ها، رسیدها و پرداخت در درگاه مجاز.' },
  { id: 'portal-profile', label: 'حساب کاربری', labelEn: 'Account Security', icon: <Settings className="h-4 w-4" />, description: 'اطلاعات تماس، نشست‌های فعال و تاریخچه امنیتی.' },
];

interface ModuleShowcaseRow {
  id: string;
  orderNumber: number;
  title: string;
  titleEn: string;
  status: 'active' | 'sandbox';
  statusLabel: string;
  statusLabelEn: string;
  sampleFee: number;
  currency: CurrencyUnit;
}

const ACTIVE_MODULE_ROWS: ModuleShowcaseRow[] = [
  { id: 'm1', orderNumber: 1, title: 'پرونده‌ها، دادرسی‌ها و مراجع قضایی', titleEn: 'Matters, Court Proceedings & Judicial Bodies', status: 'active', statusLabel: 'فعال و مستقر', statusLabelEn: 'Active', sampleFee: 0, currency: 'IRT' },
  { id: 'm2', orderNumber: 2, title: 'مدیریت موکلین، تعارض منافع و پذیرش', titleEn: 'Client CRM, Conflict Screening & Intake', status: 'active', statusLabel: 'فعال و مستقر', statusLabelEn: 'Active', sampleFee: 15000000, currency: 'IRT' },
  { id: 'm3', orderNumber: 3, title: 'تقویم جلالی، وظایف و تایید مهلت‌ها', titleEn: 'Jalali Calendar, Tasks & Verified Deadlines', status: 'active', statusLabel: 'فعال و مستقر', statusLabelEn: 'Active', sampleFee: 0, currency: 'IRT' },
  { id: 'm4', orderNumber: 4, title: 'مخزن خصوصی اسناد، OCR و امور مالی', titleEn: 'Private Document Vault, OCR & Ledger', status: 'sandbox', statusLabel: 'پرداخت Sandbox فعال', statusLabelEn: 'Sandbox Payment Active', sampleFee: 25000000, currency: 'IRR' },
  { id: 'm5', orderNumber: 5, title: 'دستیار هوش مصنوعی، RAG و گزارش‌های ممیزی', titleEn: 'AI Legal Assistant, RAG & Audit Reports', status: 'active', statusLabel: 'با تایید وکیل فعال', statusLabelEn: 'Lawyer-Approved Active', sampleFee: 0, currency: 'IRT' },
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
  const { theme, toggleTheme, locale, toggleLocale } = useTheme();
  const isEn = locale === 'en';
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

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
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
        throw new Error(`خطای سرور (${response.status})`);
      }
      const data = (await response.json()) as HealthApiResponse;
      setHealthInfo(data);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'خطا در برقراری ارتباط با سرور');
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
      errors.fullName = isEn
        ? 'Enter at least 3 characters for full name.'
        : (nameResult.error.issues[0]?.message ?? 'نام معتبر نیست.');
    }
    const nidResult = iranianNationalIdSchema.safeParse(nationalId);
    if (!nidResult.success) {
      errors.nationalId = isEn
        ? 'Enter a valid 10-digit Iranian National ID.'
        : (nidResult.error.issues[0]?.message ?? 'شناسه ملی معتبر نیست.');
    }
    const mobileResult = iranianMobileSchema.safeParse(mobile);
    if (!mobileResult.success) {
      errors.mobile = isEn
        ? 'Mobile number must be 11 digits starting with 09.'
        : (mobileResult.error.issues[0]?.message ?? 'شماره موبایل معتبر نیست.');
    }
    const emailResult = safeEmailSchema.safeParse(email);
    if (!emailResult.success) {
      errors.email = isEn
        ? 'Enter a valid email address.'
        : (emailResult.error.issues[0]?.message ?? 'ایمیل معتبر نیست.');
    }

    setFormErrors(errors);
    if (Object.keys(errors).length === 0) {
      notify({
        tone: 'success',
        title: isEn ? 'Form validation succeeded' : 'اعتبارسنجی فرم با موفقیت انجام شد',
      });
    } else {
      notify({
        tone: 'error',
        title: isEn ? 'Form validation failed' : 'خطای اعتبارسنجی فرم',
        description: isEn
          ? 'Please correct the highlighted fields.'
          : 'لطفاً فیلدهای مشخص‌شده را اصلاح کنید.',
      });
    }
  };

  const columns: ColumnDef<ModuleShowcaseRow>[] = [
    {
      key: 'order',
      header: isEn ? '#' : 'ردیف',
      numeric: true,
      sortValue: (row) => row.orderNumber,
      render: (row) => (isEn ? row.orderNumber : toPersianDigits(row.orderNumber)),
    },
    {
      key: 'title',
      header: isEn ? 'Module & Scope' : 'عنوان ماژول و محدوده',
      sortValue: (row) => (isEn ? row.titleEn : row.title),
      render: (row) => <span className="font-medium">{isEn ? row.titleEn : row.title}</span>,
    },
    {
      key: 'status',
      header: isEn ? 'Status' : 'وضعیت',
      render: (row) => {
        const toneMap: Record<ModuleShowcaseRow['status'], StatusTone> = {
          active: 'success',
          sandbox: 'info',
        };
        return (
          <StatusBadge
            tone={toneMap[row.status]}
            label={isEn ? row.statusLabelEn : row.statusLabel}
          />
        );
      },
    },
    {
      key: 'money',
      header: isEn ? 'Sample Currency Format' : 'نمونه قالب واحد پولی',
      align: 'end',
      numeric: true,
      sortValue: (row) => row.sampleFee,
      render: (row) => (row.sampleFee > 0 ? formatMoney(row.sampleFee, row.currency) : '—'),
    },
  ];

  const currentItem =
    activeSection === 'design-kit'
      ? {
          id: 'design-kit',
          label: 'آزمایشگاه نظام طراحی و اجزای پایه',
          labelEn: 'Design System Lab',
          phase: 'زیرساخت فعال',
          description: 'بررسی تعاملی تمام اجزای پایه، تقویم جلالی و سلامت سرویس.',
        }
      : navItems.find((item) => item.id === activeSection) ?? navItems[0];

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
                  <span>{isEn ? 'Live Service Health Probe' : 'اتصال زنده سرویس پایه'}</span>
                  <code
                    dir="ltr"
                    className="font-mono text-xs px-1.5 py-0.5 rounded-sm bg-[#EFEAE0] dark:bg-[#162032] text-[#735118] dark:text-[#D1AA63]"
                  >
                    /api/v1/health
                  </code>
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {isEn
                    ? 'Inspect live Express server readiness and request trace identifier'
                    : 'بررسی پاسخ سرور Express و شناسه ردیابی درخواست‌ها'}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                loading={healthLoading}
                onClick={() => void checkHealthEndpoint()}
              >
                {isEn ? 'Refresh Health Check' : 'استعلام مجدد سلامت سرور'}
              </Button>
            </div>
            {healthLoading ? (
              <LoadingState label={isEn ? 'Checking server health...' : 'در حال استعلام سلامت سرور...'} />
            ) : healthError ? (
              <ErrorState description={healthError} onRetry={() => void checkHealthEndpoint()} />
            ) : healthInfo ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] text-sm">
                <div className="py-1">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isEn ? 'Service Status' : 'وضعیت سرویس'}
                  </p>
                  <div className="mt-1.5">
                    {healthInfo.checks?.ready === false || healthInfo.status === 'degraded' ? (
                      <StatusBadge
                        tone="warning"
                        label={isEn ? 'Degraded Infrastructure' : 'در دسترس با محدودیت زیرساخت'}
                      />
                    ) : (
                      <StatusBadge tone="success" label={isEn ? 'Active & Ready' : 'فعال و آماده'} />
                    )}
                  </div>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isEn ? 'Server Timezone' : 'منطقه زمانی سرور'}
                  </p>
                  <p className="mt-1.5 font-mono text-xs tabular-nums">{healthInfo.timezone}</p>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isEn ? 'Payment Gateway & AI' : 'وضعیت درگاه و هوش مصنوعی'}
                  </p>
                  <p className="mt-1.5 text-xs text-[#0F172A] dark:text-[#F4EFE6]">
                    {healthInfo.capabilities?.aiConfigured
                      ? isEn
                        ? 'AI Connected'
                        : 'هوش مصنوعی متصل'
                      : isEn
                        ? 'AI Service Disabled'
                        : 'سرویس هوش مصنوعی غیرفعال'}{' '}
                    ·{' '}
                    {healthInfo.capabilities?.payment?.livePspAvailable
                      ? isEn
                        ? 'Live PSP Active'
                        : 'درگاه واقعی فعال'
                      : healthInfo.capabilities?.payment?.sandboxAvailable ||
                          (healthInfo.capabilities?.paymentGatewayMode === 'SANDBOX' &&
                            healthInfo.checks?.paymentSandboxReady !== false)
                        ? isEn
                          ? 'Sandbox Gateway Active (Live PSP Not Implemented)'
                          : 'درگاه آزمایشی Sandbox فعال (درگاه واقعی پیاده‌سازی نشده)'
                        : isEn
                          ? 'Payment Gateway Unavailable / Misconfigured'
                          : 'درگاه پرداخت غیرفعال / نیازمند پیکربندی'}
                  </p>
                </div>
                <div className="py-1">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isEn ? 'Trace ID' : 'شناسه پیگیری'}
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
              {isEn
                ? 'Buttons, Status Badges, Dialog & Notifications'
                : 'دکمه‌ها، نشانگرهای وضعیت، پنجره گفتگو و اعلان‌ها'}
            </h2>
            <div className="flex flex-wrap items-center gap-3 pb-6 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <Button
                onClick={() => {
                  setButtonLoading(true);
                  window.setTimeout(() => setButtonLoading(false), 1000);
                }}
                loading={buttonLoading}
              >
                {isEn ? 'Primary Action' : 'اقدام اصلی'}
              </Button>
              <Button variant="secondary" onClick={() => setModalOpen(true)}>
                {isEn ? 'Open Dialog' : 'باز کردن پنجره گفتگو'}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  notify({
                    tone: 'info',
                    title: isEn ? 'Sample System Notification' : 'اعلان نمونه سامانه',
                    description: isEn
                      ? 'Accessible toast notification displayed cleanly.'
                      : 'اعلان راست‌به‌چپ با موفقیت نمایش داده شد.',
                  })
                }
              >
                {isEn ? 'Show Toast' : 'نمایش اعلان'}
              </Button>
              <Button variant="ghost">{isEn ? 'Ghost Action' : 'دکمه ساده'}</Button>
              <Button variant="danger">{isEn ? 'Sensitive Action' : 'اقدام حساس'}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-5">
              <StatusBadge tone="neutral" label={isEn ? 'Draft' : 'پیش‌نویس'} />
              <StatusBadge tone="info" label={isEn ? 'In Review' : 'در حال بررسی'} />
              <StatusBadge tone="success" label={isEn ? 'Approved' : 'تاییدشده'} />
              <StatusBadge tone="warning" label={isEn ? 'Awaiting Client' : 'در انتظار موکل'} />
              <StatusBadge tone="danger" label={isEn ? 'Urgent Deadline' : 'مهلت فوری'} />
            </div>
          </section>

          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-4">
              {isEn
                ? 'Zod Validation & Iranian National ID Verification Form'
                : 'فرم نمونه با اعتبارسنجی Zod و کنترل شناسه ملی'}
            </h2>
            <form onSubmit={handleValidateForm} noValidate className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label={isEn ? 'Full Name' : 'نام و نام خانوادگی'}
                placeholder={isEn ? 'e.g. Sara Mohammadi' : 'مثلاً: سارا محمدی'}
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                error={formErrors.fullName}
              />
              <Input
                label={isEn ? 'National ID (10 digits)' : 'شناسه ملی (۱۰ رقمی)'}
                placeholder={isEn ? 'e.g. 0079421792' : 'مثلاً: ۰۰۷۹۴۲۱۷۹۲'}
                dir="ltr"
                className={`${isEn ? 'text-start' : 'text-end'} font-mono tabular-nums`}
                required
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                error={formErrors.nationalId}
              />
              <Input
                label={isEn ? 'Mobile Number' : 'شماره موبایل'}
                placeholder="09123456789"
                dir="ltr"
                className={`${isEn ? 'text-start' : 'text-end'} font-mono tabular-nums`}
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                error={formErrors.mobile}
              />
              <Input
                label={isEn ? 'Email Address' : 'نشانی ایمیل'}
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
                  label={isEn ? 'Sample Role' : 'نقش کاربری نمونه'}
                  value={roleType}
                  onChange={(e) => setRoleType(e.target.value)}
                  options={[
                    { value: 'LAWYER', label: isEn ? 'Attorney at Law' : 'وکیل پایه یک' },
                    { value: 'LEGAL_ASSISTANT', label: isEn ? 'Legal Assistant' : 'دستیار حقوقی' },
                    { value: 'FIRM_ADMIN', label: isEn ? 'Firm Administrator' : 'مدیر موسسه' },
                    { value: 'CLIENT', label: isEn ? 'Client' : 'موکل' },
                  ]}
                />
              </div>
              <div className="md:col-span-2">
                <Textarea
                  label={isEn ? 'Additional Notes' : 'توضیحات تکمیلی'}
                  placeholder={isEn ? 'Case summary or test notes...' : 'خلاصه موضوع یا یادداشت آزمون...'}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="md:col-span-2 flex justify-end pt-2">
                <Button type="submit">
                  {isEn ? 'Validate Form' : 'آزمون اعتبارسنجی فرم'}
                </Button>
              </div>
            </form>
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {isEn ? 'Data Table & Display States' : 'جدول داده‌ها و وضعیت‌های نمایش'}
              </h2>
              <div className="flex items-center gap-1 p-1 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                {(
                  [
                    ['ready', isEn ? 'Data' : 'داده'],
                    ['loading', isEn ? 'Loading' : 'بارگذاری'],
                    ['empty', isEn ? 'Empty' : 'خالی'],
                    ['error', isEn ? 'Error' : 'خطا'],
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
                        : 'text-[#526071] dark:text-[#94A3B8]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {tableState === 'error' ? (
              <ErrorState
                title={isEn ? 'Sample Table Load Error' : 'خطای آزمایشی دریافت جدول'}
                description={isEn ? 'Standard error state with retry action.' : 'حالت خطای استاندارد با دکمه تلاش مجدد'}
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
      return <LoadingState label={isEn ? 'Checking authentication status...' : 'در حال بررسی وضعیت احراز هویت...'} />;
    }

    if (!user) {
      return (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<Lock className="h-5 w-5" aria-hidden="true" />}
            title={isEn ? 'Sign in required to access workspace' : 'برای دسترسی به فضای کاری باید وارد شوید'}
            description={
              isEn
                ? 'Workspace and Client Portal modules unlock after user authentication and firm membership verification.'
                : 'مسیرهای میز کار و پورتال موکل پس از احراز هویت و تایید عضویت در موسسه بارگذاری می‌شوند.'
            }
            action={
              <Button onClick={() => setAuthModalOpen(true)}>
                {isEn ? 'Sign In' : 'ورود به حساب کاربری'}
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
            title={isEn ? 'Email address not verified yet' : 'نشانی ایمیل شما هنوز تایید نشده است'}
            description={
              isEn
                ? 'To protect tenant security and prevent impersonation, verify your email address before creating a firm or accepting an invitation.'
                : 'برای رعایت امنیت و جلوگیری از جعل هویت، پیش از ایجاد موسسه یا پذیرش دعوت‌نامه باید ایمیل خود را تایید کنید.'
            }
            action={
              <div className="flex flex-wrap gap-3 justify-center">
                <Button
                  onClick={() => {
                    void sendEmailVerification(user).then(() => {
                      notify({
                        tone: 'success',
                        title: isEn ? 'Verification email resent' : 'ایمیل تایید مجدداً ارسال شد',
                      });
                    });
                  }}
                >
                  {isEn ? 'Resend Verification Email' : 'ارسال مجدد ایمیل تایید'}
                </Button>
                <Button variant="outline" onClick={() => void signOutUser()}>
                  {isEn ? 'Sign Out' : 'خروج از حساب'}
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
            title={isEn ? 'Access restricted to Client Portal' : 'دسترسی محدود به پورتال موکل'}
            description={
              isEn
                ? 'Your role in the selected firm is Client, so Staff Workspace and internal attorney notes are restricted.'
                : 'نقش شما در موسسه انتخابی «موکل» است و دسترسی به میز کار وکلا و یادداشت‌های داخلی مسدود شده است.'
            }
            action={
              <Button onClick={() => onNavigate('portal', 'portal-overview')}>
                {isEn ? 'Go to Client Portal' : 'انتقال به پورتال موکل'}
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
            title={isEn ? 'Section outside your role permissions' : 'دسترسی به این بخش خارج از مجوز نقش شماست'}
            description={
              isEn
                ? 'Your current firm role does not grant permission to access this module.'
                : 'نقش فعلی شما در این موسسه مجوز مشاهده یا مدیریت این بخش را ندارد.'
            }
            action={
              <Button variant="outline" onClick={() => setActiveSection('overview')}>
                {isEn ? 'Return to Overview' : 'بازگشت به نمای کلی'}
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
              {isEn ? currentItem.labelEn : currentItem.label}
            </h2>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              {isEn ? `Active firm: ${activeFirm.name}` : `موسسه فعال: ${activeFirm.name}`}
            </p>
          </div>
          <StatusBadge tone="neutral" label={isEn ? 'Unavailable' : 'مسیر نامعتبر'} />
        </div>

        <EmptyState
          title={isEn ? `${currentItem.labelEn} is unavailable` : `بخش «${currentItem.label}» در دسترس نیست`}
          description={currentItem.description}
          action={
            mode === 'workspace' ? (
              <Button variant="outline" onClick={() => setActiveSection('overview')}>
                {isEn ? 'Return to Overview' : 'بازگشت به نمای کلی میز کار'}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setActiveSection('portal-overview')}>
                {isEn ? 'Return to Client Portal' : 'بازگشت به نمای کلی پورتال موکل'}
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
          aria-label={isEn ? 'Close navigation drawer' : 'بستن نوار کناری'}
          className="lg:hidden min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-[#64748B] hover:bg-[#EFEAE0] dark:text-[#94A3B8] dark:hover:bg-[#162032] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Multi-Firm Tenant Switcher when authenticated */}
      {user && userFirmLinks.length > 0 && (
        <div className="px-4 py-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <label
            htmlFor="firm-switcher"
            className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1.5"
          >
            {isEn ? 'Active Firm' : 'موسسه فعال'}
          </label>
          <select
            id="firm-switcher"
            value={activeFirmId ?? ''}
            onChange={(e) => setActiveFirmId(e.target.value)}
            className="w-full min-h-[38px] rounded-md border border-[#DFD9CB] dark:border-[#26354C] bg-[#F7F4EC] dark:bg-[#101723] px-2.5 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] focus:outline-none focus:ring-2 focus:ring-[#8C6623]/25 dark:focus:ring-[#D1AA63]/25 focus:border-[#8C6623] dark:focus:border-[#D1AA63]"
          >
            {userFirmLinks.map((link) => (
              <option key={link.firmId} value={link.firmId}>
                {link.firmName} ({link.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، ')})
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
                  : 'text-[#526071] dark:text-[#94A3B8] border border-transparent'
              }`}
            >
              {isEn ? 'Workspace' : 'محیط وکیل'}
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
                : 'text-[#526071] dark:text-[#94A3B8] border border-transparent'
            }`}
          >
            {isEn ? 'Client Portal' : 'پورتال موکل'}
          </button>
        </div>
      </div>

      <nav aria-label={isEn ? 'Workspace navigation' : 'ناوبری فضای کار'} className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-0.5">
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
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-[13px] transition-colors cursor-pointer border ${
                active
                  ? 'bg-[#EFEAE0] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] font-semibold border-[#D4C7AE] dark:border-[#2C3A52]'
                  : 'border-transparent text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#141D2C]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 truncate">
                <span className={active ? 'text-[#8C6623] dark:text-[#D1AA63]' : 'opacity-70'}>
                  {item.icon}
                </span>
                <span className="truncate">{isEn ? item.labelEn : item.label}</span>
              </span>
              {showUnread && (
                <span
                  className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono tabular-nums shrink-0 bg-[#0F172A] text-[#FDFCF9] dark:bg-[#D1AA63] dark:text-[#090E17]"
                >
                  {isEn ? unreadNotificationCount : toPersianDigits(unreadNotificationCount)}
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
          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-[13px] transition-colors cursor-pointer border ${
            activeSection === 'design-kit'
              ? 'bg-[#EFEAE0] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] font-semibold border-[#D4C7AE] dark:border-[#2C3A52]'
              : 'border-transparent text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#141D2C]'
          }`}
        >
          <span className="inline-flex items-center gap-2.5 truncate">
            <Palette className={`h-4 w-4 shrink-0 ${activeSection === 'design-kit' ? 'text-[#8C6623] dark:text-[#D1AA63]' : 'opacity-75'}`} />
            <span className="truncate">{isEn ? 'Design System Kit' : 'کیت نظام طراحی'}</span>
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
              aria-label={isEn ? 'Sign out' : 'خروج از حساب کاربری'}
              className="text-xs text-[#991B1B] dark:text-[#FCA5A5] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEn ? 'Sign out' : 'خروج'}</span>
            </button>
          </div>
        ) : (
          <Button size="sm" className="w-full" onClick={() => setAuthModalOpen(true)}>
            {isEn ? 'Sign In' : 'ورود به حساب'}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => onNavigate('public')}
          icon={<Home className="h-4 w-4" aria-hidden="true" />}
        >
          {isEn ? 'Home' : 'صفحه اصلی'}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F4EC] dark:bg-[#090E17]">
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? 'Navigation drawer' : 'منوی ناوبری'}
          className="fixed inset-0 z-50 lg:hidden flex bg-[#090E17]/60 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerOpen(false);
            }
          }}
        >
          <aside className="w-[272px] max-w-[85vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC]/94 dark:bg-[#090E17]/94 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={isEn ? 'Open navigation menu' : 'باز کردن منوی ناوبری'}
              aria-expanded={drawerOpen}
              className="lg:hidden min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-md text-[#475569] hover:bg-[#EFEAE0] dark:text-[#CBD5E1] dark:hover:bg-[#162032] cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#526071] dark:text-[#94A3B8] hidden sm:inline whitespace-nowrap">
                {activeFirm
                  ? activeFirm.name
                  : mode === 'workspace'
                    ? isEn
                      ? 'Firm Workspace'
                      : 'میز کار وکیل'
                    : isEn
                      ? 'Client Portal'
                      : 'پورتال موکل'}
              </span>
              <span className="text-[#526071] dark:text-[#94A3B8] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] truncate">
                {isEn ? currentItem.labelEn : currentItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-[#526071] dark:text-[#94A3B8] whitespace-nowrap">
              {isEn
                ? new Intl.DateTimeFormat('en-US', {
                    timeZone: 'Asia/Tehran',
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  }).format(new Date())
                : formatJalaliDate(new Date())}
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
                aria-label={isEn ? 'Notification center' : 'مرکز اعلان‌ها'}
                icon={<Bell className="h-4 w-4" aria-hidden="true" />}
              >
                <span className="text-xs font-mono">
                  {unreadNotificationCount > 0
                    ? isEn
                      ? unreadNotificationCount
                      : toPersianDigits(unreadNotificationCount)
                    : isEn
                      ? '0'
                      : '۰'}
                </span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={toggleLocale}
              aria-label={isEn ? 'Switch language to Persian' : 'تغییر زبان به انگلیسی'}
            >
              <span>{isEn ? 'فارسی' : 'EN'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={toggleTheme}
              aria-label={isEn ? 'Toggle light or dark theme' : 'تغییر پوسته روشن یا تیره'}
              icon={
                theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-[#D1AA63]" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 text-[#8C6623]" aria-hidden="true" />
                )
              }
            >
              <span className="hidden sm:inline">
                {theme === 'dark' ? (isEn ? 'Light' : 'روشن') : isEn ? 'Dark' : 'تیره'}
              </span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Suspense fallback={<LoadingState label={isEn ? 'Loading section...' : 'در حال بارگذاری بخش...'} />}>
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
        title={isEn ? 'Standard Confirmation Dialog' : 'پنجره گفتگوی استاندارد'}
        description={
          isEn
            ? 'Supports Escape key, backdrop click-outside, and accessible focus restoration'
            : 'پشتیبانی از کلید Escape، کلیک بیرون از کادر و تمرکز دسترس‌پذیر'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {isEn ? 'Cancel' : 'انصراف'}
            </Button>
            <Button
              onClick={() => {
                setModalOpen(false);
                notify({
                  tone: 'success',
                  title: isEn ? 'Dialog confirmation recorded' : 'تاییدیه پنجره گفتگو ثبت شد',
                });
              }}
            >
              {isEn ? 'Confirm Sample' : 'تایید نمونه'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
          {isEn
            ? 'This dialog serves as the standard accessible confirmation pattern for sensitive actions and concise forms.'
            : 'این پنجره گفتگو به‌عنوان الگوی استاندارد تایید اقدامات حساس و فرم‌های کوتاه استفاده می‌شود.'}
        </p>
      </Dialog>
    </div>
  );
}
