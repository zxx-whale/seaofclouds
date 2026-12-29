import { create } from 'zustand';
import { unwrapResult, type ApiResult } from '../lib/ipc';
import {
  buildMarkdownExport,
  type KbDocDetail,
  type KbDocDto,
  type KbDocListResult,
  type KbEvent,
  type KbFindEvent,
  type KbMarkDto,
  type KbMarkInput,
  type KbMarkPatch,
  type KbMarksExport,
  type KbScanResult,
  type KbSearchResult,
  type KbSectionHit,
  type KbSourceDto,
  type KbSourceInput,
} from '../lib/knowledge';

// preload 侧知识库桥：api.knowledge.{sources, docs, search, getDoc, openReader, openDir, openLink, find, findStop, marks, onUpdated, onFind}。
// 本地声明形状，避免与并行落地的 shared/api.d.ts 耦合。
interface KnowledgeBridge {
  sources: {
    list(): Promise<ApiResult<KbSourceDto[]>>;
    add(input: KbSourceInput): Promise<ApiResult<KbSourceDto>>;
    update(id: string, patch: { name?: string; enabled?: boolean }): Promise<ApiResult<KbSourceDto>>;
    remove(id: string): Promise<ApiResult<{ id: string }>>;
    scan(id: string): Promise<ApiResult<KbScanResult>>;
  };
  docs: {
    list(query: {
      sourceId?: string;
      query?: string;
      limit?: number;
      offset?: number;
    }): Promise<ApiResult<KbDocListResult>>;
  };
  search(query: {
    sourceId?: string;
    query: string;
    limit?: number;
  }): Promise<ApiResult<KbSearchResult>>;
  getDoc(docId: string): Promise<ApiResult<KbDocDetail>>;
  openReader(docId: string, sectionId?: string): Promise<ApiResult<{ windowId: number }>>;
  openDir(id?: string): Promise<ApiResult<{ opened: true }>>;
  openLink(href: string): Promise<ApiResult<{ opened: boolean }>>;
  find(input: { text: string; forward?: boolean; findNext?: boolean }): Promise<ApiResult<{ ok: true }>>;
  findStop(): Promise<ApiResult<{ ok: true }>>;
  marks?: {
    list(docId: string): Promise<ApiResult<KbMarkDto[]>>;
    save(input: KbMarkInput): Promise<ApiResult<KbMarkDto>>;
    remove(id: string): Promise<ApiResult<{ id: string }>>;
    export(input?: { docId?: string }): Promise<ApiResult<KbMarksExport>>;
  };
  onUpdated?(cb: (event: KbEvent) => void): () => void;
  onFind?(cb: (event: KbFindEvent) => void): () => void;
}

type KnowledgeWindowApi = {
  knowledge?: KnowledgeBridge;
  onKnowledgeUpdated?: (cb: (event: KbEvent) => void) => () => void;
};

function getBridge(): KnowledgeBridge {
  const api = (window as unknown as { api?: KnowledgeWindowApi }).api;
  const knowledge = api?.knowledge;
  if (!knowledge) throw new Error('window.api.knowledge is not available');
  return knowledge;
}

interface KnowledgeState {
  sources: KbSourceDto[];
  docs: KbDocDto[];
  hits: KbSectionHit[];
  total: number;
  doc: KbDocDetail | null;
  marks: KbMarkDto[];
  query: string;
  sourceFilter: string;
  loading: boolean;
  listLoading: boolean;
  docLoading: boolean;
  scanning: boolean;
  error: unknown;
  refresh: () => Promise<void>;
  setQuery: (query: string) => void;
  setSourceFilter: (sourceId: string) => Promise<void>;
  search: (query?: string) => Promise<void>;
  scan: (sourceId?: string) => Promise<KbScanResult>;
  addSource: (input: KbSourceInput) => Promise<KbSourceDto>;
  removeSource: (id: string) => Promise<void>;
  getDoc: (docId: string) => Promise<KbDocDetail>;
  refreshMarks: (docId: string) => Promise<KbMarkDto[]>;
  addMark: (input: KbMarkInput) => Promise<KbMarkDto>;
  updateMark: (id: string, patch: KbMarkPatch) => Promise<KbMarkDto>;
  removeMark: (id: string) => Promise<void>;
  exportMarks: (input?: { docId?: string }) => Promise<KbMarksExport>;
  openReader: (docId: string, sectionId?: string) => Promise<void>;
  openDir: (sourceId?: string) => Promise<void>;
  openLink: (href: string) => Promise<void>;
  find: (text: string, forward?: boolean, findNext?: boolean) => Promise<void>;
  findStop: () => Promise<void>;
  onFind: (cb: (payload: KbFindEvent) => void) => () => void;
  subscribe: () => () => void;
}

