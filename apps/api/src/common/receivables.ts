import type { Prisma } from '@prisma/client';

/**
 * Outstanding balance of a credit sale:
 *   total − cash collections (settledMinor) − returns applied to the receivable − cheques still pending.
 * Sale returns and cheques must be included in the query.
 */
export function saleOutstanding(sale: {
  totalMinor: bigint;
  settledMinor: bigint;
  returns: Array<{ receivableReducedMinor: bigint }>;
  cheques: Array<{ amountMinor: bigint; status: string }>;
}): bigint {
  const reduced = sale.returns.reduce((sum, r) => sum + r.receivableReducedMinor, 0n);
  const pendingCheques = sale.cheques.reduce((sum, c) => (c.status === 'PENDING' ? sum + c.amountMinor : sum), 0n);
  const outstanding = sale.totalMinor - sale.settledMinor - reduced - pendingCheques;
  return outstanding > 0n ? outstanding : 0n;
}

/** Standard include needed to compute a sale's outstanding balance. */
export const SALE_BALANCE_INCLUDE = {
  returns: { select: { receivableReducedMinor: true } },
  cheques: { select: { amountMinor: true, status: true } },
} satisfies Prisma.SaleInclude;

/** Total outstanding credit of one customer inside a transaction (cash + pending cheques + returns applied). */
export async function customerCreditUsage(
  db: Prisma.TransactionClient,
  tenantId: string,
  storeId: string,
  customerId: string,
): Promise<bigint> {
  const sales = await db.sale.findMany({
    where: { tenantId, storeId, customerId, paymentMethod: 'CREDIT' },
    select: { totalMinor: true, settledMinor: true, returns: { select: { receivableReducedMinor: true } }, cheques: { select: { amountMinor: true, status: true } } },
  });
  return sales.reduce((sum, sale) => sum + saleOutstanding(sale), 0n);
}
