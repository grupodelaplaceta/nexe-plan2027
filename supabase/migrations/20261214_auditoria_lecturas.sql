-- Nexe · Auditoría de consultas al archivo de presidencia.
-- Amplía las acciones permitidas del registro con 'read'. El registro sigue
-- siendo de solo lectura (trigger de la migración 20261116).
-- Idempotente: se puede ejecutar varias veces.

alter table public.nexe_audit_log
  drop constraint if exists nexe_audit_log_action_check;

alter table public.nexe_audit_log
  add constraint nexe_audit_log_action_check
  check (action in ('create', 'update', 'delete', 'consent', 'login', 'logout', 'read'));
