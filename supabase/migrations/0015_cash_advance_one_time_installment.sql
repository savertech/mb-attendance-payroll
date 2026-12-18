-- Payroll → Cash advances → Edit (admin): a one-time Per cutoff amount for the next finalized cutoff only.
-- Finalizing a payroll that deducts it clears it (later cutoffs go back to the regular installment);
-- reopening that payroll puts it back. The app also adds these columns by itself on first use.
alter table cash_advances add column if not exists next_installment numeric(12,2) check (next_installment is null or next_installment > 0);
alter table cash_advance_payments add column if not exists one_time_installment numeric(12,2);
