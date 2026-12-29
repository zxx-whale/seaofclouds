DROP TABLE IF EXISTS kb_entries;      -- v1 全文索引，本轮作废
DROP TABLE IF EXISTS kb_sources;      -- v1 三源表；provider_secrets 的 kb: 行随 FK 级联清除

CREATE TABLE IF NOT EXISTS kb_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,                                    -- realpath
  kind TEXT NOT NULL DEFAULT 'dir' CHECK(kind IN ('dir','bundled')),
  enabled INTEGER NOT NULL DEFAULT 1,
  doc_count INTEGER NOT NULL DEFAULT 0,
  section_count INTEGER NOT NULL DEFAULT 0,
  last_scan_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'unknown' CHECK(last_status IN ('unknown','ok','error')),
  last_error TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_sources_path ON kb_sources(path) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS kb_docs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES kb_sources(id) ON DELETE CASCADE,
  path TEXT NOT NULL,           -- 相对 source 根
  title TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  mtime TEXT,
  hash TEXT NOT NULL DEFAULT '',
  missing INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_docs_uniq ON kb_docs(source_id, path) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS kb_sections (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES kb_docs(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,     -- 0 = 文档 H1 前的引言段
  heading TEXT NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_sections_uniq ON kb_sections(doc_id, ordinal);
