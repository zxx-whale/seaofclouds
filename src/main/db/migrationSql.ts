export const initialMigrationSql = "CREATE TABLE IF NOT EXISTS projects (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  path TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  tech_stack TEXT NOT NULL DEFAULT '',\n  default_agent_id TEXT,\n  ignore_dirs_json TEXT NOT NULL DEFAULT '[]',\n  deleted_at TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\nCREATE UNIQUE INDEX IF NOT EXISTS idx_projects_path_active ON projects(path) WHERE deleted_at IS NULL;\n\nCREATE TABLE IF NOT EXISTS agents (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  kind TEXT NOT NULL,\n  version TEXT,\n  executable_path TEXT NOT NULL,\n  capabilities_json TEXT NOT NULL DEFAULT '{}',\n  enabled INTEGER NOT NULL DEFAULT 1,\n  is_default INTEGER NOT NULL DEFAULT 0,\n  last_test_status TEXT,\n  last_test_error TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\nCREATE UNIQUE INDEX IF NOT EXISTS idx_agents_default ON agents(is_default) WHERE is_default = 1;\n\nCREATE TABLE IF NOT EXISTS providers (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  kind TEXT NOT NULL,\n  protocol TEXT NOT NULL,\n  base_url TEXT NOT NULL DEFAULT '',\n  model TEXT NOT NULL DEFAULT '',\n  enabled INTEGER NOT NULL DEFAULT 1,\n  env_map_json TEXT NOT NULL DEFAULT '{}',\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\n\nCREATE TABLE IF NOT EXISTS provider_secrets (\n  provider_id TEXT PRIMARY KEY REFERENCES providers(id) ON DELETE CASCADE,\n  ciphertext TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\n\nCREATE TABLE IF NOT EXISTS demands (\n  id TEXT PRIMARY KEY,\n  project_id TEXT,\n  project_name TEXT NOT NULL,\n  project_path TEXT NOT NULL,\n  agent_id TEXT,\n  agent_name TEXT NOT NULL,\n  title TEXT NOT NULL,\n  requirement TEXT NOT NULL,\n  status TEXT NOT NULL CHECK(status IN ('PENDING','PLAN_REVIEW','RUNNING','AWAITING_ACCEPTANCE','SUCCESS','FAILED','ABORTED')),\n  stage TEXT,\n  plan_reject_count INTEGER NOT NULL DEFAULT 0,\n  exec_retry_count INTEGER NOT NULL DEFAULT 0,\n  failure_kind TEXT,\n  failure_reason TEXT,\n  failure_step TEXT,\n  failed_at TEXT,\n  current_plan_id TEXT,\n  rolled_back_at TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL,\n  finished_at TEXT\n);\nCREATE INDEX IF NOT EXISTS idx_demands_status_created ON demands(status, created_at);\nCREATE INDEX IF NOT EXISTS idx_demands_project_status ON demands(project_id, status);\n\nCREATE TABLE IF NOT EXISTS plans (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,\n  version INTEGER NOT NULL,\n  reject_reason TEXT,\n  summary TEXT NOT NULL DEFAULT '',\n  content_md TEXT NOT NULL DEFAULT '',\n  steps_json TEXT NOT NULL DEFAULT '[]',\n  acceptance_json TEXT NOT NULL DEFAULT '[]',\n  risks_json TEXT NOT NULL DEFAULT '[]',\n  created_at TEXT NOT NULL,\n  UNIQUE(demand_id, version)\n);\n\nCREATE TABLE IF NOT EXISTS attempts (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,\n  plan_id TEXT REFERENCES plans(id),\n  kind TEXT NOT NULL CHECK(kind IN ('EXECUTE','VERIFY')),\n  attempt_no INTEGER NOT NULL,\n  status TEXT NOT NULL CHECK(status IN ('RUNNING','SUCCEEDED','FAILED','ABORTED')),\n  exit_code INTEGER,\n  error_message TEXT,\n  started_at TEXT NOT NULL,\n  ended_at TEXT,\n  duration_ms INTEGER,\n  git_branch_before TEXT,\n  git_head_before TEXT,\n  baseline_ref TEXT,\n  git_branch_after TEXT,\n  git_head_after TEXT,\n  log_path TEXT,\n  diff_path TEXT,\n  rollback_status TEXT,\n  token_input INTEGER,\n  token_output INTEGER,\n  token_cached INTEGER,\n  model TEXT,\n  UNIQUE(demand_id, attempt_no)\n);\nCREATE INDEX IF NOT EXISTS idx_attempts_demand_no ON attempts(demand_id, attempt_no);\n\nCREATE TABLE IF NOT EXISTS acceptance_reports (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,\n  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,\n  plan_id TEXT REFERENCES plans(id),\n  overall TEXT NOT NULL,\n  items_json TEXT NOT NULL DEFAULT '[]',\n  raw_text TEXT NOT NULL DEFAULT '',\n  created_at TEXT NOT NULL\n);\n\nCREATE TABLE IF NOT EXISTS file_changes (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,\n  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,\n  path TEXT NOT NULL,\n  change_type TEXT NOT NULL CHECK(change_type IN ('ADDED','MODIFIED','DELETED','RENAMED')),\n  old_path TEXT,\n  additions INTEGER NOT NULL DEFAULT 0,\n  deletions INTEGER NOT NULL DEFAULT 0,\n  is_binary INTEGER NOT NULL DEFAULT 0\n);\nCREATE INDEX IF NOT EXISTS idx_file_changes_attempt ON file_changes(attempt_id);\n\nCREATE TABLE IF NOT EXISTS permission_requests (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT REFERENCES demands(id) ON DELETE CASCADE,\n  attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE,\n  risk_type TEXT NOT NULL,\n  operation TEXT NOT NULL,\n  command TEXT NOT NULL DEFAULT '',\n  target_paths_json TEXT NOT NULL DEFAULT '[]',\n  agent_name TEXT NOT NULL DEFAULT '',\n  status TEXT NOT NULL CHECK(status IN ('PENDING','ALLOWED','DENIED','TIMEOUT')),\n  requested_at TEXT NOT NULL,\n  expires_at TEXT NOT NULL,\n  responded_at TEXT\n);\nCREATE INDEX IF NOT EXISTS idx_permission_requests_status ON permission_requests(status);\n\nCREATE TABLE IF NOT EXISTS usage_records (\n  id TEXT PRIMARY KEY,\n  demand_id TEXT REFERENCES demands(id) ON DELETE SET NULL,\n  attempt_id TEXT REFERENCES attempts(id) ON DELETE SET NULL,\n  agent_id TEXT,\n  provider_id TEXT,\n  model TEXT NOT NULL,\n  input_tokens INTEGER NOT NULL DEFAULT 0,\n  output_tokens INTEGER NOT NULL DEFAULT 0,\n  cached_tokens INTEGER NOT NULL DEFAULT 0,\n  amount REAL,\n  currency TEXT,\n  recorded_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS idx_usage_records_time_model ON usage_records(recorded_at, model);\n";
export const m7DemandOutputSql = "ALTER TABLE demands ADD COLUMN output_dir TEXT NOT NULL DEFAULT '';"
export const m3MigrationSql = `ALTER TABLE demands ADD COLUMN ui_locale TEXT NOT NULL DEFAULT 'zh-CN';
ALTER TABLE demands ADD COLUMN title_locale TEXT;
ALTER TABLE demands ADD COLUMN failure_code TEXT;
ALTER TABLE demands ADD COLUMN failure_detail TEXT;
UPDATE demands SET failure_code = 'LEGACY', failure_detail = failure_reason WHERE failure_reason IS NOT NULL;
ALTER TABLE plans ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh-CN';
ALTER TABLE attempts ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh-CN';
ALTER TABLE attempts ADD COLUMN error_code TEXT;
ALTER TABLE attempts ADD COLUMN error_detail TEXT;
ALTER TABLE acceptance_reports ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh-CN';
`
export const m4MigrationSql = `ALTER TABLE agents ADD COLUMN roles_json TEXT NOT NULL DEFAULT '[]';
UPDATE agents SET roles_json = CASE kind
  WHEN 'claude-code' THEN '["decide"]'
  WHEN 'hermes' THEN '["deploy","verify"]'
  ELSE '["execute"]'
END;
ALTER TABLE plans ADD COLUMN agent_id TEXT;
ALTER TABLE attempts ADD COLUMN agent_id TEXT;
ALTER TABLE demands ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'medium';
ALTER TABLE demands ADD COLUMN estimated_tokens INTEGER NOT NULL DEFAULT 0;
UPDATE providers SET protocol='openai-compatible' WHERE protocol='azure-openai';
`
export const m5MigrationSql = `CREATE TABLE scheduled_jobs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, project_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  requirement TEXT NOT NULL, rule_json TEXT NOT NULL, cron_expr TEXT NOT NULL,
  output_dir TEXT NOT NULL, output_locale TEXT NOT NULL DEFAULT 'zh-CN' CHECK(output_locale IN ('zh-CN','en-US')),
  enabled INTEGER NOT NULL DEFAULT 1, next_run_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE job_runs (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES scheduled_jobs(id) ON DELETE CASCADE,
  job_name TEXT NOT NULL, trigger TEXT NOT NULL CHECK(trigger IN ('SCHEDULE','MISSED')),
  status TEXT NOT NULL CHECK(status IN ('RUNNING','SUCCESS','FAILED','SKIPPED')),
  started_at TEXT NOT NULL, ended_at TEXT, duration_ms INTEGER, output_path TEXT,
  error_code TEXT, error_detail TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_job_runs_job ON job_runs(job_id, started_at DESC);
CREATE TABLE flow_templates (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL, agent_id TEXT NOT NULL, output_dir TEXT NOT NULL DEFAULT '',
  output_locale TEXT NOT NULL DEFAULT 'zh-CN' CHECK(output_locale IN ('zh-CN','en-US')),
  steps_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE flow_runs (
  id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES flow_templates(id) ON DELETE CASCADE,
  template_name TEXT NOT NULL, project_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  instruction TEXT NOT NULL DEFAULT '', output_dir TEXT NOT NULL,
  output_locale TEXT NOT NULL DEFAULT 'zh-CN' CHECK(output_locale IN ('zh-CN','en-US')),
  status TEXT NOT NULL CHECK(status IN ('RUNNING','WAITING_CONFIRM','SUCCESS','FAILED','REJECTED','ABORTED')),
  current_step_index INTEGER NOT NULL DEFAULT 0, output_path TEXT,
  error_code TEXT, error_detail TEXT, started_at TEXT NOT NULL, ended_at TEXT, duration_ms INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX idx_flow_runs_started ON flow_runs(started_at DESC);
CREATE TABLE flow_step_runs (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL, step_id TEXT NOT NULL, title TEXT NOT NULL, instruction TEXT NOT NULL,
  need_confirm INTEGER NOT NULL DEFAULT 0, confirmed INTEGER NOT NULL DEFAULT 0, attempt INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK(status IN ('PENDING','WAITING_CONFIRM','RUNNING','SUCCESS','FAILED','REJECTED','SKIPPED')),
  output_text TEXT NOT NULL DEFAULT '', output_path TEXT,
  error_code TEXT, error_detail TEXT, started_at TEXT, ended_at TEXT, duration_ms INTEGER, created_at TEXT NOT NULL,
  UNIQUE(run_id, step_index)
);
`
export const m6MigrationSql = `CREATE TABLE IF NOT EXISTS demand_attachments (
  id TEXT PRIMARY KEY,
  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_demand_attachments_demand ON demand_attachments(demand_id);
`
export const m10KnowledgeSql = `CREATE TABLE IF NOT EXISTS kb_sources (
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
`

export const m10KbV2Sql = `DROP TABLE IF EXISTS kb_entries;      -- v1 全文索引，本轮作废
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
`

export const m10MarksSql = `CREATE TABLE IF NOT EXISTS kb_marks (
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
`
