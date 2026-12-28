import type { ZodError } from 'zod';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';

const EXACT_VALIDATION_MAP_EN: Record<string, string> = {
  'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.': 'Mobile number must be 11 digits starting with 09.',
  'شناسه ملی ۱۰ رقمی معتبر نیست.': 'Enter a valid 10-digit Iranian National ID.',
  'نشانی ایمیل معتبر نیست.': 'Enter a valid email address.',
  'شناسه یکتای موسسه باید حداقل ۲ کاراکتر انگلیسی باشد.': 'Firm slug must be at least 2 characters.',
  'شناسه یکتای موسسه نباید بیش از ۸۰ کاراکتر باشد.': 'Firm slug must not exceed 80 characters.',
  'شناسه یکتا فقط می‌تواند شامل حروف کوچک انگلیسی، عدد و خط تیره باشد.':
    'Slug may only contain lowercase Latin letters, digits, and hyphens.',
  'ایمیل بیش از حد مجاز طولانی است.': 'Email address exceeds the maximum length.',
  'حداقل یک تخصص حقوقی باید ثبت شود.': 'At least one legal specialty is required.',
  'حداکثر ۲۵ تخصص مجاز است.': 'Maximum 25 specialties allowed.',
  'ساعت شروع نامعتبر است.': 'Start time is invalid.',
  'ساعت پایان نامعتبر است.': 'End time is invalid.',
  'حداقل یک روز کاری انتخاب کنید.': 'Select at least one working day.',
  'مبلغ حق‌المشاوره باید عدد صحیح باشد.': 'Consultation fee must be an integer.',
  'کد دپارتمان باید حداقل ۲ کاراکتر باشد.': 'Department code must be at least 2 characters.',
  'کد دپارتمان حداکثر ۲۴ کاراکتر است.': 'Department code cannot exceed 24 characters.',
  'کد دپارتمان فقط شامل حروف بزرگ انگلیسی، عدد و خط تیره باشد.':
    'Department code may contain only uppercase letters, numbers, and hyphens.',
  'تاریخ جلالی را به شکل ۱۴۰۵/۰۱/۰۱ وارد کنید.': 'Enter the Jalali date in YYYY/MM/DD format (e.g. 1405/01/01).',
  'تاریخ میلادی استاندارد نامعتبر است.': 'Invalid standard Gregorian date.',
  'شناسه ملی (۱۰ رقم) یا شناسه ملی اشخاص حقوقی (۱۱ رقم) معتبر نیست.':
    'Enter a valid 10-digit personal National ID or 11-digit corporate ID.',
  'نام سازمان بیش از حد طولانی است.': 'Organization name is too long.',
  'نشانی بیش از حد طولانی است.': 'Address is too long.',
  'یادداشت داخلی نباید بیش از ۱۵۰۰ کاراکتر باشد.': 'Internal notes cannot exceed 1,500 characters.',
  'تاریخ پیگیری باید در قالب ۱۴۰۵/۰۲/۱۵ باشد.': 'Follow-up date must be in YYYY/MM/DD Jalali format.',
  'نام طرف مقابل بیش از حد طولانی است.': 'Opposing party name is too long.',
  'نام سازمان مرتبط بیش از حد طولانی است.': 'Related organization name is too long.',
  'زمان مشاوره را مشخص کنید.': 'Please specify the consultation date and time.',
  'کد ارجاع داخلی باید ۳ تا ۴۰ کاراکتر انگلیسی، عدد یا خط تیره باشد.':
    'Internal reference code must be 3–40 Latin characters, digits, underscores, or hyphens.',
  'حوزه قضایی بیش از حد طولانی است.': 'Jurisdiction is too long.',
  'نام دپارتمان بیش از حد طولانی است.': 'Department name is too long.',
  'شرح پرونده نباید بیش از ۱۵۰۰ کاراکتر باشد.': 'Matter description cannot exceed 1,500 characters.',
  'انتخاب وکیل مسئول الزامی است.': 'Selecting a lead counsel is required.',
  'نام شعبه طولانی است.': 'Branch name is too long.',
  'نام شهر طولانی است.': 'City name is too long.',
  'انتخاب مرحله دادرسی مرتبط الزامی است.': 'Selecting the related proceeding stage is required.',
  'شماره پرونده رسمی دادگستری باید بین ۴ تا ۶۰ کاراکتر باشد.':
    'Official court case number must be 4 to 60 characters.',
  'شماره بایگانی نباید بیش از ۴۰ کاراکتر باشد.': 'Archive number cannot exceed 40 characters.',
  'کد رهگیری ثنا/دادگستری نباید بیش از ۴۰ کاراکتر باشد.': 'Court tracking code cannot exceed 40 characters.',
  'شناسه ملی واردشده معتبر نیست.': 'The entered National ID is invalid.',
  'یادداشت اصحاب دعوا نباید بیش از ۵۰۰ کاراکتر باشد.': 'Party notes cannot exceed 500 characters.',
  'تاریخ شمسی باید به قالب YYYY/MM/DD باشد.': 'Jalali date must follow YYYY/MM/DD format.',
  'نام فایل معتبر نیست.': 'Invalid file name.',
  'تنها قالب‌های PDF، PNG، JPG، WEBP و TXT مجاز هستند.':
    'Only PDF, PNG, JPG, WEBP, and TXT formats are permitted.',
  'فایل نمی‌تواند خالی باشد.': 'File cannot be empty.',
  'حداکثر حجم مجاز هر نسخه سند ۵ مگابایت است.': 'Maximum file size per document version is 5 MB.',
  'انتخاب پرونده دارای موکل متصل الزامی است.': 'Selecting a matter with a linked client is required.',
  'شناسه موسسه حقوقی نامعتبر است.': 'Invalid firm identifier.',
  'شناسه سند نامعتبر است.': 'Invalid document identifier.',
  'نوع فایل برای پردازش OCR پشتیبانی نمی‌شود.': 'File type is not supported for OCR extraction.',
  'محتوای فایل برای استخراج متن خالی است.': 'File content for text extraction is empty.',
  'حجم داده بیش از حد مجاز است (حداکثر ۵ مگابایت).': 'Payload size exceeds the 5 MB limit.',
  'تاریخ میلادی معتبر نیست (YYYY-MM-DD).': 'Invalid Gregorian date (YYYY-MM-DD).',
  'ساعت باید در قالب HH:MM باشد.': 'Time must use HH:MM format.',
  'شرح وظیفه نباید بیش از ۱۲۰۰ کاراکتر باشد.': 'Task description cannot exceed 1,200 characters.',
  'ساعت معتبر نیست (HH:MM).': 'Invalid time format (HH:MM).',
  'انتخاب مسئول انجام وظیفه الزامی است.': 'Selecting an assignee is required.',
  'انتخاب پرونده مرتبط برای مهلت قانونی الزامی است.':
    'Selecting a related matter is required for a statutory deadline.',
  'تعداد روز منفی مجاز نیست.': 'Negative days count is not permitted.',
  'حداکثر ۳۶۵۰ روز مجاز است.': 'Maximum 3,650 days allowed.',
  'انتخاب وکیل الزامی است.': 'Selecting a lawyer is required.',
  'ساعت پایان باید بعد از ساعت شروع باشد.': 'End time must be after start time.',
  'الزام تایید انسانی وکیل برای خروجی‌های هوش مصنوعی غیرقابل غیرفعال‌سازی است.':
    'Mandatory attorney review for AI outputs cannot be disabled.',
  'حداقل یک منبع مجاز برای دستیار هوشمند باید فعال باشد.':
    'At least one authorized AI source category must remain enabled.',
  'شناسه موسسه نامعتبر است.': 'Invalid firm identifier.',
  'حداقل یک دسته منبع باید انتخاب شود.': 'Select at least one source category.',
  'تایید آگاهانه و پذیرش الزام بازبینی وکیل پیش از ارسال ضروری است.':
    'Informed acknowledgment of mandatory attorney review is required before submission.',
  'شناسه پرونده نامعتبر است.': 'Invalid matter identifier.',
  'برای درخواست اصلاح یا رد خروجی، درج توضیح حداقل ۵ کاراکتری الزامی است.':
    'A review note of at least 5 characters is required when requesting revisions or rejecting.',
  'تایید آگاهانه پیش از ارسال متن سند برای تحلیل ضروری است.':
    'Informed acknowledgment is required before sending document text for analysis.',
  'تایید آگاهانه و پذیرش بازبینی انسانی وکیل پیش از تولید پیش‌نویس ضروری است.':
    'Informed acknowledgment of mandatory human legal review is required before generating a draft.',
  'شناسه سند مرتبط نامعتبر است.': 'Invalid linked document identifier.',
  'شناسه پیش‌نویس نامعتبر است.': 'Invalid draft identifier.',
  'برای درخواست اصلاح یا رد پیش‌نویس، ثبت توضیح حداقل ۵ کاراکتری الزامی است.':
    'A review note of at least 5 characters is required when requesting revisions or rejecting a draft.',
  'شناسه منبع دانش نامعتبر است.': 'Invalid knowledge source identifier.',
  'نام و کد دپارتمان باید حداقل ۲ کاراکتر باشد.':
    'Department name and code must each be at least 2 characters.',
  'این جلسه مشاوره قبلاً به پرونده موکل تبدیل شده است.':
    'This consultation session has already been converted to a client record.',
  'انتقال وضعیت مجاز نیست.': 'Status transition is not permitted.',
  'خطا در دریافت فهرست پرونده‌ها': 'Failed to load matters list.',
  'نقش کاربری شما مجاز به تغییر وضعیت حقوقی پرونده نیست.':
    'Your role is not permitted to transition matter status.',
  'برای بازگشایی مجدد پرونده مختومه یا بایگانی‌شده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.':
    'A documented reason (at least 5 characters) is required to reopen a closed or archived matter.',
  'برای تعلیق، مختومه‌کردن یا بایگانی پرونده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.':
    'A documented reason (at least 5 characters) is required to suspend, close, or archive a matter.',
  'فایل انتخاب‌شده خالی است.': 'Selected file is empty.',
  'حداکثر حجم مجاز برای هر نسخه سند ۵ مگابایت است.': 'Maximum allowed file size per document version is 5 MB.',
  'تنها مدیر موسسه یا وکیل مسئول مجاز به انتشار مستقیم سند در پورتال موکل است.':
    'Only firm administrators or lead counsel may publish a document directly to the Client Portal.',
  'برای نمایش سند در پورتال موکل، پرونده انتخاب‌شده باید به حساب کاربری موکل متصل باشد.':
    'To publish a document to the Client Portal, the selected matter must be linked to a client portal account.',
  'تعداد قطعات فایل بیش از حد مجاز تراکنش اتمیک است.':
    'File chunk count exceeds the atomic transaction limit.',
  'تنها مدیر موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تغییر سطح دسترسی موکل است.':
    'Only firm managers, senior counsel, or attorneys may modify client portal visibility.',
  'این سند به پرونده‌ای با حساب موکل متصل نیست.':
    'This document is not linked to a matter with a client portal account.',
  'تنها مدیر موسسه یا وکیل مسئول مجاز به ایجاد درخواست ارسال مدرک در پورتال موکل است.':
    'Only firm managers or lead counsel may create client portal upload requests.',
  'این پرونده هنوز به حساب کاربری پورتال موکل متصل نشده است.':
    'This matter is not yet linked to a client portal user account.',
  'این درخواست در وضعیت انتظار بارگذاری قرار ندارد.':
    'This request is no longer awaiting a client upload.',
  'فقط موکل متصل به این درخواست مجاز به بارگذاری فایل است.':
    'Only the client linked to this request may upload the requested file.',
  'اطلاعات این نسخه از سند یافت نشد.': 'Document version record was not found.',
  'اطلاعات نسخه بازیابی‌شده با موسسه، مالکیت یا سند درخواستی مطابقت ندارد.':
    'Retrieved version metadata does not match the firm tenant or requested document.',
  'برخی قطعات رمزگذاری‌شده این فایل ناقص یا در دسترس نیستند.':
    'One or more stored file chunks are missing or inaccessible.',
  'تعارض مالکیت قطعه سند در واکشی فایل.': 'Document chunk ownership mismatch during retrieval.',
  'نقش کاربری شما مجوز اجرای استخراج متن هوشمند (OCR) را ندارد.':
    'Your role does not permit running AI OCR extraction.',
  'هنوز هیچ فایلی برای این سند بارگذاری نشده است.': 'No file version has been uploaded for this document yet.',
  'تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید نهایی مهلت‌ها هستند.':
    'Only the firm owner, senior counsel, or attorneys may verify statutory deadlines.',
  // Finance errors & sandbox/server messages
  'نقش کاربری شما مجوز صدور یا مدیریت صورتحساب‌ها را ندارد.':
    'Your role does not permit issuing or managing invoices.',
  'این هزینه پیش‌تر به یک صورتحساب متصل و فاکتور شده است.':
    'This expense has already been billed on an invoice.',
  'مجوز نهایی‌سازی صورتحساب را ندارید.':
    'You do not have permission to finalize this invoice.',
  'تنها صورتحساب‌های پیش‌نویس قابل صدور هستند.':
    'Only draft invoices can be issued.',
  'مجوز تغییر وضعیت نمایش پورتال موکل را ندارید.':
    'You do not have permission to update Client Portal visibility.',
  'صورتحساب پیش‌نویس یا باطل‌شده امکان انتشار در پورتال موکل را ندارد.':
    'Draft or voided invoices cannot be published to the Client Portal.',
  'برای انتشار در پورتال موکل، اتصال صورتحساب به حساب کاربری موکل (UID) الزامی است.':
    'Linking the invoice to a Client Portal account (UID) is required before publishing.',
  'مجوز ابطال صورتحساب را ندارید.':
    'You do not have permission to void invoices.',
  'این صورتحساب قبلاً ابطال شده است.':
    'This invoice has already been voided.',
  'برای صورتحسابی که پرداخت ثبت‌شده دارد، ابتدا باید استرداد وجه ثبت شود.':
    'An invoice with recorded payments must be refunded before voiding.',
  'مجوز ثبت دریافت وجه را ندارید.':
    'You do not have permission to record payments.',
  'برای صورتحساب پیش‌نویس، تسویه‌شده، باطل‌شده یا مستردشده امکان ثبت پرداخت وجود ندارد.':
    'Payments cannot be recorded on draft, paid, voided, or refunded invoices.',
  'مقادیر مالی صورتحساب در پایگاه داده نامعتبر است.':
    'Stored invoice financial figures are invalid.',
  'این صورتحساب پیش‌تر به‌طور کامل تسویه شده است.':
    'This invoice is already paid in full.',
  'مبلغ پرداخت از مانده قابل پرداخت صورتحساب بیشتر است.':
    'Payment amount exceeds the remaining invoice balance.',
  'قسط انتخاب‌شده متعلق به این صورتحساب نیست.':
    'The selected installment does not belong to this invoice.',
  'وضعیت فعلی این قسط امکان ثبت پرداخت مجدد را ندارد.':
    'This installment’s current status does not permit another payment.',
  'مقادیر مالی قسط در پایگاه داده نامعتبر است.':
    'Stored installment financial figures are invalid.',
  'این قسط پیش‌تر به‌طور کامل پرداخت شده است.':
    'This installment is already paid in full.',
  'مبلغ پرداخت از مانده قابل پرداخت این قسط بیشتر است.':
    'Payment amount exceeds the remaining installment balance.',
  'مجوز ثبت استرداد وجه را ندارید.':
    'You do not have permission to record refunds.',
  'امکان ثبت استرداد برای صورتحساب پیش‌نویس، باطل‌شده یا مستردشده وجود ندارد.':
    'Refunds cannot be recorded for draft, voided, or fully refunded invoices.',
  'مبلغ قابل استرداد برای این صورتحساب وجود ندارد.':
    'No refundable balance remains on this invoice.',
  'مبلغ استرداد نمی‌تواند بیشتر از خالص مبلغ دریافت‌شده باشد.':
    'Refund amount cannot exceed the net collected balance.',
  'قسط انتخاب‌شده برای استرداد متعلق به این صورتحساب نیست.':
    'The selected installment for refund does not belong to this invoice.',
  'مبلغ استرداد از مبلغ دریافت‌شده برای این قسط بیشتر است.':
    'Refund amount exceeds the paid amount for this installment.',
  'نقش کاربری شما مجوز ثبت هزینه‌های پرونده و موسسه را ندارد.':
    'Your role does not permit recording case or office expenses.',
  'مجوز تغییر وضعیت هزینه را ندارید.':
    'You do not have permission to update expense status.',
  'مبلغ پرداخت باید بزرگتر از صفر باشد.':
    'Payment amount must be greater than zero.',
  'شما مجوز پرداخت این صورتحساب را ندارید.':
    'You do not have permission to pay this invoice.',
  'این صورتحساب در وضعیت قابل پرداخت قرار ندارد.':
    'This invoice is not in a payable status.',
  'مبلغ پرداخت از مانده صورتحساب بیشتر است.':
    'Payment amount exceeds the remaining invoice balance.',
  'قسط انتخاب‌شده متعلق به این صورتحساب یا موسسه نیست.':
    'The selected installment does not belong to this invoice or firm.',
  'وضعیت فعلی این قسط امکان پرداخت مجدد را ندارد.':
    'This installment cannot be paid again in its current status.',
  'مبلغ تاییدشده توسط درگاه پرداخت با مبلغ تراکنش همخوانی ندارد.':
    'Gateway-verified amount does not match the requested transaction amount.',
  'مبلغ پرداخت از مانده این قسط بیشتر است.':
    'Payment amount exceeds the remaining installment balance.',
  'نشست پرداخت آزمایشی با امضای سرور و قفل یک‌بارمصرف پایدار آماده شد. درگاه بانکی واقعی پیاده‌سازی و فعال نشده است.':
    'Server-signed Sandbox checkout session with single-use lock prepared. No live bank gateway is connected.',
  'اطلاعات نشست پرداخت در پایگاه داده مخدوش یا نامعتبر است.':
    'Stored payment session data is corrupted or invalid.',
  'دسترسی به اطلاعات نشست پرداخت در پایگاه داده مجاز نیست.':
    'Permission denied reading payment session record.',
  'نشست پرداخت آزمایشی در پایگاه داده یافت نشد یا معتبر نیست.':
    'Sandbox checkout session was not found or is invalid.',
  'این نشست پرداخت آزمایشی قبلاً پردازش و مصرف شده است و امکان استفاده مجدد ندارد.':
    'This Sandbox payment session has already been consumed and cannot be reused.',
  'مهلت اعتبار نشست پرداخت آزمایشی به پایان رسیده است.':
    'This Sandbox payment session has expired.',
  'اطلاعات نشست پرداخت آزمایشی با سوابق ثبت‌شده سرور مطابقت ندارد.':
    'Sandbox payment session metadata does not match server records.',
  'رکورد نشست پرداخت در پایگاه داده مخدوش یا نامعتبر است.':
    'Payment session record in database is invalid.',
  'امکان مصرف و تایید نشست پرداخت با مجوزهای فعلی وجود ندارد.':
    'Unable to verify payment session with current permissions.',
  'تراکنش آزمایشی به درخواست کاربر به‌صورت ناموفق شبیه‌سازی شد و هیچ مبلغی ثبت نشد.':
    'Test transaction simulated as failed at user request; no amount was recorded.',
  'تراکنش آزمایشی با موفقیت توسط سرور تایید شد (حالت Sandbox — بدون کسر وجه واقعی).':
    'Sandbox transaction verified by server (test mode — no real funds charged).',
  // Messaging & Notifications
  'عنوان گفتگو باید حداقل ۲ کاراکتر باشد.':
    'Thread subject must be at least 2 characters.',
  'متن پیام اولیه نمی‌تواند خالی باشد.':
    'Initial message body cannot be empty.',
  'پرونده انتخاب‌شده متعلق به این موسسه نیست.':
    'Selected matter does not belong to this firm.',
  'سند پیوست متعلق به این موسسه نیست.':
    'Attached document does not belong to this firm.',
  'نقش کاربری شما مجوز ایجاد گفتگوی داخلی تیم را ندارد.':
    'Your role does not permit creating internal team threads.',
  'نقش کاربری شما مجوز ارسال پیام به پورتال موکل را ندارد.':
    'Your role does not permit sending messages to the Client Portal.',
  'برای مکاتبه با پورتال موکل، انتخاب پرونده متصل به حساب موکل الزامی است.':
    'Selecting a matter linked to a Client Portal account is required for Client Portal threads.',
  'شما تنها مجاز به شروع گفتگو برای پرونده‌های متصل به حساب خود هستید.':
    'You may only start threads for matters linked to your account.',
  'سند انتخاب‌شده برای پیوست، مجوز نمایش در پورتال موکل را ندارد.':
    'Selected attachment does not have Client Portal visibility enabled.',
  'متن پاسخ نمی‌تواند خالی باشد.':
    'Reply message cannot be empty.',
  'این گفتگو بسته شده است و امکان ارسال پیام جدید وجود ندارد.':
    'This thread is closed and no longer accepts new messages.',
  'مجوز ارسال پیام در کانال داخلی تیم را ندارید.':
    'You do not have permission to post in internal team threads.',
  'مجوز پاسخ‌گویی به پیام‌های پورتال موکل را ندارید.':
    'You do not have permission to reply in Client Portal threads.',
  'دسترسی به این مکاتبه پورتال برای حساب شما مجاز نیست.':
    'Access to this portal thread is not permitted for your account.',
  'سند انتخاب‌شده مجوز نمایش در پورتال موکل را ندارد.':
    'Selected document is not permitted for Client Portal visibility.',
  'اعلان متعلق به این موسسه نیست.':
    'Notification does not belong to this firm.',
  'درگاه ایمیل خارجی (EMAIL_PROVIDER_API_KEY و EMAIL_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ اعلان تنها در پورتال داخلی سامانه ثبت شد.':
    'External email provider (EMAIL_PROVIDER_API_KEY / EMAIL_PROVIDER_WEBHOOK_URL) is not configured; notification was recorded internally only.',
  'درگاه پیامک خارجی (SMS_PROVIDER_API_KEY و SMS_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ پیامک واقعی ارسال نشد.':
    'External SMS provider (SMS_PROVIDER_API_KEY / SMS_PROVIDER_WEBHOOK_URL) is not configured; no real SMS was sent.',
  'خطا در همگام‌سازی اطلاعات مالی':
    'Failed to synchronize financial records.',
  'خطا در همگام‌سازی مکاتبات':
    'Failed to synchronize message threads.',
  'خطا در دریافت پیام‌ها':
    'Failed to load messages.',
  'خطا در دریافت اعلان‌ها':
    'Failed to load notifications.',
  // AI, Drafting, RAG & Core Repository / API Client Errors
  'تنها مالک یا مدیر موسسه مجاز به تغییر سیاست‌های دستیار هوش مصنوعی است.':
    'Only the Firm Owner or Firm Manager may update AI governance policy.',
  'تنظیمات حاکمیت هوش مصنوعی نامعتبر است.':
    'AI governance policy configuration is invalid.',
  'نقش فعلی شما مجوز استفاده از دستیار هوشمند حقوقی را ندارد.':
    'Your current role does not permit using the AI Legal Assistant.',
  'استفاده از دستیار هوش مصنوعی در تنظیمات حاکمیتی این موسسه غیرفعال شده است.':
    'The AI Assistant has been disabled in this firm’s governance policy.',
  'هیچ‌یک از منابع انتخاب‌شده بر اساس سیاست حاکمیتی موسسه مجاز نیستند.':
    'None of the selected source categories are permitted under firm governance policy.',
  'ورودی درخواست دستیار هوشمند معتبر نیست.':
    'AI Assistant request input is invalid.',
  'نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.':
    'Your sign-in session is no longer active. Please sign in again.',
  'ارتباط با سرویس دستیار هوشمند برقرار نشد.':
    'Unable to reach the AI Assistant service.',
  'تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید یا رد خروجی هوش مصنوعی است.':
    'Only Firm Owners, Senior Counsel, or Licensed Attorneys may approve or reject AI outputs.',
  'اطلاعات بررسی وکیل نامعتبر است.':
    'Attorney review payload is invalid.',
  'نقش فعلی شما مجوز استفاده از ابزار تحلیل اسناد هوشمند را ندارد.':
    'Your current role does not permit using the AI Document Analysis tool.',
  'استفاده از هوش مصنوعی در تنظیمات حاکمیتی موسسه غیرفعال شده است.':
    'AI tools are disabled in this firm’s governance policy.',
  'هیچ‌یک از دسته‌بندی منابع انتخاب‌شده در سیاست موسسه مجاز نیست.':
    'None of the selected source categories are permitted under firm policy.',
  'اطلاعات درخواست تحلیل سند معتبر نیست.':
    'Document analysis request payload is invalid.',
  'ارتباط با سرویس تحلیل عمیق سند برقرار نشد.':
    'Unable to reach the deep document analysis service.',
  'نقش فعلی شما مجوز تولید پیش‌نویس حقوقی با هوش مصنوعی را ندارد.':
    'Your current role does not permit generating legal drafts with AI.',
  'پیش‌نویس نهایی‌شده قفل است و امکان بازنویسی روی آن وجود ندارد.':
    'A finalized draft is permanently locked and cannot be regenerated.',
  'ورودی درخواست تولید پیش‌نویس معتبر نیست.':
    'Legal draft generation input is invalid.',
  'ارتباط با سرویس پیش‌نویس‌سازی حقوقی برقرار نشد.':
    'Unable to reach the AI drafting service.',
  'نقش فعلی شما مجوز ویرایش پیش‌نویس حقوقی را ندارد.':
    'Your current role does not permit editing legal drafts.',
  'بخش هوش مصنوعی و پیش‌نویس‌سازی در سیاست موسسه غیرفعال است.':
    'AI assistance and legal drafting are disabled in firm policy.',
  'متن پیش‌نویس یا شرح تغییر معتبر نیست.':
    'Draft content or revision summary is invalid.',
  'پیش‌نویس نهایی‌شده قفل است و امکان ثبت نسخه جدید روی آن وجود ندارد.':
    'A finalized draft is locked and cannot accept new manual revisions.',
  'تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید یا نهایی‌سازی پیش‌نویس است.':
    'Only Firm Owners, Senior Counsel, or Licensed Attorneys may approve or finalize drafts.',
  'اطلاعات تصمیم وکیل نامعتبر است.':
    'Attorney review decision payload is invalid.',
  'این پیش‌نویس قبلاً نهایی و قفل شده است.':
    'This draft has already been finalized and locked.',
  'پیش‌نویس پیش از نهایی‌سازی باید ابتدا توسط وکیل تایید (APPROVED) شود.':
    'A draft must first be approved by counsel before it can be finalized.',
  'پرونده متعلق به این موسسه نیست.':
    'The referenced matter does not belong to this firm.',
  'نقش فعلی شما مجوز افزودن منبع به پایگاه دانش حقوقی را ندارد.':
    'Your current role does not permit adding sources to the Knowledge Base.',
  'اطلاعات منبع پایگاه دانش معتبر نیست.':
    'Knowledge source input is invalid.',
  'تولید بردارهای معنایی پایگاه دانش در سرور انجام نشد.':
    'Server-side knowledge embedding generation failed.',
  'هیچ قطعه قابل نمایه‌سازی از متن دریافتی تولید نشد.':
    'No indexable text chunks could be produced from the provided text.',
  'تعداد قطعات دانش بیش از سقف مجاز (۲۵ قطعه) است.':
    'Knowledge chunk count exceeds the maximum limit of 25 chunks.',
  'قطعه دانش متعلق به این منبع یا موسسه نیست.':
    'Knowledge chunk does not belong to this source or firm.',
  'تنها مالک، مدیر موسسه یا وکیل مسئول مجاز به تایید یا تغییر وضعیت منابع پایگاه دانش است.':
    'Only Firm Owners, Managers, or Responsible Counsel may verify or toggle Knowledge Base sources.',
  'اطلاعات تایید منبع نامعتبر است.':
    'Knowledge verification payload is invalid.',
  'نشست کاربری برای جستجوی معنایی فعال نیست.':
    'No active user session for semantic RAG retrieval.',
  'تولید بردار جستجوی معنایی پایگاه دانش ناموفق بود.':
    'Failed to generate semantic query embedding for Knowledge Base search.',
  'پاسخ سرویس در مهلت مجاز دریافت نشد. لطفاً اتصال شبکه را بررسی کرده و دوباره تلاش کنید.':
    'Service request timed out. Please check your connection and try again.',
  'مسیر سند باید دارای تعداد زوج از کالکشن و شناسه معتبر باشد.':
    'Document path must contain an even number of collection and document ID segments.',
  'مسیر کالکشن باید دارای تعداد فرد از بخش‌های معتبر باشد.':
    'Collection path must contain an odd number of valid segments.',
  'اطلاعات موسسه فعال برای عملیات پایگاه داده معتبر نیست.':
    'Active firm context is invalid for this database operation.',
  'شناسه کاربر اقدام‌کننده معتبر نیست.':
    'Acting user identifier is invalid.',
  'هیچ فیلد معتبری برای به‌روزرسانی ارسال نشده است.':
    'No valid fields were provided for update.',
  'شناسه موسسه در داده ایجاد معتبر نیست یا با موسسه فعال مطابقت ندارد.':
    'Firm ID in create payload is invalid or mismatches the active firm.',
  'شناسه مالک موسسه در داده ایجاد معتبر نیست یا با موسسه فعال مطابقت ندارد.':
    'Firm owner UID in create payload is invalid or mismatches the active firm.',
  'داده‌های ثبت سند معتبر نیست.':
    'Document creation payload failed validation.',
  'ساختار سند بازیابی‌شده معتبر نیست.':
    'Retrieved document schema is invalid.',
  'شناسه موسسه در عملیات تراکنش معتبر نیست یا مطابقت ندارد.':
    'Firm ID in transaction write is invalid or mismatches the active firm.',
  'شناسه مالک موسسه در عملیات تراکنش معتبر نیست یا مطابقت ندارد.':
    'Firm owner UID in transaction write is invalid or mismatches the active firm.',
  'خطا در دریافت فهرست پیش‌نویس‌ها':
    'Failed to load AI drafts list.',
  'خطا در دریافت تاریخچه نسخه‌های پیش‌نویس':
    'Failed to load draft version history.',
};

