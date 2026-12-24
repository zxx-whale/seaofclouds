import { create } from 'zustand';
import {
  getModelPrices,
  getUsageSummary,
  queryBalance,
  saveModelPrices,
  type BalanceQueryResult,
  type ModelPriceDto,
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

  prices: ModelPriceDto[];
  pricesLoading: boolean;
  pricesError: unknown;
  loadPrices: () => Promise<void>;
  savePrices: (prices: ModelPriceDto[]) => Promise<ModelPriceDto[]>;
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

  prices: [],
  pricesLoading: false,
  pricesError: null,

  loadPrices: async () => {
    set({ pricesLoading: true, pricesError: null });
    try {
      const prices = await getModelPrices();
      set({ prices, pricesLoading: false, pricesError: null });
    } catch (err) {
      set({ pricesLoading: false, pricesError: err });
    }
  },

  savePrices: async (next) => {
    const saved = await saveModelPrices(next);
    set({ prices: saved, pricesError: null });
    return saved;
  },
}));
