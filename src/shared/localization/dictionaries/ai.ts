export const AI_FA = {
  // Header & Access
  'ai.restrictedTitle': 'دسترسی محدود به اعضای حقوقی مجاز',
  'ai.restrictedDesc':
    'استفاده از دستیار هوشمند حقوقی و مشاهده نشست‌های تحلیلی تنها برای مالک، مدیر موسسه، وکلا و دستیاران حقوقی مجاز فعال است.',
  'ai.loadingWorkspace': 'در حال بارگذاری دستیار هوشمند و سیاست‌های حاکمیتی...',
  'ai.headerTitle': 'دستیار هوشمند حقوقی موسسه',
  'ai.headerDesc':
    'پاسخ‌گویی مستند بر بستر سرور موسسه، جداسازی منابع مجاز، استناد تفکیک‌شده و الزام تایید انسانی وکیل',
  'ai.statusEnabled': 'هوش مصنوعی فعال',
  'ai.statusDisabledByAdmin': 'غیرفعال توسط مدیر',
  'ai.statusMandatoryReview': 'تایید اجباری وکیل فعال',
  'ai.tabsAria': 'بخش‌های دستیار هوشمند',
  'ai.tabAssistant': 'دستیار و پرسش حقوقی',
  'ai.tabAnalysis': 'تحلیل عمیق سند',
  'ai.tabDrafting': 'پیش‌نویس‌سازی و نسخه',
  'ai.tabKnowledge': 'پایگاه دانش و RAG ({count})',
  'ai.tabGovernance': 'حاکمیت، منابع و رضایت',
  'ai.tabAudit': 'تاریخچه مصرف ({count})',

  // Sessions & Assistant
  'ai.sessionsTitle': 'نشست‌های تحلیلی ({count})',
  'ai.newSessionBtn': 'نشست جدید',
  'ai.sessionsEmpty':
    'هنوز نشستی ثبت نشده است. نخستین پرسش یا درخواست تحلیل خود را در پنل مقابل ثبت کنید.',
  'ai.turnsCount': '{count} نوبت',
  'ai.sessionCreatorMeta': 'ایجادکننده: {name}',
  'ai.sessionModelMeta': 'مدل: {model}',
  'ai.deleteSessionBtn': 'حذف نشست',
  'ai.loadingMessages': 'در حال بارگذاری پیام‌ها و استنادات نشست...',
  'ai.messagesEmpty': 'هنوز پاسخی در این نشست ثبت نشده است.',
  'ai.promptByAuthor': 'درخواست ({name})',
  'ai.assistantAnswerTitle': 'پاسخ تحلیلی دستیار هوشمند',
  'ai.citationsTitle': 'استنادات و مراجع تفکیک‌شده',
  'ai.riskCaveatsTitle': 'هشدارهای حقوقی و محدودیت‌های اتکا',
  'ai.nextStepsTitle': 'گام‌های پیشنهادی برای بررسی وکیل',
  'ai.reviewedByMeta': 'نتیجه بازبینی وکیل ({name}): {status}',
  'ai.btnApprove': 'تایید وکیل',
  'ai.btnNeedsRevision': 'نیازمند اصلاح',
  'ai.btnRejectOutput': 'رد خروجی',
  'ai.approvalLockNotice':
    'تایید نهایی یا رد خروجی تنها در صلاحیت مالک موسسه، وکیل ارشد یا وکیل پایه یک است.',
  'ai.composeNewTitle': 'شروع پرسش یا تحلیل جدید',
  'ai.composeContinueTitle': 'ادامه گفتگو در همین نشست',
  'ai.disabledByManagerBadge': 'هوش مصنوعی توسط مدیر غیرفعال شده است',
  'ai.taskModeLabel': 'حالت دستیار حقوقی',
  'ai.attachMatterLabel': 'اتصال به پرونده (اختیاری)',
  'ai.noMatterOption': 'بدون اتصال به پرونده مشخص',
  'ai.sourcesLegend': 'دسته‌بندی منابع مجاز برای این درخواست',
  'ai.disabledInPolicy': 'غیرفعال در سیاست موسسه',
  'ai.attachDocsLabel':
    'پیوست خلاصه یا متن استخراج‌شده اسناد (حداکثر ۴ سند — ایزوله‌شده برابر نفوذ دستور)',
  'ai.ragToggleTitle': 'بازیابی معنایی مستند از پایگاه دانش حقوقی (RAG)',
  'ai.ragChunksReadyDesc':
    '{count} قطعه فعال متناسب با منابع مجاز انتخابی آماده جستجوی معنایی است.',
  'ai.ragChunksEmptyDesc':
    'هنوز قطعه فعالی متناسب با منابع انتخابی در پایگاه دانش ثبت نشده است؛ از تب «پایگاه دانش و RAG» منبع اضافه کنید.',
  'ai.ragBadgeReady': '{count} قطعه آماده',
  'ai.ragBadgeEmpty': 'بدون قطعه فعال',
  'ai.restrictRagLabel': 'محدودسازی بازیابی منابع داخلی موسسه صرفاً به پرونده «{ref}»',
  'ai.promptInputLabel': 'پرسش یا دستور تحلیلی برای دستیار حقوقی',
  'ai.promptInputPlaceholder':
    'مثال: نکات کلیدی، ایرادات احتمالی شکلی و مستندات مورد نیاز برای تنظیم لایحه دفاعیه این پرونده را بررسی و ساختار پیش‌نویس را پیشنهاد بده.',
  'ai.promptInputHint':
    'متن اسناد پرونده و قطعات بازیابی‌شده پایگاه دانش در بلوک جداگانه و محافظت‌شده برای مدل ارسال می‌شود تا از تزریق دستور جلوگیری گردد.',
  'ai.sendToAssistantBtn': 'ارسال به دستیار حقوقی',
  'ai.ragProvenanceTitle': 'شواهد بازیابی‌شده از پایگاه دانش در آخرین پرسش (RAG Provenance)',
  'ai.matchPercent': 'انطباق {score}٪',
  'ai.kbUnverifiedWarning': 'منبع تاییدنشده — نیازمند راستی‌آزمایی وکیل',

  // Assistant Toasts & Context Labels
  'ai.defaultMemberName': 'عضو موسسه',
  'ai.defaultCounselName': 'وکیل مسئول',
  'ai.matterSnippetLabel': 'پرونده {ref} - {title}',
  'ai.matterSnippetTitle': 'عنوان پرونده: {title}',
  'ai.matterSnippetDesc': 'موضوع و شرح: {desc}',
  'ai.matterSnippetStatus': 'وضعیت فعلی: {status}',
  'ai.matterSnippetClient': 'موکل اصلی: {client}',
  'ai.docSnippetLabel': 'سند: {title}',
  'ai.consentRequiredToast': 'پیش از ارسال درخواست، تاییدیه بازبینی وکیل را علامت بزنید.',
  'ai.turnSavedRagToast':
    'پاسخ با تکیه بر {count} قطعه پایگاه دانش ثبت شد و در انتظار تایید وکیل است.',
  'ai.turnSavedToast': 'پاسخ دستیار هوشمند ثبت شد و در انتظار تایید وکیل است.',
  'ai.turnRunFailed': 'خطا در اجرای دستیار هوشمند.',

  // Knowledge Base
  'ai.kbIngestTitle': 'افزودن و نمایه‌سازی منبع حقوقی',
  'ai.kbIngestDesc':
    'متون قانونی، آرای وحدت رویه یا رویه‌های موسسه قطعه‌بندی شده و با بردارهای معنایی نمایه‌سازی می‌شوند.',
  'ai.kbWriteRestrictedTitle': 'دسترسی افزودن منبع محدود است',
  'ai.kbWriteRestrictedDesc': 'نقش فعلی شما امکان ثبت منبع جدید در پایگاه دانش حقوقی را ندارد.',
  'ai.kbTitleLabel': 'عنوان منبع یا ماده حقوقی',
  'ai.kbTitlePlaceholder': 'مثال: مواد مرتبط با خسارت تاخیر تادیه در قانون آیین دادرسی مدنی',
  'ai.kbSourceTypeLabel': 'نوع منبع حقوقی',
  'ai.kbSourceCategoryLabel': 'دسته‌بندی امنیتی منبع',
  'ai.kbVerificationLabel': 'وضعیت اولیه راستی‌آزمایی',
  'ai.kbVerificationHint': 'ثبت وضعیت تاییدشده صرفاً برای وکیل مسئول یا مدیر موسسه مجاز است.',
  'ai.kbCitationRefLabel': 'شماره ماده / رای / شناسه ارجاع (اختیاری)',
  'ai.kbCitationRefPlaceholder': 'مثال: ماده ۵۲۲ ق.آ.د.م',
  'ai.kbMatterLabel': 'اتصال به پرونده مشخص (برای ایزوله‌سازی پرونده‌محور — اختیاری)',
  'ai.kbMatterGlobalOption': 'منبع عمومی در سطح کل موسسه',
  'ai.kbOcrDocLabel': 'بارگذاری خودکار متن از اسناد OCR‌شده موسسه (اختیاری)',
  'ai.kbOcrDocPlaceholder': 'انتخاب سند برای درج متن استخراج‌شده...',
  'ai.kbRawTextLabel': 'متن کامل حقوقی برای قطعه‌بندی و Embedding',
  'ai.kbRawTextPlaceholder':
    'متن کامل قانون، رای، بخشنامه یا یادداشت حقوقی را اینجا وارد کنید (حداقل ۲۰ کاراکتر)...',
  'ai.kbChunkEstimateHint': 'برآورد قطعه‌بندی هم‌پوشان: {count} قطعه (حداکثر ۲۵ قطعه)',
  'ai.kbChunkDefaultHint': 'متن به قطعات هم‌پوشان فارسی تقسیم و با بردارهای معنایی ذخیره می‌شود.',
  'ai.kbSubmitBtn': 'تولید بردار معنایی و ثبت در پایگاه دانش',
  'ai.kbIngestSuccessToast':
    'منبع حقوقی با {count} قطعه و مدل {model} در پایگاه دانش ثبت شد.',
  'ai.kbIngestFailed': 'ثبت منبع در پایگاه دانش ناموفق بود.',
  'ai.kbListTitle': 'فهرست منابع پایگاه دانش و راستی‌آزمایی وکیل ({count})',
  'ai.kbListDesc':
    'منابع تاییدنشده در نتایج RAG با برچسب هشدار نمایش داده می‌شوند تا وکیل آن‌ها را تطبیق دهد.',
  'ai.kbFilterCategoryLabel': 'فیلتر دسته‌بندی منبع',
  'ai.kbFilterCategoryAll': 'همه دسته‌ها',
  'ai.kbFilterVerificationLabel': 'فیلتر وضعیت اعتبار',
  'ai.kbFilterVerificationAll': 'همه وضعیت‌ها',
  'ai.kbLoading': 'در حال بارگذاری منابع پایگاه دانش...',
  'ai.kbEmptyTitle': 'منبع حقوقی ثبت‌نشده است',
  'ai.kbEmptyDesc':
    'برای فعال‌سازی بازیابی مستند (RAG)، قوانین، آرا یا رویه‌های موسسه را از فرم مقابل نمایه‌سازی کنید.',
  'ai.kbMatterPrefix': 'پرونده {ref}',
  'ai.kbActiveBadge': 'فعال در RAG',
  'ai.kbInactiveBadge': 'بایگانی / غیرفعال',
  'ai.kbChunksMeta': '{chunks} قطعه',
  'ai.kbModelMeta': 'مدل',
  'ai.kbDimensionsMeta': '{dims} بُعد',
  'ai.kbCreatedByMeta': 'ثبت توسط {name}',
  'ai.kbVerifiedByMeta': 'راستی‌آزمایی: {name}',
  'ai.kbVerifyBtn': 'تایید اعتبار توسط وکیل',
  'ai.kbResetVerifyBtn': 'بازگرداندن به انتظار بررسی',
  'ai.kbDeactivateBtn': 'غیرفعال‌سازی در جستجو',
  'ai.kbReactivateBtn': 'فعال‌سازی مجدد',
  'ai.kbDeleteBtn': 'حذف منبع',
  'ai.kbVerifyLockNotice':
    'تغییر وضعیت راستی‌آزمایی و فعال‌سازی منابع صرفاً بر عهده وکیل مسئول یا مدیر موسسه است.',
  'ai.kbUpdatedToast': 'وضعیت منبع «{title}» به‌روزرسانی شد.',
  'ai.kbUpdateFailed': 'به‌روزرسانی وضعیت منبع ناموفق بود.',

  // Governance
  'ai.govTitle': 'سیاست حاکمیت، دسترسی منابع و رضایت هوش مصنوعی',
  'ai.govDesc': 'تنظیمات کلان امنیتی و انطباقی دستیار هوشمند در سطح موسسه «{firm}»',
  'ai.govReadOnlyBadge': 'مشاهده فقط-خواندنی (ویژه مالک/مدیر موسسه)',
  'ai.govEnableTitle': 'فعال‌سازی دستیار هوشمند برای موسسه',
  'ai.govEnableDesc':
    'در صورت غیرفعال‌سازی، ایجاد نشست یا ارسال پرسش جدید در سطح پایگاه‌داده مسدود می‌شود.',
  'ai.govConsentTitle': 'الزام تایید آگاهانه پیش از هر تحلیل پرونده',
  'ai.govConsentDesc':
    'کاربر پیش از ارسال پرسش حقوقی باید تیک تعهد بازبینی انسانی را ثبت کند.',
  'ai.govMandatoryLockTitle': 'الزام بازبینی و تایید وکیل (قفل امنیتی غیرقابل تغییر)',
  'ai.govMandatoryLockDesc':
    'تمامی پاسخ‌های دستیار هوشمند با وضعیت «در انتظار تایید وکیل» ثبت می‌شوند و قابل دور زدن نیستند.',
  'ai.govRetentionLabel': 'سیاست نگهداری و حریم خصوصی داده',
  'ai.govAllowedSourcesLabel': 'دسته‌های مجاز منابع در سطح موسسه',
  'ai.govNoticeInputLabel': 'متن اخطار و رضایت‌نامه حقوقی موسسه',
  'ai.govSaveBtn': 'ذخیره سیاست حاکمیت هوش مصنوعی',
  'ai.govSavedToast': 'تنظیمات حاکمیت و رضایت هوش مصنوعی ذخیره شد.',
  'ai.govSaveFailed': 'ذخیره سیاست حاکمیتی ناموفق بود.',

  // Audit Usage Log Tab & Review Dialog
  'ai.auditTitle': 'گزارش تغییرناپذیر مصرف هوش مصنوعی',
  'ai.auditDesc':
    'ثبت تمامی درخواست‌های ارسالی به مدل، منابع انتخاب‌شده و تاییدیه آگاهانه کاربران برای ممیزی موسسه',
  'ai.auditColActor': 'کاربر درخواست‌کننده',
  'ai.auditColMode': 'حالت دستیار',
  'ai.auditColSources': 'منابع مجاز',
  'ai.auditColModelMatter': 'مدل و پرونده',
  'ai.auditColCreatedAt': 'زمان اجرا',
  'ai.auditRecording': 'در حال ثبت...',
  'ai.auditEmptyTitle': 'هنوز گزارشی ثبت نشده است',
  'ai.auditEmptyDesc':
    'پس از نخستین پرسش در دستیار هوشمند، گزارش مصرف به صورت خودکار در این بخش ثبت می‌شود.',
  'ai.reviewDialogTitle': 'ثبت تایید یا نظر بازبینی وکیل',
  'ai.reviewDialogDesc': 'تصمیم انتخابی: {decision}',
  'ai.reviewConfirmBtn': 'ثبت نهایی تصمیم وکیل',
  'ai.reviewNoteOptionalLabel': 'یادداشت وکیل (اختیاری)',
  'ai.reviewNoteRequiredLabel': 'توضیح دلیل اصلاح یا رد (الزامی، حداقل ۵ کاراکتر)',
  'ai.reviewNotePlaceholder':
    'مثال: استناد به ماده قانونی با متن مصوب تطبیق داده شد و ساختار لایحه قابل استفاده است.',
  'ai.reviewSavedToast': 'وضعیت بازبینی و تایید وکیل ثبت شد.',
  'ai.reviewSaveFailed': 'ثبت بررسی وکیل ناموفق بود.',

  // Document Deep Analysis & Drafting Panel
  'ai.draftsLoadFailed': 'خطا در دریافت فهرست پیش‌نویس‌ها',
  'ai.draftVersionsLoadFailed': 'خطا در دریافت تاریخچه نسخه‌های پیش‌نویس',
  'ai.analysisTitle': 'تحلیل عمیق سند، استخراج وقایع و ریسک بندها',
  'ai.analysisDesc':
    'تحلیل ساختاریافته بر بستر سرور موسسه بدون دسترسی مستقیم کلاینت به کلید API',
  'ai.analysisMatterLabel': 'پرونده مرتبط (اختیاری)',
  'ai.analysisIndependentOption': 'تحلیل مستقل سند بدون اتصال پرونده',
  'ai.analysisLoadDocLabel': 'بارگذاری خودکار از اسناد OCRشده موسسه (اختیاری)',
  'ai.analysisLoadDocPlaceholder': 'انتخاب از خزانه اسناد...',
  'ai.hasOcrTag': ' (دارای متن OCR)',
  'ai.analysisDocTitleLabel': 'عنوان سند برای تحلیل',
  'ai.analysisDocTitlePlaceholder': 'مثال: قرارداد مشارکت مدنی پروژه ونک - نسخه پیوست ۱',
  'ai.analysisFocusLabel': 'حالت تمرکز تحلیل',
  'ai.analysisDocTextLabel': 'متن کامل یا بندهای کلیدی سند (حداقل ۳۰ کاراکتر)',
  'ai.analysisDocTextPlaceholder':
    'متن قرارداد، رای دادگاه، اظهارنامه یا متن استخراج‌شده OCR را اینجا وارد کنید...',
  'ai.analysisUseRagLabel':
    'تطبیق همزمان با پایگاه دانش حقوقی موسسه (RAG) برای کشف تعارض و رویه',
  'ai.analysisConsentLabel':
    'تایید می‌کنم تحلیل هوشمند صرفاً کمکی است و تمامی ریسک‌ها و تعارضات استخراج‌شده باید توسط وکیل مسئول راستی‌آزمایی شود.',
  'ai.analysisSubmitBtn': 'اجرای تحلیل عمیق سند',
  'ai.analysisConsentToast':
    'پیش از ارسال متن سند برای تحلیل، تاییدیه آگاهانه و بازبینی وکیل را علامت بزنید.',
  'ai.analysisSuccessToast': 'تحلیل عمیق سند با موفقیت انجام شد. نتایج نیازمند بازبینی وکیل است.',
  'ai.analysisFailed': 'تحلیل هوشمند سند با خطا مواجه شد.',
  'ai.analysisEmptyTitle': 'آماده تحلیل تخصصی اسناد حقوقی',
  'ai.analysisEmptyDesc':
    'یک سند دارای متن استخراج‌شده انتخاب کنید یا متن قرارداد/رای را در فرم مقابل وارد نمایید تا خلاصه اجرایی، خط زمانی وقایع، ریسک بندها و تعارضات استخراج شود.',
  'ai.analysisReportTitle': 'گزارش تحلیل: {title}',
  'ai.analysisNeedsReviewBadge': 'نیازمند بازبینی وکیل',
  'ai.sendToDraftingBtn': 'ارسال به پیش‌نویس‌سازی',
  'ai.executiveSummaryTitle': 'خلاصه اجرایی و جمع‌بندی حقوقی',
  'ai.clauseRisksTitle': 'بندهای پرریسک و تعهدات حساس ({count})',
  'ai.keyFactsTitle': 'وقایع و مستندات کلیدی',
  'ai.keyFactsEmpty': 'موردی استخراج نشد.',
  'ai.timelineTitle': 'خط زمانی تاریخ‌ها و مهلت‌ها',
  'ai.timelineEmpty': 'تاریخ صریحی استخراج نشد.',
  'ai.inconsistenciesTitle': 'ابهامات، تعارضات متنی و نواقص احراز شده',
  'ai.recommendedActionsTitle': 'اقدامات پیشنهادی برای بررسی وکیل',
  'ai.draftFromAnalysisTitle': 'پیش‌نویس مرتبط با {title}',
  'ai.draftFromAnalysisIntro':
    'بر اساس تحلیل سند «{title}» پیش‌نویس حقوقی ساختاریافته تنظیم شود.',
  'ai.draftFromAnalysisSummaryPrefix': 'خلاصه تحلیل: {summary}',
  'ai.draftFromAnalysisFactsHeader': 'وقایع کلیدی:\n{facts}',
  'ai.draftFromAnalysisRisksHeader': 'بندهای دارای ریسک برای پوشش در لایحه/توافق:\n{risks}',

  // Legal Drafting Sidebar & Editor
  'ai.draftsSidebarTitle': 'پیش‌نویس‌های حقوقی ({count})',
  'ai.newDraftBtn': 'پیش‌نویس جدید',
  'ai.loadingDrafts': 'در حال بارگذاری پیش‌نویس‌ها...',
  'ai.draftsEmpty':
    'هنوز پیش‌نویسی ثبت نشده است. از فرم مقابل برای تولید نخستین پیش‌نویس ساختاریافته استفاده کنید.',
  'ai.versionShort': 'نسخه {version}',
  'ai.noAutoFilingTitle': 'منع ارسال خودکار به مراجع قضایی و الزام تایید دو مرحله‌ای وکیل',
  'ai.noAutoFilingDesc':
    'تمامی پیش‌نویس‌های تولیدی یا ویرایش‌شده در وضعیت «در انتظار بازبینی و تایید وکیل» ثبت می‌شوند، هر تغییر یک نسخه تغییرناپذیر می‌سازد و هیچ سند یا لایحه‌ای بدون تایید و بهره‌برداری مستقیم وکیل ارسال نمی‌شود.',
  'ai.draftHeaderMeta': '{docType} · نسخه فعلی: {version}',
  'ai.deleteDraftBtn': 'حذف پیش‌نویس',
  'ai.lastReviewMeta': 'آخرین بازبینی وکیل ({name}): {note}',
  'ai.reviewNoteRecordedFallback': 'ثبت‌شده',
  'ai.finalizedByMeta': 'نهایی‌سازی توسط {name}',
  'ai.draftTitleLabel': 'عنوان پیش‌نویس',
  'ai.draftBodyLabel': 'متن پیش‌نویس حقوقی (قابل ویرایش دستی و ذخیره به عنوان نسخه جدید)',
  'ai.manualChangeSummaryLabel': 'شرح تغییر این ویرایش دستی (برای ثبت در تاریخچه نسخه)',
  'ai.manualChangeSummaryPlaceholder':
    'مثال: اصلاح خواسته بند سوم و افزودن شماره ماده قانونی استنادی',
  'ai.manualChangeHint':
    'ذخیره ویرایش دستی، نسخه بعدی را ایجاد کرده و وضعیت را به «در انتظار تایید وکیل» بازمی‌گرداند.',
  'ai.saveNewVersionBtn': 'ذخیره به عنوان نسخه جدید',
  'ai.finalizedLockNotice':
    'این پیش‌نویس نهایی و قفل شده است. برای اعمال تغییرات جدید یک پیش‌نویس مستقل ایجاد کنید.',
  'ai.btnRejectDraft': 'رد پیش‌نویس',
  'ai.btnFinalizeDraft': 'نهایی‌سازی و قفل پیش‌نویس',
  'ai.draftApprovalLockNotice':
    'تایید نهایی و قفل پیش‌نویس تنها در صلاحیت مالک موسسه، وکیل ارشد یا وکیل پایه یک است.',
  'ai.versionHistoryTitle': 'تاریخچه نسخ تغییرناپذیر ({count})',
  'ai.loadingVersions': 'در حال بارگذاری تاریخچه نسخ...',
  'ai.versionsEmpty': 'نسخه‌ای ثبت نشده است.',
  'ai.versionRowTitle': 'نسخه {version} — {origin}',
  'ai.activeVersionBadge': 'نسخه فعال',
  'ai.nowTime': 'اکنون',
  'ai.loadVersionBtn': 'بارگذاری این نسخه در ویرایشگر',
  'ai.restoredFromVersionSummary': 'بازگردانی متن از نسخه {version}',
  'ai.regenerateFormTitle': 'بازنویسی یا اصلاح پیش‌نویس فعلی با هوش مصنوعی (ایجاد نسخه جدید)',
  'ai.generateFormTitle': 'تولید پیش‌نویس حقوقی ساختاریافته جدید',
  'ai.draftTypeLabel': 'نوع سند حقوقی',
  'ai.draftNoMatterOption': 'بدون اتصال پرونده',
  'ai.draftTitlePlaceholder': 'مثال: لایحه دفاعیه دعوای مطالبه وجه چک',
  'ai.draftRegenerateInstructionsLabel':
    'دستور اصلاح یا تکمیل برای نسخه بعدی (حداقل ۱۰ کاراکتر)',
  'ai.draftGenerateInstructionsLabel':
    'شرح موضوع، مستندات و خواسته‌های پیش‌نویس (حداقل ۱۰ کاراکتر)',
  'ai.draftInstructionsPlaceholder':
    'مثال: دفاع شکلی به استناد ماده ۸۴ قانون آیین دادرسی مدنی همراه با تشریح ایراد عدم توجه دعوا به خوانده ردیف دوم...',
  'ai.draftUseRagLabel': 'بهره‌گیری مستند از پایگاه دانش و رویه‌های تاییدشده موسسه (RAG)',
  'ai.regenerateDraftBtn': 'تولید نسخه جدید پیش‌نویس',
  'ai.generateDraftBtn': 'تولید پیش‌نویس ساختاریافته',
  'ai.draftConsentToast':
    'پیش از تولید پیش‌نویس، تاییدیه آگاهانه و الزام بازبینی وکیل را علامت بزنید.',
  'ai.draftRegeneratedToast': 'نسخه جدید پیش‌نویس تولید و برای تایید وکیل ثبت شد.',
  'ai.draftGeneratedToast': 'پیش‌نویس اولیه ساختاریافته ایجاد و با نسخه ۱ ذخیره شد.',
  'ai.draftGenerateFailed': 'تولید پیش‌نویس حقوقی ناموفق بود.',
  'ai.manualRevisionSavedToast':
    'ویرایش دستی شما به عنوان نسخه {version} ثبت شد (نیازمند تایید وکیل).',
  'ai.manualRevisionFailed': 'ذخیره نسخه جدید ناموفق بود.',
  'ai.draftFinalizeDialogTitle': 'نهایی‌سازی و قفل نهایی پیش‌نویس حقوقی',
  'ai.draftReviewDialogTitle': 'ثبت نظر و تایید وکیل روی پیش‌نویس',
  'ai.draftConfirmDecisionBtn': 'تایید و ثبت تصمیم',
  'ai.draftFinalizeConfirmBody':
    'پس از نهایی‌سازی، پیش‌نویس «{title}» (نسخه {version}) قفل می‌شود و دیگر امکان ویرایش روی آن وجود ندارد. مسئولیت بهره‌برداری و ثبت رسمی در مراجع قضایی منحصراً بر عهده وکیل است.',
  'ai.draftFinalizedToast':
    'پیش‌نویس نهایی و قفل شد (آماده بهره‌برداری دستی توسط وکیل).',
  'ai.draftReviewedToast': 'تصمیم بازبینی وکیل روی پیش‌نویس ثبت شد.',
  'ai.draftReviewFailed': 'ثبت تصمیم وکیل ناموفق بود.',
} as const;