export function localizeValidationMessage(
  message: string | undefined,
  locale: LocaleMode = 'fa',
  fallbackEn = 'Please verify the entered value.',
): string {
  if (!message) {
    return locale === 'en' ? fallbackEn : 'مقدار واردشده معتبر نیست.';
  }
  if (locale === 'fa') {
    return message;
  }
  const exact = EXACT_VALIDATION_MAP_EN[message];
  if (exact) {
    return exact;
  }
  const normalizedTrimmed = toLatinDigits(message.trim());
  const minMatch = /^حداقل\s+(\d+)\s+کاراکتر وارد کنید\.?$/.exec(normalizedTrimmed);
  if (minMatch) {
    return `Enter at least ${minMatch[1]} characters.`;
  }
  const maxMatch = /^حداکثر\s+(\d+)\s+کاراکتر مجاز است\.?$/.exec(normalizedTrimmed);
  if (maxMatch) {
    return `Maximum ${maxMatch[1]} characters allowed.`;
  }
  const permMatch = /^دسترسی خواندن اطلاعات در مسیر\s+(.+?)\s+تایید نشد\.?$/.exec(message.trim());
  if (permMatch) {
    return `Read permission denied at path ${permMatch[1]}.`;
  }
  const mimeMatch = /^فرمت فایل مجاز نیست\. قالب‌های مجاز:\s*(.+)$/.exec(message.trim());
  if (mimeMatch) {
    return `File format not permitted. Allowed MIME types: ${mimeMatch[1]}`;
  }
  const ocrStatusMatch = /^خطای سرویس استخراج متن\s*\((\d+)\)$/.exec(message.trim());
  if (ocrStatusMatch) {
    return `OCR extraction service error (${ocrStatusMatch[1]})`;
  }
  const sbxCheckoutErr = /^خطا در ایجاد نشست درگاه آزمایشی\s*\((\d+)\)$/.exec(message.trim());
  if (sbxCheckoutErr) {
    return `Error creating Sandbox checkout session (${sbxCheckoutErr[1]}).`;
  }
  const sbxVerifyErr = /^خطا در تایید تراکنش آزمایشی\s*\((\d+)\)$/.exec(message.trim());
  if (sbxVerifyErr) {
    return `Error verifying Sandbox transaction (${sbxVerifyErr[1]}).`;
  }
  const notifDispatchErr = /^خطا در فراخوانی سرویس ارسال اعلان\s*\((\d+)\)$/.exec(message.trim());
  if (notifDispatchErr) {
    return `Error calling notification delivery service (${notifDispatchErr[1]}).`;
  }
  const extWebhookErr = /^درگاه بیرونی ارسال (ایمیل|پیامک) با کد خطا \((.+)\) پاسخ داد/.exec(
    message.trim(),
  );
  if (extWebhookErr) {
    const ch = extWebhookErr[1] === 'ایمیل' ? 'Email' : 'SMS';
    return `${ch} external gateway responded with error (${extWebhookErr[2]}); delivery failed.`;
  }
  const extWebhookOk = /^درخواست ارسال (ایمیل|پیامک) با موفقیت توسط وب‌هوک ارائه‌دهنده دریافت و پذیرفته شد \(HTTP (.+)\)\.?$/.exec(
    message.trim(),
  );
  if (extWebhookOk) {
    const ch = extWebhookOk[1] === 'ایمیل' ? 'Email' : 'SMS';
    return `${ch} dispatch request accepted by provider webhook (HTTP ${extWebhookOk[2]}).`;
  }
  const draftsLoadErr = /^خطا در دریافت فهرست پیش‌نویس‌ها:\s*(.+)$/.exec(message.trim());
  if (draftsLoadErr) {
    return `Failed to load AI drafts: ${draftsLoadErr[1]}`;
  }
  const draftVersErr = /^خطا در دریافت تاریخچه نسخه‌های پیش‌نویس:\s*(.+)$/.exec(message.trim());
  if (draftVersErr) {
    return `Failed to load draft version history: ${draftVersErr[1]}`;
  }
  const invalidIdMatch = /^(.+?) معتبر نیست یا فرمت مجاز ندارد\.?$/.exec(message.trim());
  if (invalidIdMatch) {
    return 'Identifier is invalid or has an unsupported format.';
  }
  const immutableFieldMatch = /^تغییر فیلد محافظت‌شده «(.+?)» در به‌روزرسانی مجاز نیست\.?$/.exec(
    message.trim(),
  );
  if (immutableFieldMatch) {
    return `Updating protected field "${immutableFieldMatch[1]}" is not permitted.`;
  }
  const unknownFieldMatch = /^فیلد «(.+?)» در الگوی مجاز به‌روزرسانی تعریف نشده است\.?$/.exec(
    message.trim(),
  );
  if (unknownFieldMatch) {
    return `Field "${unknownFieldMatch[1]}" is not allowed in the update schema.`;
  }
  const docNotFoundMatch = /^سند در مسیر (.+?) یافت نشد\.?$/.exec(message.trim());
  if (docNotFoundMatch) {
    return `Document at path ${docNotFoundMatch[1]} was not found.`;
  }
  const docAlreadyExistsMatch = /^سند در مسیر (.+?) قبلاً ایجاد شده است\.?$/.exec(message.trim());
  if (docAlreadyExistsMatch) {
    return `Document at path ${docAlreadyExistsMatch[1]} already exists.`;
  }
  const updateNotFoundMatch = /^سند موردنظر برای به‌روزرسانی در (.+?) یافت نشد\.?$/.exec(
    message.trim(),
  );
  if (updateNotFoundMatch) {
    return `Target document for update at ${updateNotFoundMatch[1]} was not found.`;
  }
  const deleteNotFoundMatch = /^سند موردنظر برای حذف در (.+?) یافت نشد\.?$/.exec(message.trim());
  if (deleteNotFoundMatch) {
    return `Target document for deletion at ${deleteNotFoundMatch[1]} was not found.`;
  }
  const tenantConflictMatch = /^تعارض جداسازی مستاجر در مسیر (.+?):/.exec(message.trim());
  if (tenantConflictMatch) {
    return `Tenant isolation conflict at path ${tenantConflictMatch[1]}.`;
  }
  const ownerConflictMatch = /^تعارض مالکیت موسسه در مسیر (.+?):/.exec(message.trim());
  if (ownerConflictMatch) {
    return `Firm ownership conflict at path ${ownerConflictMatch[1]}.`;
  }
  const queryLimitMatch = /^محدودیت تعداد رکورد کوئری باید بین ۱ تا (\d+) باشد\.?$/.exec(
    message.trim(),
  );
  if (queryLimitMatch) {
    return `Query limit must be between 1 and ${queryLimitMatch[1]}.`;
  }
  if (/[\u0600-\u06FF]/.test(message)) {
    return fallbackEn;
  }
  return message;
}

export function getFirstZodErrorMessage(
  error: ZodError,
  locale: LocaleMode = 'fa',
  fallbackEn = 'Please review the highlighted fields.',
): string {
  const raw = error.issues[0]?.message;
  return localizeValidationMessage(raw, locale, fallbackEn);
}
