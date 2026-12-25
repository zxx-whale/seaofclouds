import { create } from 'zustand';
import {
  getUsageSummary,
  queryBalance,
  type BalanceQueryResult,
  type UsageRangeDays,
  type UsageSummaryDto,
} from '../lib/ipc';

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
    set({ balanceLoading: true, balanceError: null });
    try {
      const balance = await queryBalance();
      set({ balance, balanceLoading: false, balanceError: null });
    } catch (err) {
      set({ balanceLoading: false, balanceError: err });
    }
  },
}));
