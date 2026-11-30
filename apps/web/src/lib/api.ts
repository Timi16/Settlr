import useSWR, { mutate, useSWRConfig, type SWRConfiguration } from 'swr';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export async function call<T>(path: string, body?: object, options: { method?: 'PATCH'; key?: string } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? (body ? 'POST' : 'GET'),
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(options.key ? { 'idempotency-key': options.key } : {}) },
      body: body && JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'offline', 'We could not reach Settlr. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error?.code ?? data?.code ?? 'internal', data?.error?.message ?? data?.message ?? 'Something went wrong on our side. Try again.');
  }
  return data as T;
}

const LIVE: SWRConfiguration = {
  refreshWhenHidden: false,
  // A steady retry. The default backs off to minutes, which is no use at a counter.
  onErrorRetry: (error: { status?: number }, _key, _config, revalidate, { retryCount }) => {
    if ([401, 404, 422].includes(error.status ?? 0)) return;
    setTimeout(() => revalidate({ retryCount }), 5000);
  },
};

/** Live data. How often it refreshes is set once, by the dashboard shell, so people can pause it. */
export function useLive<T>(path: string | null, { every, ...options }: SWRConfiguration & { every?: number } = {}) {
  const base = useSWRConfig().refreshInterval;
  return useSWR<T, ApiError>(path, (p: string) => call<T>(p), { ...LIVE, ...(every !== undefined ? { refreshInterval: base === 0 ? 0 : every } : {}), ...options });
}

/** Health answers 503 with a body when something is wrong, so the body is read either way. */
export function useHealth(enabled: boolean) {
  return useSWR<Health>(enabled ? 'health' : null, async () => {
    const body = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.json());
    if (typeof body?.ok !== 'boolean') throw new ApiError(0, 'health', 'No health answer.');
    return body;
  }, LIVE);
}

/** After any change, everything on screen is read again. Nothing is assumed. */
export const refreshAll = () => mutate(() => true);

export type OrderStatus = 'pending' | 'paid' | 'needs_review' | 'cancelled';
export type Outcome =
  | 'verified' | 'underpaid' | 'overpaid' | 'wrong_asset' | 'wrong_account' | 'duplicate_payment'
  | 'multiple_transfers' | 'order_cancelled' | 'unmatched' | 'unsupported_type' | 'failed';
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export type Order = {
  id: string; reference: string; label: string | null; status: OrderStatus; closedByMerchant: boolean; overdue: boolean; openExceptions: number; reasons: Outcome[]; accountLabel: string;
  accountId: string; receivingAddress: string; assetKey: string; expectedAmount: string; receivedAmount: string;
  dueAt: string | null; createdAt: string; cancelledAt: string | null; explorerUrl: string | null; payUrl: string;
};
export type Payment = {
  id: string; explorerUrl: string; type: string; successful: boolean; outcome: Outcome; matchMethod: 'exact' | 'normalized' | null;
  from: string | null; to: string; accountId: string; accountLabel: string; assetKey: string; receivedAmount: string; attemptedAmount: string; closedAt: string; memoType: string; memo: string | null;
  order: { id: string; label: string | null; accountLabel: string; reference: string; expectedAmount: string; expectedAsset: string; linkedBy: 'merchant' | 'reference' } | null;
  difference: string | null; dismissed: boolean; needsReview: boolean;
};
export type Decision = { action: string; note: string; actor: string; at: string };
export type OrderDetail = Order & { transactions: Payment[]; history: Decision[]; networkReset: boolean };
export type CheckResult = { name: string; result: 'pass' | 'fail' | 'not_applicable' };
export type PaymentDetail = Payment & { verifications: { outcome: Outcome; checks: CheckResult[]; evaluatedAt: string }[]; history: Decision[] };
export type Suggestion = { orderId: string; reference: string; label: string | null; assetKey: string; expectedAmount: string; reasons: string[] };
export type Account = { id: string; address: string; label: string; archived: boolean; networkReset: boolean; lastSyncedAt: string | null; syncProblem: boolean; unreadableRecords: number; createdAt: string };
export type AccountAsset = { assetKey: string; balance: string; canReceive: boolean; circleUsdc: boolean };
export type AssetReport = {
  assetKey: string; orders: { count: number; expected: string; outstanding: string; closedWithException: string };
  received: string; verified: string; failedCount: number;
  buckets: { outcome: Outcome; count: number; amount: string; dismissed: string }[];
  balances: { bucketsEqualReceived: boolean; verifiedEqualsPaidOrders: boolean };
};
export type Overview = {
  orders: { pending: number; paid: number; needsReview: number; closedWithException: number; cancelled: number; overdue: number };
  transactions: { unmatched: number; openExceptions: number; failed: number };
  unreadableRecords: number;
  sync: { activeAccounts: number; lateAccounts: number; lastSyncedAt: string | null; networkReset: boolean };
  assets: AssetReport[];
};
export type Reconciliation = { assets: AssetReport[]; balanced: boolean };
export type Activity = { at: string; verified: number; review: number; failed: number }[];
export type Health = { ok: boolean; worker: boolean; networkReset: boolean; overdueAccounts: number };
export type Me = { id: string; businessName: string };
