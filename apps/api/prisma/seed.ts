import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/** Chart of accounts used by every posting routine. Codes are referenced in code, so keep them stable. */
export const CHART_OF_ACCOUNTS: Array<[code: string, name: string]> = [
  ['1001', 'صندوق'],
  ['1101', 'بانک و کارت‌خوان'],
  ['1151', 'چک‌های دریافتنی'],
  ['1201', 'حساب دریافتنی مشتریان'],
  ['1202', 'حساب دریافتنی کالابرگ'],
  ['1301', 'موجودی کالا'],
  ['2101', 'حساب پرداختنی تأمین‌کنندگان'],
  ['3101', 'سرمایه و موجودی اولیه'],
  ['4001', 'فروش کالا'],
  ['4101', 'برگشت از فروش'],
  ['5001', 'بهای تمام‌شده کالای فروش‌رفته'],
  ['6101', 'هزینه‌های عملیاتی'],
];

async function main() {
  const tenant = await prisma.tenant.upsert({
    where: { id: 'daviya-demo-tenant' },
    update: {},
    create: { id: 'daviya-demo-tenant', name: 'فروشگاه آزمایشی داویا' },
  });
  const store = await prisma.store.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'MAIN' } },
    update: {},
    create: { tenantId: tenant.id, name: 'شعبه اصلی', code: 'MAIN' },
  });
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@daviya.local').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      tenantId: tenant.id,
      storeId: store.id,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      fullName: 'مدیر سیستم',
      role: Role.OWNER,
    },
  });
  for (const [code, name] of CHART_OF_ACCOUNTS) {
    await prisma.account.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code } },
      update: { name },
      create: { tenantId: tenant.id, code, name },
    });
  }
  console.log(`Seed complete. Tenant=${tenant.id} Store=${store.code} Admin=${email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
