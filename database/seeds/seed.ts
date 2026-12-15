import { AccountType, NormalBalance, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // 1. Default Tenant
  const tenant = await prisma.tenant.upsert({
    where: { id: '00000000-0000-0000-0000-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000001',
      legalName: 'فروشگاه زنجیره‌ای داویا مارکت',
      displayName: 'داویا مارکت — شعبه مرکزی',
      timezone: 'Asia/Tehran',
      baseCurrency: 'IRR',
    },
  });

  // 2. Default Store, Terminal & Warehouse
  const store = await prisma.store.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'STR-01' } },
    update: {},
    create: {
      tenantId: tenant.id,
      code: 'STR-01',
      name: 'فروشگاه مرکزی داویا',
      address: 'تهران',
    },
  });

  await prisma.terminal.upsert({
    where: { storeId_code: { storeId: store.id, code: 'POS-01' } },
    update: {},
    create: {
      tenantId: tenant.id,
      storeId: store.id,
      code: 'POS-01',
    },
  });

  await prisma.warehouse.upsert({
    where: { storeId_code: { storeId: store.id, code: 'WH-01' } },
    update: {},
    create: {
      tenantId: tenant.id,
      storeId: store.id,
      code: 'WH-01',
      name: 'انبار اصلی فروشگاه مرکزی',
    },
  });

  // 3. Base Measurement Unit
  await prisma.unit.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'PCS' } },
    update: {},
    create: {
      tenantId: tenant.id,
      code: 'PCS',
      title: 'عدد',
      precision: 0,
    },
  });

  // 4. Open Fiscal Period (1405)
  const existingPeriod = await prisma.fiscalPeriod.findFirst({
    where: { tenantId: tenant.id, name: 'دوره مالی ۱۴۰۵' },
  });

  if (!existingPeriod) {
    await prisma.fiscalPeriod.create({
      data: {
        tenantId: tenant.id,
        name: 'دوره مالی ۱۴۰۵',
        startsOn: new Date('2026-03-21T00:00:00.000Z'),
        endsOn: new Date('2027-03-20T23:59:59.999Z'),
        status: 'OPEN',
      },
    });
  }

  // 5. Standard Chart of Accounts (کدینگ پایه حسابداری دوطرفه)
  const chartOfAccounts: Array<{
    code: string;
    name: string;
    accountType: AccountType;
    normalBalance: NormalBalance;
  }> = [
    { code: '1101', name: 'صندوق ریالی فروشگاه', accountType: 'ASSET', normalBalance: 'DEBIT' },
    { code: '1102', name: 'حساب بانکی متصل به کارت‌خوان (POS)', accountType: 'ASSET', normalBalance: 'DEBIT' },
    { code: '1301', name: 'حساب‌های دریافتنی تجاری (نسیه مشتریان)', accountType: 'ASSET', normalBalance: 'DEBIT' },
    { code: '1305', name: 'مطالبات از مجری طرح کالابرگ', accountType: 'ASSET', normalBalance: 'DEBIT' },
    { code: '1401', name: 'موجودی کالای فروشگاه', accountType: 'ASSET', normalBalance: 'DEBIT' },
    { code: '2101', name: 'حساب‌های پرداختنی تأمین‌کنندگان', accountType: 'LIABILITY', normalBalance: 'CREDIT' },
    { code: '4101', name: 'درآمد فروش کالا', accountType: 'REVENUE', normalBalance: 'CREDIT' },
    { code: '4102', name: 'برگشت از فروش و تخفیفات', accountType: 'REVENUE', normalBalance: 'DEBIT' },
    { code: '5101', name: 'بهای تمام‌شده کالای فروش‌رفته (COGS)', accountType: 'EXPENSE', normalBalance: 'DEBIT' },
  ];

  for (const acc of chartOfAccounts) {
    await prisma.account.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: acc.code } },
      update: {},
      create: {
        tenantId: tenant.id,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        normalBalance: acc.normalBalance,
        isPostable: true,
      },
    });
  }

  console.log('DAVIYA MARKET initial seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
