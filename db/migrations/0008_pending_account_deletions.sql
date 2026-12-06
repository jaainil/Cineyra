-- Retire completed deletion records, but keep access blocked for identities
-- still awaiting removal from the managed auth service.
create or replace function public.cleanup_operational_data()
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.ai_usage where day < current_date - interval '90 days';
  delete from public.account_deletions
  where auth_deleted and deleted_at < now() - interval '1 year';
end;
$$;
