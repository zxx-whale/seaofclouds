CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tech_stack TEXT NOT NULL DEFAULT '',
  default_agent_id TEXT,
  ignore_dirs_json TEXT NOT NULL DEFAULT '[]',
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_path_active ON projects(path) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  version TEXT,
  executable_path TEXT NOT NULL,
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  last_test_status TEXT,
  last_test_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_default ON agents(is_default) WHERE is_default = 1;

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  protocol TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  env_map_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_secrets (
  provider_id TEXT PRIMARY KEY REFERENCES providers(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS demands (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  project_name TEXT NOT NULL,
  project_path TEXT NOT NULL,
  agent_id TEXT,
  agent_name TEXT NOT NULL,
  title TEXT NOT NULL,
  requirement TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','PLAN_REVIEW','RUNNING','AWAITING_ACCEPTANCE','SUCCESS','FAILED','ABORTED')),
  stage TEXT,
  plan_reject_count INTEGER NOT NULL DEFAULT 0,
  exec_retry_count INTEGER NOT NULL DEFAULT 0,
  failure_kind TEXT,
  failure_reason TEXT,
  failure_step TEXT,
  failed_at TEXT,
  current_plan_id TEXT,
  rolled_back_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_demands_status_created ON demands(status, created_at);
CREATE INDEX IF NOT EXISTS idx_demands_project_status ON demands(project_id, status);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  reject_reason TEXT,
  summary TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  steps_json TEXT NOT NULL DEFAULT '[]',
  acceptance_json TEXT NOT NULL DEFAULT '[]',
  risks_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  UNIQUE(demand_id, version)
);

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES plans(id),
  kind TEXT NOT NULL CHECK(kind IN ('EXECUTE','VERIFY')),
  attempt_no INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('RUNNING','SUCCEEDED','FAILED','ABORTED')),
  exit_code INTEGER,
  error_message TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_ms INTEGER,
  git_branch_before TEXT,
  git_head_before TEXT,
  baseline_ref TEXT,
  git_branch_after TEXT,
  git_head_after TEXT,
  log_path TEXT,
  diff_path TEXT,
  rollback_status TEXT,
  token_input INTEGER,
  token_output INTEGER,
  token_cached INTEGER,
  model TEXT,
  UNIQUE(demand_id, attempt_no)
);
CREATE INDEX IF NOT EXISTS idx_attempts_demand_no ON attempts(demand_id, attempt_no);

CREATE TABLE IF NOT EXISTS acceptance_reports (
  id TEXT PRIMARY KEY,
  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES plans(id),
  overall TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  raw_text TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_changes (
  id TEXT PRIMARY KEY,
  demand_id TEXT NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK(change_type IN ('ADDED','MODIFIED','DELETED','RENAMED')),
  old_path TEXT,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  is_binary INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_file_changes_attempt ON file_changes(attempt_id);

CREATE TABLE IF NOT EXISTS permission_requests (
  id TEXT PRIMARY KEY,
  demand_id TEXT REFERENCES demands(id) ON DELETE CASCADE,
  attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE,
  risk_type TEXT NOT NULL,
  operation TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '',
  target_paths_json TEXT NOT NULL DEFAULT '[]',
  agent_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('PENDING','ALLOWED','DENIED','TIMEOUT')),
  requested_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_permission_requests_status ON permission_requests(status);

CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  demand_id TEXT REFERENCES demands(id) ON DELETE SET NULL,
  attempt_id TEXT REFERENCES attempts(id) ON DELETE SET NULL,
  agent_id TEXT,
  provider_id TEXT,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  amount REAL,
  currency TEXT,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_records_time_model ON usage_records(recorded_at, model);