export const useKnowledgeStore = create<KnowledgeState>()((set, get) => {
  // 请求序号用于丢弃过期响应；搜索去抖 250ms。
  let listSeq = 0;
  let docSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
  };

  const loadList = async (): Promise<void> => {
    const seq = ++listSeq;
    const keyword = get().query.trim();
    const sourceId = get().sourceFilter || undefined;
    set({ listLoading: true });
    try {
      if (keyword) {
        const result = await unwrapResult(
          await getBridge().search({ sourceId, query: keyword, limit: 200 }),
        );
        if (seq !== listSeq) return;
        set({ hits: result.items, total: result.total, listLoading: false, error: null });
      } else {
        const result = await unwrapResult(
          await getBridge().docs.list({ sourceId, limit: 500 }),
        );
        if (seq !== listSeq) return;
        set({
          docs: result.items,
          hits: [],
          total: result.total,
          listLoading: false,
          error: null,
        });
      }
    } catch (err) {
      if (seq === listSeq) set({ listLoading: false, error: err });
      throw err;
    }
  };

  return {
    sources: [],
    docs: [],
    hits: [],
    total: 0,
    doc: null,
    marks: [],
    query: '',
    sourceFilter: '',
    loading: false,
    listLoading: false,
    docLoading: false,
    scanning: false,
    error: null,

    refresh: async () => {
      clearTimer();
      set({ loading: true, error: null });
      try {
        const sources = await unwrapResult(await getBridge().sources.list());
        const currentFilter = get().sourceFilter;
        const sourceFilter =
          currentFilter && sources.some((source) => source.id === currentFilter)
            ? currentFilter
            : '';
        set({ sources, sourceFilter });
        await loadList();
        set({ loading: false, error: null });
      } catch (err) {
        set({ loading: false, error: err });
        throw err;
      }
    },

    setQuery: (query) => {
      set({ query });
      clearTimer();
      searchTimer = setTimeout(() => {
        searchTimer = null;
        void get()
          .search()
          .catch(() => {});
      }, 250);
    },

    setSourceFilter: async (sourceId) => {
      clearTimer();
      set({ sourceFilter: sourceId });
      await loadList();
    },

    search: async (query) => {
      clearTimer();
      if (query !== undefined) set({ query });
      await loadList();
    },

    scan: async (sourceId) => {
      set({ scanning: true, error: null });
      try {
        const bridge = getBridge();
        const ids = sourceId ? [sourceId] : get().sources.map((source) => source.id);
        const summary: KbScanResult = { added: 0, updated: 0, removed: 0, unchanged: 0, sections: 0 };
        for (const id of ids) {
          const result = await unwrapResult(await bridge.sources.scan(id));
          summary.added += result.added;
          summary.updated += result.updated;
          summary.removed += result.removed;
          summary.unchanged += result.unchanged;
          summary.sections += result.sections;
        }
        await get().refresh();
        set({ scanning: false, error: null });
        return summary;
      } catch (err) {
        try {
          await get().refresh();
        } catch {
          // refresh 失败不覆盖原始扫描错误
        }
        set({ scanning: false, error: err });
        throw err;
      }
    },

    addSource: async (input) => {
      set({ error: null });
      try {
        const saved = await unwrapResult(await getBridge().sources.add(input));
        await get().refresh();
        return saved;
      } catch (err) {
        set({ error: err });
        throw err;
      }
    },

    removeSource: async (id) => {
      set({ error: null });
      try {
        await unwrapResult(await getBridge().sources.remove(id));
        if (get().sourceFilter === id) set({ sourceFilter: '' });
        await get().refresh();
      } catch (err) {
        set({ error: err });
        throw err;
      }
    },

    getDoc: async (docId) => {
      const seq = ++docSeq;
      set({ docLoading: true, error: null, doc: null, marks: [] });
      try {
        const doc = await unwrapResult(await getBridge().getDoc(docId));
        if (seq === docSeq) {
          const marks = [...(doc.marks ?? [])].sort((a, b) => a.line - b.line);
          set({ doc, marks, docLoading: false });
        }
        return doc;
      } catch (err) {
        if (seq === docSeq) set({ doc: null, marks: [], docLoading: false, error: err });
        throw err;
      }
    },

    refreshMarks: async (docId) => {
      const marksApi = getBridge().marks;
      if (!marksApi) return [];
      const list = await unwrapResult(await marksApi.list(docId));
      const sorted = [...list].sort((a, b) => a.line - b.line);
      set((state) => (state.doc && state.doc.id !== docId ? {} : { marks: sorted }));
      return sorted;
    },

    addMark: async (input) => {
      const marksApi = getBridge().marks;
      if (!marksApi) throw new Error('window.api.knowledge.marks is not available');
      const saved = await unwrapResult(await marksApi.save(input));
      set((state) => {
        const exists = state.marks.some((mark) => mark.id === saved.id);
        const next = exists
          ? state.marks.map((mark) => (mark.id === saved.id ? saved : mark))
          : [...state.marks, saved];
        next.sort((a, b) => a.line - b.line);
        return { marks: next, error: null };
      });
      return saved;
    },

    updateMark: async (id, patch) => {
      const marksApi = getBridge().marks;
      if (!marksApi) throw new Error('window.api.knowledge.marks is not available');
      const existing = get().marks.find((mark) => mark.id === id);
      if (!existing) throw new Error(`mark ${id} not found`);
      const saved = await unwrapResult(
        await marksApi.save({
          id,
          docId: existing.docId,
          quote: existing.quote,
          prefix: existing.prefix,
          line: existing.line,
          style: patch.style ?? existing.style,
          color: patch.color ?? existing.color,
          note: patch.note ?? existing.note,
        }),
      );
      set((state) => ({
        marks: state.marks.map((mark) => (mark.id === id ? saved : mark)),
        error: null,
      }));
      return saved;
    },

    removeMark: async (id) => {
      const marksApi = getBridge().marks;
      if (!marksApi) throw new Error('window.api.knowledge.marks is not available');
      await unwrapResult(await marksApi.remove(id));
      set((state) => ({
        marks: state.marks.filter((mark) => mark.id !== id),
        error: null,
      }));
    },

    exportMarks: async (input = {}) => {
      const marksApi = getBridge().marks;
      if (marksApi && typeof marksApi.export === 'function') {
        return unwrapResult(await marksApi.export(input));
      }
      // 主进程导出通道缺失时退回界面侧纯函数兜底。
      const marks = get().marks;
      return { markdown: buildMarkdownExport(marks, get().doc), count: marks.length };
    },

    openReader: async (docId, sectionId) => {
      set({ error: null });
      try {
        await unwrapResult(await getBridge().openReader(docId, sectionId));
      } catch (err) {
        set({ error: err });
        throw err;
      }
    },

    openDir: async (sourceId) => {
      set({ error: null });
      try {
        await unwrapResult(await getBridge().openDir(sourceId));
      } catch (err) {
        set({ error: err });
        throw err;
      }
    },

    openLink: async (href) => {
      try {
        await unwrapResult(await getBridge().openLink(href));
      } catch {
        // 外链打开失败不打断阅读
      }
    },

    find: async (text, forward = true, findNext = false) => {
      if (!text.trim()) return;
      await unwrapResult(await getBridge().find({ text, forward, findNext }));
    },

    findStop: async () => {
      try {
        await unwrapResult(await getBridge().findStop());
      } catch {
        // 关闭查找条时忽略停止失败
      }
    },

    onFind: (cb) => {
      try {
        const listener = getBridge().onFind;
        return typeof listener === 'function' ? listener(cb) : () => {};
      } catch {
        return () => {};
      }
    },

    subscribe: () => {
      const api = (window as unknown as { api?: KnowledgeWindowApi }).api;
      let listener: ((cb: (event: KbEvent) => void) => () => void) | undefined;
      try {
        listener = getBridge().onUpdated ?? api?.onKnowledgeUpdated;
      } catch {
        return () => {};
      }
      if (typeof listener !== 'function') return () => {};
      return listener((event) => {
        if (event?.scope === 'sources') {
          void get()
            .refresh()
            .catch(() => {});
          return;
        }
        void loadList().catch(() => {});
      });
    },
  };
});
