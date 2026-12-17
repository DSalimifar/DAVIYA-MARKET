import { Prisma } from '@prisma/client';

/**
 * Atomically increments a per-store sequence and returns the new value.
 * Inside a Serializable transaction concurrent callers are retried by runSerializable,
 * so two invoices can never receive the same number.
 */
export async function nextSequence(
  tx: Prisma.TransactionClient,
  tenantId: string,
  storeId: string,
  key: string,
): Promise<number> {
  const counter = await tx.counter.upsert({
    where: { tenantId_storeId_key: { tenantId, storeId, key } },
    create: { tenantId, storeId, key, value: 1 },
    update: { value: { increment: 1 } },
    select: { value: true },
  });
  return counter.value;
}

/** UTC date stamp, e.g. 20261217. Used only for readable document numbers. */
export function todayStamp(date = new Date()): string {
  return date.toISOString().slice(0, 10).replaceAll('-', '');
}

export async function nextDocumentNo(
  tx: Prisma.TransactionClient,
  tenantId: string,
  storeId: string,
  prefix: string,
  date = new Date(),
): Promise<{ no: string; key: string }> {
  const key = `${prefix}:${todayStamp(date)}`;
  const value = await nextSequence(tx, tenantId, storeId, key);
  return { no: `${prefix}-${todayStamp(date)}-${String(value).padStart(5, '0')}`, key };
}
