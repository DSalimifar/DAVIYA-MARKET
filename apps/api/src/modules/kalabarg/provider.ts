/**
 * Kalabarg (electronic benefit) provider contract.
 *
 * No live provider ships with this repository: connecting to the real Kalabarg network requires
 * a merchant/acquirer contract and official API documentation. Any implementation MUST report
 * `productionReady: false` until it has been certified by the provider.
 */
export type BenefitState = 'CONFIRMED' | 'DECLINED' | 'UNKNOWN';

export interface BenefitItem {
  externalProductCode: string;
  quantity: string;
  amountMinor: string;
}

export interface BenefitRequest {
  tenantId: string;
  storeId: string;
  terminalId: string;
  saleId: string;
  idempotencyKey: string;
  amountMinor: string;
  /** Customer's Kalabarg identifier (national code / benefit card number), entered by the cashier. */
  customerCode: string;
  eligibleItems: BenefitItem[];
}

export interface BenefitResponse {
  state: BenefitState;
  providerTransactionId?: string;
  responseCode: string;
  messageFa: string;
}

export interface BenefitProvider {
  readonly providerCode: string;
  readonly productionReady: boolean;
  authorize(request: BenefitRequest): Promise<BenefitResponse>;
  inquire(idempotencyKey: string): Promise<BenefitResponse>;
  reverse(providerTransactionId: string, idempotencyKey: string, amountMinor: string): Promise<BenefitResponse>;
}
