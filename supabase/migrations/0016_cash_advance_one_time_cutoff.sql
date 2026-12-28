-- The one-time Per cutoff amount (0015) is for the current cutoff: remember which cutoff (its start date).
-- Payroll uses it only for the payroll period that contains this date. The app also adds this column by itself.
alter table cash_advances add column if not exists next_installment_cutoff date;
