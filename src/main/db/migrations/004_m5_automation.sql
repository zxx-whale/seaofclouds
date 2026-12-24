CREATE TABLE scheduled_jobs (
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
