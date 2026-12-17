export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'CASHIER' | 'ACCOUNTANT';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  tenantId: string;
  storeId: string | null;
}

export interface PageProps {
  user: User;
  onChanged: () => void;
  notify: (message: string) => void;
  refreshToken: number;
}

export interface Product {
  id: string;
  name: string;
  barcode: string;
  unit: string;
  priceMinor: string;
  costMinor: string;
  stockQty: string;
  minStock: string;
  kalabargEligible: boolean;
}

export interface Summary {
  productCount: number;
  salesCount: number;
  lowStockCount: number;
  todaySalesMinor: string;
  cashMinor: string;
  bankMinor: string;
  kalabargReceivableMinor: string;
  inventoryValueMinor: string;
}

export type PaymentMethodValue = 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';
export type PurchasePaymentValue = 'CASH' | 'BANK' | 'CREDIT';

export interface SaleItem {
  id: string;
  productId: string;
  name: string;
  qty: string;
  unitPriceMinor: string;
  lineTotalMinor: string;
  returnedQty: string;
  refundableQty: string;
}

export interface SaleReturnInfo {
  id: string;
  returnNo: string;
  totalMinor: string;
  cogsMinor: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  creditLimitMinor: string;
  isActive: boolean;
  outstandingMinor: string;
  pendingChequesMinor: string;
  overdueChequesCount: number;
}

export type ChequeStatusValue = 'PENDING' | 'CLEARED' | 'BOUNCED';

export interface Cheque {
  id: string;
  chequeNo: string;
  bankName: string | null;
  amountMinor: string;
  dueDate: string;
  status: ChequeStatusValue;
  overdue: boolean;
  customerId: string;
  customerName: string;
  saleId: string | null;
  saleReceiptNo: string | null;
  createdAt: string;
}

export interface CustomerStatement {
  customer: { id: string; name: string; phone: string | null; creditLimitMinor: string; isActive: boolean };
  period: { from: string | null; to: string | null };
  overall: { outstandingMinor: string; pendingChequesMinor: string; overdueChequesCount: number };
  totals: { salesMinor: string; returnsMinor: string; cashCollectedMinor: string; chequesMinor: string };
  sales: Array<{
    id: string;
    receiptNo: string;
    createdAt: string;
    status: string;
    totalMinor: string;
    cashCollectedMinor: string;
    returnedMinor: string;
    pendingChequesMinor: string;
    outstandingMinor: string;
  }>;
  collections: Array<{ id: string; entryNo: string; amountMinor: string; receivedTo: 'CASH' | 'BANK'; createdAt: string; saleReceiptNo: string | null }>;
  cheques: Array<{
    id: string;
    chequeNo: string;
    bankName: string | null;
    amountMinor: string;
    dueDate: string;
    status: ChequeStatusValue;
    overdue: boolean;
    saleReceiptNo: string | null;
    createdAt: string;
  }>;
}

export interface Sale {
  id: string;
  receiptNo: string;
  totalMinor: string;
  settledMinor: string;
  pendingChequesMinor: string;
  receivableRemainingMinor: string;
  status: string;
  paymentMethod: string;
  customerId: string | null;
  customerName: string | null;
  kalabargTxnId: string | null;
  createdAt: string;
  items: SaleItem[];
  returns: SaleReturnInfo[];
}

export interface Purchase {
  id: string;
  purchaseNo: string;
  supplierName: string | null;
  totalMinor: string;
  paidMinor: string;
  paymentMethod: string;
  createdAt: string;
  items: Array<{ id: string; productId: string; name: string; qty: string; unitCostMinor: string; lineTotalMinor: string }>;
}

export interface Expense {
  id: string;
  expenseNo: string;
  title: string;
  amountMinor: string;
  paidFrom: 'CASH' | 'BANK';
  createdAt: string;
}

export interface TrialBalance {
  from: string | null;
  to: string | null;
  balanced: boolean;
  totalDebitMinor: string;
  totalCreditMinor: string;
  rows: Array<{ code: string; name: string; debitMinor: string; creditMinor: string; balanceMinor: string }>;
}

export interface ProfitLoss {
  from: string | null;
  to: string | null;
  revenueMinor: string;
  salesReturnMinor: string;
  cogsMinor: string;
  operatingExpensesMinor: string;
  grossProfitMinor: string;
  netProfitMinor: string;
  rows: Array<{ code: string; name: string; amountMinor: string }>;
}

export interface KalabargStatus {
  configured: boolean;
  providerCode: string | null;
  mode: 'disabled' | 'mock' | 'live';
  productionReady: boolean;
  message: string;
}
