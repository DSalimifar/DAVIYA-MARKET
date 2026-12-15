/**
 * DAVIYA MARKET - Kalabarg / Benefit Integration Contract
 * Implements KALABARG_INTEGRATION.md & ADR-004:
 * - Business logic is strictly decoupled from external API specifics.
 * - 'UNKNOWN' responses (e.g., network timeout) are NEVER treated as confirmed or declined.
 */

export type BenefitTransactionState =
  | 'CREATED'
  | 'SUBMITTED'
  | 'CONFIRMED'
  | 'DECLINED'
  | 'UNKNOWN'
  | 'MANUAL_REVIEW'
  | 'REVERSAL_PENDING'
  | 'REVERSED';

export interface BenefitPaymentRequest {
  tenantId: string;
  storeId: string;
  terminalId: string;
  saleId: string;
  idempotencyKey: string;
  amountMinor: bigint;
  currency: 'IRR';
  eligibleItems: Array<{
    productId: string;
    externalProductCode: string;
    qtyScaled: bigint;
    qtyScale: number;
    amountMinor: bigint;
  }>;
}

export interface BenefitProviderResponse {
  state: Extract<BenefitTransactionState, 'CONFIRMED' | 'DECLINED' | 'UNKNOWN'>;
  providerTransactionId?: string;
  responseCode: string;
  messageFa: string;
  confirmedAt?: Date;
}

export interface BenefitProvider {
  readonly providerCode: string;
  readonly isProductionReady: boolean;

  /**
   * Submits a payment authorization request to the official provider.
   * Must handle timeouts by returning state: 'UNKNOWN' rather than throwing blindly.
   */
  requestPayment(req: BenefitPaymentRequest): Promise<BenefitProviderResponse>;

  /**
   * Queries the definitive status of a previously 'UNKNOWN' transaction.
   */
  inquireTransaction(idempotencyKey: string, providerTransactionId?: string): Promise<BenefitProviderResponse>;

  /**
   * Reverses a previously CONFIRMED transaction linked to a sale return or void.
   */
  reverseTransaction(
    originalProviderTransactionId: string,
    idempotencyKey: string,
    amountMinor: bigint
  ): Promise<BenefitProviderResponse>;
}
