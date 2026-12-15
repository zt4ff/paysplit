ALTER TABLE setup_checklist DROP CONSTRAINT IF EXISTS setup_checklist_current_step_check;
UPDATE setup_checklist
SET form_data = CASE
      WHEN form_data ? 'income' THEN jsonb_build_object('income', form_data->'income', 'previousSetup', form_data - 'income')
      ELSE jsonb_build_object('previousSetup', form_data)
    END,
    completed_steps = CASE WHEN 'income' = ANY(completed_steps) THEN ARRAY['income']::TEXT[] ELSE ARRAY[]::TEXT[] END,
    skipped_steps = CASE WHEN 'income' = ANY(skipped_steps) THEN ARRAY['income']::TEXT[] ELSE ARRAY[]::TEXT[] END,
    current_step = CASE WHEN 'income' = ANY(completed_steps) OR 'income' = ANY(skipped_steps) THEN 'wallets' ELSE 'income' END,
    setup_status = 'incomplete'
WHERE form_data ? 'wallets' OR form_data ? 'recipients' OR form_data ? 'rules'
   OR current_step = 'review' OR setup_status = 'completed';
ALTER TABLE setup_checklist
  ADD CONSTRAINT setup_checklist_current_step_check
  CHECK (current_step IN ('income', 'wallets', 'recipients', 'rules'));

UPDATE setup_events SET step = 'rules' WHERE step = 'review';
ALTER TABLE setup_events DROP CONSTRAINT IF EXISTS setup_events_step_check;
ALTER TABLE setup_events
  ADD CONSTRAINT setup_events_step_check
  CHECK (step IN ('income', 'wallets', 'recipients', 'rules'));
