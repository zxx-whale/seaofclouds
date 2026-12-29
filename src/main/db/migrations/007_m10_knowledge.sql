CREATE TABLE IF NOT EXISTS kb_sources (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('local','obsidian-vault','llm-wiki')),
  name TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',              -- obsidian-vault: vault 根；local: 应用数据目录
  base_url TEXT NOT NULL DEFAULT '',          -- llm-wiki: http://127.0.0.1:19828
  project_id TEXT NOT NULL DEFAULT 'current', -- llm-wiki: /projects/{projectId}
  token_ref TEXT NOT NULL DEFAULT '',         -- llm-wiki: provider_secrets 的 key，不存明文
  enabled INTEGER NOT NULL DEFAULT 1,
  entry_count INTEGER NOT NULL DEFAULT 0,
  last_scan_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'unknown' CHECK(last_status IN ('unknown','ok','offline','error')),
  last_error TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_sources_uniq
  ON kb_sources(type, path, base_url, project_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS kb_entries (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES kb_sources(id) ON DELETE CASCADE,
  path TEXT NOT NULL,                         -- 相对源根：001_开发社区/2026-08/xxx.md ｜ wiki/xx.md ｜ <id>.md
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',          -- 源内首段分类：顶级目录名 ｜ 'wiki' ｜ 'local'
  body TEXT NOT NULL DEFAULT '',              -- 正文快照（搜索与预览用；local 条目即真身镜像）
  size INTEGER NOT NULL DEFAULT 0,
  mtime TEXT,
  hash TEXT NOT NULL DEFAULT '',              -- sha256(归一化正文)
  truncated INTEGER NOT NULL DEFAULT 0,       -- 1 = 超上限只存前段
  readonly INTEGER NOT NULL DEFAULT 0,        -- 1 = 外部源条目
  tags TEXT NOT NULL DEFAULT '',              -- 应用内自有标签，逗号分隔，不写回原文件
  missing INTEGER NOT NULL DEFAULT 0,         -- 1 = 扫描时源文件已不存在（仍可查看快照）
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_entries_uniq
  ON kb_entries(source_id, path) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_kb_entries_src_cat ON kb_entries(source_id, category);

-- 旧外键只能指向 providers，按键前缀分开约束可避免为知识源伪造模型提供商。
CREATE TABLE provider_secrets_m10 (
  provider_id TEXT PRIMARY KEY,
  ciphertext TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  provider_ref TEXT GENERATED ALWAYS AS (CASE WHEN substr(provider_id,1,3) <> 'kb:' THEN provider_id END)
    REFERENCES providers(id) ON DELETE CASCADE,
  source_ref TEXT GENERATED ALWAYS AS (CASE WHEN substr(provider_id,1,3) = 'kb:' THEN substr(provider_id,4) END)
    REFERENCES kb_sources(id) ON DELETE CASCADE
);
INSERT INTO provider_secrets_m10(provider_id,ciphertext,updated_at)
  SELECT provider_id,ciphertext,updated_at FROM provider_secrets;
DROP TABLE provider_secrets;
ALTER TABLE provider_secrets_m10 RENAME TO provider_secrets;
