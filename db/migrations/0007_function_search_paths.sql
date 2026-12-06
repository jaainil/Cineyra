-- Security hardening: pin search_path on helper functions.
-- The function bodies reference schema-qualified tables, but an unpinned
-- search_path still lets a caller-controlled schema (e.g. a session-level
-- SET search_path or a temp object) influence name resolution for unqualified
-- calls. '' keeps pg_catalog (implicitly first) for builtins such as now().

alter function public.can_view_community_profile(uuid, uuid) set search_path = '';
alter function public.can_view_community_review(uuid, uuid, text) set search_path = '';
alter function public.set_updated_at() set search_path = '';
alter function public.cleanup_operational_data() set search_path = '';
