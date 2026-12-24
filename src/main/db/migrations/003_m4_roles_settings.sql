ALTER TABLE agents ADD COLUMN roles_json TEXT NOT NULL DEFAULT '[]';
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
