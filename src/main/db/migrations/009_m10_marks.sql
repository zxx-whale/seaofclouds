CREATE TABLE IF NOT EXISTS kb_marks (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES kb_docs(id) ON DELETE CASCADE,
  section_id TEXT,
  line INTEGER NOT NULL,                      -- 命中所在行（1-based）
  quote TEXT NOT NULL,                        -- 选中的原文片段（重定位主键）
  prefix TEXT NOT NULL DEFAULT '',            -- 前 32 字上下文，消歧
  style TEXT NOT NULL CHECK(style IN ('highlight','bold','underline')),
  color TEXT NOT NULL DEFAULT 'yellow' CHECK(color IN ('red','orange','yellow')),
  note TEXT NOT NULL DEFAULT '',
  stale INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_marks_anchor ON kb_marks(doc_id, line, quote, style, color);
CREATE INDEX IF NOT EXISTS idx_kb_marks_doc ON kb_marks(doc_id, line);
