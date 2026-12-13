# DAVIYA MARKET

نرم‌افزار جامع فروشگاهی و سوپرمارکتی برای بازار ایران؛ وب + دسکتاپ ویندوز، چندفروشگاهی، آنلاین/آفلاین، حسابداری دوطرفه و اتصال قابل‌تعویض به سرویس‌های رسمی.

## وضعیت
این مخزن در مرحله طراحی فنی است. هیچ اتصال واقعی کالابرگ، کارت‌خوان یا سامانه مؤدیان تا دریافت مستندات رسمی، مجوز و دسترسی محیط آزمایشی ادعا یا شبیه‌سازی عملیاتی نمی‌شود.

## اصول قطعی
- استقلال کامل از DAVIYA ACCOUNT.
- Modular Monolith در شروع؛ بدون Microservices زودهنگام.
- PostgreSQL مرکزی و SQLite محلی برای هر دستگاه صندوق.
- فروش آفلاین مجاز؛ تأیید کالابرگ و پرداخت بانکی آفلاین فرض نمی‌شود.
- اسناد مالی قطعی حذف یا ویرایش مستقیم نمی‌شوند؛ اصلاح با سند معکوس/اصلاحی.
- مبلغ‌ها با integer در کوچک‌ترین واحد پولی ذخیره می‌شوند؛ واحد هر مقدار در نام فیلد/قرارداد روشن است.
- تاریخ و زمان سرور در UTC ذخیره و در رابط با منطقه زمانی Asia/Tehran نمایش داده می‌شود.
- همه عملیات چندمستاجری با tenant/store scope و کنترل دسترسی سمت سرور محافظت می‌شوند.

## فناوری مصوب
- TypeScript، React، NestJS، Electron
- PostgreSQL، SQLite
- Prisma برای دسترسی استاندارد؛ SQL/transaction صریح برای عملیات حساس
- REST/OpenAPI؛ Redis فقط در صورت نیاز اثبات‌شده
- GitHub Actions برای CI

## شروع
1. تکمیل ADRها و قراردادهای دامنه.
2. ایجاد monorepo و قواعد lint/test.
3. ساخت migrations و seed داده آزمایشی.
4. پیاده‌سازی هسته سازمان/فروشگاه/کاربر.
5. ساخت فروش و صندوق با حالت آفلاین.
6. افزودن انبار و حسابداری.
7. اتصال‌های رسمی فقط پس از دریافت قرارداد و مستندات.

## اسناد
- `docs/architecture/ARCHITECTURE.md`
- `docs/architecture/ADRS.md`
- `docs/database/DATABASE_SCHEMA.md`
- `docs/accounting/ACCOUNTING_RULES.md`
- `docs/integrations/KALABARG_INTEGRATION.md`
- `docs/integrations/TAX_INTEGRATION.md`
- `docs/architecture/OFFLINE_SYNC.md`
- `docs/delivery/GITHUB_REPOSITORY_PLAN.md`
- `docs/delivery/ROADMAP_AND_ACCEPTANCE.md`