export const AI_EN: Record<keyof typeof AI_FA, string> = {
  // Header & Access
  'ai.restrictedTitle': 'Restricted to Authorized Legal Team',
  'ai.restrictedDesc':
    'Access to the AI Legal Assistant and analytical sessions is enabled only for firm owners, managers, attorneys, and authorized legal staff.',
  'ai.loadingWorkspace': 'Loading AI Assistant and governance policies...',
  'ai.headerTitle': 'Firm AI Legal Assistant',
  'ai.headerDesc':
    'Server-grounded legal analysis with strict source isolation, verified citations, and mandatory attorney sign-off',
  'ai.statusEnabled': 'AI Enabled',
  'ai.statusDisabledByAdmin': 'Disabled by Admin',
  'ai.statusMandatoryReview': 'Attorney Review Enforced',
  'ai.tabsAria': 'AI Assistant sections',
  'ai.tabAssistant': 'Assistant & Legal Q&A',
  'ai.tabAnalysis': 'Deep Document Audit',
  'ai.tabDrafting': 'Drafting & Versions',
  'ai.tabKnowledge': 'Knowledge Base & RAG ({count})',
  'ai.tabGovernance': 'Governance & Consent',
  'ai.tabAudit': 'Usage Ledger ({count})',

  // Sessions & Assistant
  'ai.sessionsTitle': 'Analytical Sessions ({count})',
  'ai.newSessionBtn': 'New Session',
  'ai.sessionsEmpty':
    'No analytical sessions yet. Submit your first legal question or review request in the composer.',
  'ai.turnsCount': '{count} turns',
  'ai.sessionCreatorMeta': 'Created by: {name}',
  'ai.sessionModelMeta': 'Model: {model}',
  'ai.deleteSessionBtn': 'Delete Session',
  'ai.loadingMessages': 'Loading session messages and citations...',
  'ai.messagesEmpty': 'No assistant responses recorded in this session yet.',
  'ai.promptByAuthor': 'Prompt ({name})',
  'ai.assistantAnswerTitle': 'AI Assistant Analytical Response',
  'ai.citationsTitle': 'Separated Citations & Legal Authorities',
  'ai.riskCaveatsTitle': 'Legal Caveats & Reliance Warnings',
  'ai.nextStepsTitle': 'Recommended Next Steps for Counsel Review',
  'ai.reviewedByMeta': 'Attorney Review ({name}): {status}',
  'ai.btnApprove': 'Approve Output',
  'ai.btnNeedsRevision': 'Needs Revision',
  'ai.btnRejectOutput': 'Reject Output',
  'ai.approvalLockNotice':
    'Final approval or rejection is restricted to Firm Owners, Senior Counsel, or Licensed Attorneys.',
  'ai.composeNewTitle': 'Start New Question or Analysis',
  'ai.composeContinueTitle': 'Continue in Active Session',
  'ai.disabledByManagerBadge': 'AI has been disabled by firm management',
  'ai.taskModeLabel': 'Assistant Mode',
  'ai.attachMatterLabel': 'Link to Matter (Optional)',
  'ai.noMatterOption': 'Standalone request (no matter linked)',
  'ai.sourcesLegend': 'Authorized Source Categories for This Request',
  'ai.disabledInPolicy': 'Disabled by firm policy',
  'ai.attachDocsLabel':
    'Attach Extracted Document Excerpts (max 4 — prompt-injection isolated)',
  'ai.ragToggleTitle': 'Grounded Retrieval from Firm Knowledge Base (RAG)',
  'ai.ragChunksReadyDesc':
    '{count} active knowledge chunks matching selected sources are ready for semantic retrieval.',
  'ai.ragChunksEmptyDesc':
    'No active knowledge chunks match your selected sources yet. Index sources in the Knowledge Base & RAG tab.',
  'ai.ragBadgeReady': '{count} chunks ready',
  'ai.ragBadgeEmpty': 'No active chunks',
  'ai.restrictRagLabel': 'Restrict private firm retrieval strictly to matter "{ref}"',
  'ai.promptInputLabel': 'Legal Question or Analytical Instruction',
  'ai.promptInputPlaceholder':
    'Example: Identify procedural defenses, limitation issues, and supporting evidence needed to draft our defense brief for this matter.',
  'ai.promptInputHint':
    'Matter metadata and retrieved RAG chunks are wrapped in isolated data delimiters to protect against prompt injection.',
  'ai.sendToAssistantBtn': 'Send to AI Assistant',
  'ai.ragProvenanceTitle': 'Knowledge Base Provenance Retrieved for Last Query (RAG)',
  'ai.matchPercent': '{score}% match',
  'ai.kbUnverifiedWarning': 'Unverified Source — Requires Attorney Verification',

  // Assistant Toasts & Context Labels
  'ai.defaultMemberName': 'Firm Member',
  'ai.defaultCounselName': 'Responsible Counsel',
  'ai.matterSnippetLabel': 'Matter {ref} - {title}',
  'ai.matterSnippetTitle': 'Matter Title: {title}',
  'ai.matterSnippetDesc': 'Summary: {desc}',
  'ai.matterSnippetStatus': 'Current Status: {status}',
  'ai.matterSnippetClient': 'Primary Client: {client}',
  'ai.docSnippetLabel': 'Document: {title}',
  'ai.consentRequiredToast':
    'Please acknowledge the mandatory attorney review notice before submitting.',
  'ai.turnSavedRagToast':
    'Response grounded with {count} knowledge chunks and queued for attorney review.',
  'ai.turnSavedToast': 'Assistant response recorded and queued for attorney review.',
  'ai.turnRunFailed': 'Failed to run AI Assistant request.',

  // Knowledge Base
  'ai.kbIngestTitle': 'Ingest & Index Legal Knowledge Source',
  'ai.kbIngestDesc':
    'Statutes, precedents, and firm memos are chunked cleanly and indexed with semantic embeddings.',
  'ai.kbWriteRestrictedTitle': 'Knowledge Ingestion Restricted',
  'ai.kbWriteRestrictedDesc':
    'Your current role does not have permission to index new sources into the firm Knowledge Base.',
  'ai.kbTitleLabel': 'Source Title or Statutory Provision',
  'ai.kbTitlePlaceholder': 'Example: Civil Procedure Code Delay Damages Provisions (Art. 522)',
  'ai.kbSourceTypeLabel': 'Source Type',
  'ai.kbSourceCategoryLabel': 'Security Source Category',
  'ai.kbVerificationLabel': 'Initial Verification Status',
  'ai.kbVerificationHint':
    'Verified status can only be assigned by Responsible Counsel or Firm Managers.',
  'ai.kbCitationRefLabel': 'Article / Ruling / Citation Ref (Optional)',
  'ai.kbCitationRefPlaceholder': 'Example: Art. 522 CPC',
  'ai.kbMatterLabel': 'Restrict to Specific Matter (Matter-Scoped Isolation — Optional)',
  'ai.kbMatterGlobalOption': 'Firm-wide general legal source',
  'ai.kbOcrDocLabel': 'Auto-load Text from Firm OCR Documents (Optional)',
  'ai.kbOcrDocPlaceholder': 'Select a document to load extracted text...',
  'ai.kbRawTextLabel': 'Full Legal Text for Chunking & Embedding',
  'ai.kbRawTextPlaceholder':
    'Paste the full statute text, court ruling, directive, or legal memo here (minimum 20 characters)...',
  'ai.kbChunkEstimateHint': 'Estimated overlapping chunks: {count} chunks (max 25)',
  'ai.kbChunkDefaultHint':
    'Text is segmented into overlapping chunks and indexed with semantic vector embeddings.',
  'ai.kbSubmitBtn': 'Generate Embeddings & Save Source',
  'ai.kbIngestSuccessToast':
    'Legal source indexed with {count} chunks ({model}) in the Knowledge Base.',
  'ai.kbIngestFailed': 'Failed to index knowledge source.',
  'ai.kbListTitle': 'Knowledge Base Inventory & Attorney Verification ({count})',
  'ai.kbListDesc':
    'Unverified sources carry an explicit caution badge in RAG results until verified by counsel.',
  'ai.kbFilterCategoryLabel': 'Filter by Source Category',
  'ai.kbFilterCategoryAll': 'All Categories',
  'ai.kbFilterVerificationLabel': 'Filter by Verification Status',
  'ai.kbFilterVerificationAll': 'All Statuses',
  'ai.kbLoading': 'Loading Knowledge Base sources...',
  'ai.kbEmptyTitle': 'No legal sources indexed yet',
  'ai.kbEmptyDesc':
    'Index statutes, appellate rulings, or firm templates in the form to enable grounded RAG retrieval.',
  'ai.kbMatterPrefix': 'Matter {ref}',
  'ai.kbActiveBadge': 'Active in RAG',
  'ai.kbInactiveBadge': 'Archived / Inactive',
  'ai.kbChunksMeta': '{chunks} chunks',
  'ai.kbModelMeta': 'Model',
  'ai.kbDimensionsMeta': '{dims}d',
  'ai.kbCreatedByMeta': 'Indexed by {name}',
  'ai.kbVerifiedByMeta': 'Verified by: {name}',
  'ai.kbVerifyBtn': 'Verify as Counsel',
  'ai.kbResetVerifyBtn': 'Return to Pending Review',
  'ai.kbDeactivateBtn': 'Disable in Search',
  'ai.kbReactivateBtn': 'Re-enable in Search',
  'ai.kbDeleteBtn': 'Delete Source',
  'ai.kbVerifyLockNotice':
    'Verification and activation controls are restricted to Responsible Counsel and Firm Managers.',
  'ai.kbUpdatedToast': 'Updated verification status for "{title}".',
  'ai.kbUpdateFailed': 'Failed to update knowledge source status.',

  // Governance
  'ai.govTitle': 'AI Governance Policy, Source Controls & Consent',
  'ai.govDesc': 'Firm-wide compliance and source-access controls for "{firm}"',
  'ai.govReadOnlyBadge': 'Read-only View (Firm Owner / Manager Only)',
  'ai.govEnableTitle': 'Enable AI Assistant for Firm',
  'ai.govEnableDesc':
    'When disabled, new analytical sessions and AI queries are blocked at the database layer.',
  'ai.govConsentTitle': 'Require Informed Acknowledgment Per Matter Query',
  'ai.govConsentDesc':
    'Users must confirm the human-review disclaimer before sending any legal prompt.',
  'ai.govMandatoryLockTitle': 'Mandatory Attorney Review (Immutable Security Lock)',
  'ai.govMandatoryLockDesc':
    'All AI responses are created as Pending Attorney Review and this safeguard cannot be bypassed.',
  'ai.govRetentionLabel': 'Data Retention & Privacy Policy',
  'ai.govAllowedSourcesLabel': 'Permitted Source Categories Firm-Wide',
  'ai.govNoticeInputLabel': 'Firm AI Disclaimer & Informed Consent Notice',
  'ai.govSaveBtn': 'Save AI Governance Policy',
  'ai.govSavedToast': 'AI governance policy and consent settings saved.',
  'ai.govSaveFailed': 'Failed to save AI governance policy.',

  // Audit Usage Log Tab & Review Dialog
  'ai.auditTitle': 'Immutable AI Usage & Compliance Ledger',
  'ai.auditDesc':
    'Records every model invocation, authorized source scope, and user consent acknowledgment for firm audit.',
  'ai.auditColActor': 'Requesting User',
  'ai.auditColMode': 'Assistant Mode',
  'ai.auditColSources': 'Permitted Sources',
  'ai.auditColModelMatter': 'Model & Matter',
  'ai.auditColCreatedAt': 'Executed At',
  'ai.auditRecording': 'Recording...',
  'ai.auditEmptyTitle': 'No AI usage entries recorded yet',
  'ai.auditEmptyDesc':
    'After your first AI assistant query or analysis run, usage audit rows appear automatically here.',
  'ai.reviewDialogTitle': 'Record Attorney Review Decision',
  'ai.reviewDialogDesc': 'Selected decision: {decision}',
  'ai.reviewConfirmBtn': 'Submit Attorney Decision',
  'ai.reviewNoteOptionalLabel': 'Attorney Review Note (Optional)',
  'ai.reviewNoteRequiredLabel': 'Revision or Rejection Reason (Required, min 5 characters)',
  'ai.reviewNotePlaceholder':
    'Example: Verified statutory citations against official code; legal outline is ready for use.',
  'ai.reviewSavedToast': 'Attorney review decision saved.',
  'ai.reviewSaveFailed': 'Failed to save attorney review decision.',

  // Document Deep Analysis & Drafting Panel
  'ai.draftsLoadFailed': 'Failed to load AI drafts list',
  'ai.draftVersionsLoadFailed': 'Failed to load draft version history',
  'ai.analysisTitle': 'Deep Document Analysis, Fact Extraction & Risk Audit',
  'ai.analysisDesc':
    'Structured document audit executed server-side with zero client API key exposure',
  'ai.analysisMatterLabel': 'Related Matter (Optional)',
  'ai.analysisIndependentOption': 'Standalone document analysis (no matter linked)',
  'ai.analysisLoadDocLabel': 'Auto-load from Firm OCR Documents (Optional)',
  'ai.analysisLoadDocPlaceholder': 'Choose from Document Vault...',
  'ai.hasOcrTag': ' (OCR Text Ready)',
  'ai.analysisDocTitleLabel': 'Document Title',
  'ai.analysisDocTitlePlaceholder': 'Example: Joint Venture Contract - Exhibit A Draft',
  'ai.analysisFocusLabel': 'Analysis Focus Mode',
  'ai.analysisDocTextLabel': 'Full Text or Key Clauses (minimum 30 characters)',
  'ai.analysisDocTextPlaceholder':
    'Paste the contract, court judgment, legal notice, or extracted OCR text here...',
  'ai.analysisUseRagLabel':
    'Cross-check with Firm Legal Knowledge Base (RAG) to surface conflicts and precedents',
  'ai.analysisConsentLabel':
    'I confirm AI analysis is advisory support only and all extracted risks and inconsistencies must be verified by responsible counsel.',
  'ai.analysisSubmitBtn': 'Run Deep Document Audit',
  'ai.analysisConsentToast':
    'Please acknowledge the attorney review disclaimer before running document analysis.',
  'ai.analysisSuccessToast':
    'Deep document audit completed. Results require attorney verification.',
  'ai.analysisFailed': 'Deep document analysis failed.',
  'ai.analysisEmptyTitle': 'Ready for Legal Document Audit',
  'ai.analysisEmptyDesc':
    'Select an OCR-extracted vault document or paste contract/judgment text to generate an executive summary, event timeline, clause risks, and contradictions.',
  'ai.analysisReportTitle': 'Analysis Report: {title}',
  'ai.analysisNeedsReviewBadge': 'Pending Attorney Review',
  'ai.sendToDraftingBtn': 'Send to Drafting',
  'ai.executiveSummaryTitle': 'Executive Summary & Legal Synthesis',
  'ai.clauseRisksTitle': 'Flagged Clauses & Legal Risks ({count})',
  'ai.keyFactsTitle': 'Key Facts & Evidence Extracted',
  'ai.keyFactsEmpty': 'No key facts extracted.',
  'ai.timelineTitle': 'Chronology of Dates & Deadlines',
  'ai.timelineEmpty': 'No explicit dates extracted.',
  'ai.inconsistenciesTitle': 'Detected Ambiguities, Contradictions & Missing Evidence',
  'ai.recommendedActionsTitle': 'Recommended Actions for Counsel Review',
  'ai.draftFromAnalysisTitle': 'Draft related to {title}',
  'ai.draftFromAnalysisIntro':
    'Prepare a structured legal draft based on the analysis of "{title}".',
  'ai.draftFromAnalysisSummaryPrefix': 'Analysis Summary: {summary}',
  'ai.draftFromAnalysisFactsHeader': 'Key Facts:\n{facts}',
  'ai.draftFromAnalysisRisksHeader': 'High-Risk Clauses to Address in Draft:\n{risks}',

  // Legal Drafting Sidebar & Editor
  'ai.draftsSidebarTitle': 'Legal Drafts ({count})',
  'ai.newDraftBtn': 'New Draft',
  'ai.loadingDrafts': 'Loading legal drafts...',
  'ai.draftsEmpty':
    'No legal drafts created yet. Use the composer to generate your first structured draft.',
  'ai.versionShort': 'v{version}',
  'ai.noAutoFilingTitle':
    'Zero Autonomous Court Filing & Two-Step Attorney Approval Guardrail',
  'ai.noAutoFilingDesc':
    'Every generated or manually edited draft starts as Pending Attorney Review, preserves an immutable version trail, and can never be filed automatically without explicit counsel approval.',
  'ai.draftHeaderMeta': '{docType} · Current Version: {version}',
  'ai.deleteDraftBtn': 'Delete Draft',
  'ai.lastReviewMeta': 'Latest Attorney Review ({name}): {note}',
  'ai.reviewNoteRecordedFallback': 'Recorded',
  'ai.finalizedByMeta': 'Finalized by {name}',
  'ai.draftTitleLabel': 'Draft Title',
  'ai.draftBodyLabel': 'Legal Draft Body (Editable — saves as an immutable new version)',
  'ai.manualChangeSummaryLabel': 'Revision Summary (Stored in immutable version history)',
  'ai.manualChangeSummaryPlaceholder':
    'Example: Refined relief clause 3 and added statutory citation',
  'ai.manualChangeHint':
    'Saving a manual revision creates the next version and resets status to Pending Attorney Review.',
  'ai.saveNewVersionBtn': 'Save as New Version',
  'ai.finalizedLockNotice':
    'This draft is finalized and locked. Create a separate draft to make further revisions.',
  'ai.btnRejectDraft': 'Reject Draft',
  'ai.btnFinalizeDraft': 'Finalize & Lock Draft',
  'ai.draftApprovalLockNotice':
    'Approval and final locking are restricted to Firm Owners, Senior Counsel, or Licensed Attorneys.',
  'ai.versionHistoryTitle': 'Immutable Version History ({count})',
  'ai.loadingVersions': 'Loading version history...',
  'ai.versionsEmpty': 'No versions recorded.',
  'ai.versionRowTitle': 'Version {version} — {origin}',
  'ai.activeVersionBadge': 'Active Version',
  'ai.nowTime': 'Just now',
  'ai.loadVersionBtn': 'Load Version into Editor',
  'ai.restoredFromVersionSummary': 'Restored content from version {version}',
  'ai.regenerateFormTitle': 'Regenerate or Refine Active Draft with AI (Creates New Version)',
  'ai.generateFormTitle': 'Generate New Structured Legal Draft',
  'ai.draftTypeLabel': 'Legal Document Type',
  'ai.draftNoMatterOption': 'No matter linked',
  'ai.draftTitlePlaceholder': 'Example: Defense Brief on Promissory Check Claim',
  'ai.draftRegenerateInstructionsLabel':
    'Refinement Instructions for Next Version (min 10 characters)',
  'ai.draftGenerateInstructionsLabel':
    'Case Background, Grounds & Requested Relief (min 10 characters)',
  'ai.draftInstructionsPlaceholder':
    'Example: Raise procedural objection under Art. 84 CPC and explain lack of standing against the second defendant...',
  'ai.draftUseRagLabel': 'Ground draft in Firm Knowledge Base & verified precedents (RAG)',
  'ai.regenerateDraftBtn': 'Generate New Draft Version',
  'ai.generateDraftBtn': 'Generate Structured Draft',
  'ai.draftConsentToast':
    'Please acknowledge informed consent and mandatory attorney review before generating a draft.',
  'ai.draftRegeneratedToast':
    'New draft version generated and queued for attorney approval.',
  'ai.draftGeneratedToast': 'Initial structured draft generated and saved as Version 1.',
  'ai.draftGenerateFailed': 'Failed to generate legal draft.',
  'ai.manualRevisionSavedToast':
    'Manual edit saved as Version {version} (pending attorney approval).',
  'ai.manualRevisionFailed': 'Failed to save new draft version.',
  'ai.draftFinalizeDialogTitle': 'Finalize & Lock Legal Draft',
  'ai.draftReviewDialogTitle': 'Record Attorney Review on Legal Draft',
  'ai.draftConfirmDecisionBtn': 'Confirm & Record Decision',
  'ai.draftFinalizeConfirmBody':
    'Once finalized, "{title}" (Version {version}) will be permanently locked against further edits. Official court filing remains exclusively the responsibility of counsel.',
  'ai.draftFinalizedToast': 'Draft finalized and locked (ready for manual filing by counsel).',
  'ai.draftReviewedToast': 'Attorney review decision recorded on draft.',
  'ai.draftReviewFailed': 'Failed to record attorney review decision.',
};
