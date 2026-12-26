import { create } from 'zustand';
import {
  getUsageSummary,
  queryBalance,
  queryRelayUsage,
  type BalanceQueryResult,
  type RelayUsageDto,
  type UsageRangeDays,
  type UsageSummaryDto,
} from '../lib/ipc';

export interface RelayUsageEntry {
  loading: boolean;
  data?: RelayUsageDto;
  error?: boolean;
  fetchedAt?: number;
}

const RELAY_USAGE_TTL_MS = 5 * 60 * 1000;

export { isBalanceLow } from '../lib/billing';

interface BillingState {
  summary: UsageSummaryDto | null;
  summaryLoading: boolean;
  summaryError: unknown;
  days: UsageRangeDays;
  setDays: (days: UsageRangeDays) => void;
  loadSummary: (days?: UsageRangeDays) => Promise<void>;

  balance: BalanceQueryResult | null;
  balanceLoading: boolean;
  balanceError: unknown;
  refreshBalance: () => Promise<void>;

  relayUsage: Record<string, RelayUsageEntry>;
  loadRelayUsage: (providerId: string, force?: boolean) => Promise<void>;
}

let summaryRequestSeq = 0;

export const useBillingStore = create<BillingState>()((set, get) => ({
  summary: null,
  summaryLoading: false,
  summaryError: null,
  days: 7,

  setDays: (days) => set({ days }),

  loadSummary: async (daysArg) => {
    const target = daysArg ?? get().days;
    const seq = ++summaryRequestSeq;
    set({ summaryLoading: true, summaryError: null });
    try {
      const summary = await getUsageSummary(target);
      if (seq !== summaryRequestSeq) return;
      set({ summary, summaryLoading: false, summaryError: null });
    } catch (err) {
      if (seq !== summaryRequestSeq) return;
      set({ summaryLoading: false, summaryError: err });
    }
  },

  balance: null,
  balanceLoading: false,
  balanceError: null,

  refreshBalance: async () => {
    if (get().balanceLoading) return;
    set({ balanceLoading: true, balanceError: null, relayUsage: {} });
    try {
      const balance = await queryBalance();
      set({ balance, balanceLoading: false, balanceError: null });
    } catch (err) {
      set({ balanceLoading: false, balanceError: err });
    }
  },

  relayUsage: {},

  loadRelayUsage: async (providerId, force = false) => {
    const existing = get().relayUsage[providerId];
    const now = Date.now();
    if (!force) {
      if (existing?.loading) return;
      if (
        existing?.data &&
        existing.fetchedAt !== undefined &&
        now - existing.fetchedAt < RELAY_USAGE_TTL_MS
      ) {
        return;
      }
    }
    set((state) => ({
      relayUsage: {
        ...state.relayUsage,
        [providerId]: { ...state.relayUsage[providerId], loading: true, error: false },
      },
    }));
    try {
      const data = await queryRelayUsage(providerId, 7);
      set((state) => ({
        relayUsage: {
          ...state.relayUsage,
          [providerId]: {
            loading: false,
            data,
            error: false,
            fetchedAt: Date.now(),
          },
        },
      }));
    } catch {
      set((state) => ({
        relayUsage: {
          ...state.relayUsage,
          [providerId]: {
            ...state.relayUsage[providerId],
            loading: false,
            error: true,
          },
        },
      }));
    }
  },
}));
