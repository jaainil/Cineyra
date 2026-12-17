-- Least-privilege runtime role for the HTTP API and scheduled jobs.
--
-- Migrations and schema changes must run as the database owner using
-- MIGRATION_DATABASE_URL (or DATABASE_URL_UNPOOLED). Point the runtime
-- DATABASE_URL at a login role that is a member of cineyra_app:
--
--   alter role cineyra_app login password '<strong-password>';
--
-- cineyra_app has DML on public tables but no schema ownership, no DDL, no
-- CREATEROLE and no BYPASSRLS. Row-level security policies can then be
-- layered on top of this role (see db/rls.sql).

-- Create the role with Postgres' least-privilege defaults (NOLOGIN,
-- NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS). Managed providers such
-- as Neon do not allow the database owner to run ALTER ROLE ... NOSUPERUSER,
-- and the defaults already guarantee those attributes are off.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'cineyra_app') then
    create role cineyra_app nologin;
  end if;
end
$$;

-- Refuse to continue if a pre-existing role has elevated attributes that the
-- database owner cannot safely strip on a managed Postgres service.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'cineyra_app'
      and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb)
  ) then
    raise exception 'cineyra_app already exists with elevated role attributes; recreate it as a least-privilege role';
  end if;
end
$$;

grant usage on schema public to cineyra_app;
grant select, insert, update, delete on all tables in schema public to cineyra_app;
grant usage, select on all sequences in schema public to cineyra_app;
grant execute on all functions in schema public to cineyra_app;

alter default privileges in schema public
  grant select, insert, update, delete on tables to cineyra_app;
alter default privileges in schema public
  grant usage, select on sequences to cineyra_app;
alter default privileges in schema public
  grant execute on functions to cineyra_app;

-- Migration bookkeeping must never be writable by the runtime role.
do $$
begin
  if to_regclass('public.schema_migrations') is not null then
    execute 'revoke insert, update, delete on public.schema_migrations from cineyra_app';
  end if;
end
$$;

do $$
begin
  if to_regclass('neon_auth."user"') is not null then
    execute 'grant usage on schema neon_auth to cineyra_app';
    execute 'grant select, delete on table neon_auth."user" to cineyra_app';
  end if;
end
$$;
