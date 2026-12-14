import type { ZodError } from 'zod';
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
  const minMatch = /^حداقل\s+(\d+)\s+کاراکتر وارد کنید\.?$/.exec(message.trim());
  if (minMatch) {
    return `Enter at least ${minMatch[1]} characters.`;
  }
  const maxMatch = /^حداکثر\s+(\d+)\s+کاراکتر مجاز است\.?$/.exec(message.trim());
  if (maxMatch) {
    return `Maximum ${maxMatch[1]} characters allowed.`;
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
