-- Payroll → Time Record: "Delete" on an erroneous punch. The punch is kept but marked deleted (who and when), so a
-- device sending it again does not bring it back and it can be restored. Payroll, Time Record, reports, the dashboard
-- and the kiosk leave deleted punches out. The app also adds these columns by itself.
alter table punches add column if not exists deleted_at timestamptz;
alter table punches add column if not exists deleted_by text;
