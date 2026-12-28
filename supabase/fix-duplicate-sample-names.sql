-- One-time fix for databases loaded with the old seed.sql, where demo employees E0049-E0080 repeated
-- the names of E0001-E0032 (for example two "Maria Bautista"). Renames only those demo employees whose
-- name is still exactly the old demo name; their employee no., store, punches, payroll and deductions stay as they are.
-- Safe to run more than once.
with demo as (
  select n, 'E' || lpad(n::text, 4, '0') as employee_no,
         (array['Juan','Maria','Jose','Ana','Mark','Kristine','John','Angelica','Paolo','Rhea','Carlo','Joy','Miguel','Liza','Ramon','Grace'])[1 + (n * 7) % 16] as old_fn,
         (array['Bea','Carmela','Dennis','Elena','Francis','Gina','Hector','Iris','Jerome','Karen','Leo','Mylene','Noel','Olivia','Rafael','Sheila'])[1 + (n * 7) % 16] as new_fn,
         (array['Dela Cruz','Santos','Reyes','Garcia','Mendoza','Torres','Flores','Villanueva','Ramos','Aquino','Castillo','Bautista'])[1 + (n * 5) % 12] as ln
  from generate_series(49, 80) n
)
update employees e set first_name = d.new_fn, updated_at = now()
from demo d
where e.employee_no = d.employee_no and e.first_name = d.old_fn and e.last_name = d.ln
returning e.employee_no, d.old_fn || ' ' || d.ln as old_name, e.first_name || ' ' || e.last_name as new_name;
