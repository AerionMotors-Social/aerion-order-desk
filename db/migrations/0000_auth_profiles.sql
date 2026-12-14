create type public.profile_role as enum ('admin', 'sales', 'product', 'supply', 'cx', 'management');
--> statement-breakpoint

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.profile_role not null,
  display_name text not null check (display_name <> '' and display_name = btrim(display_name))
);
--> statement-breakpoint

alter table public.profiles enable row level security;
--> statement-breakpoint
revoke all on public.profiles from anon, authenticated;
--> statement-breakpoint
grant select on public.profiles to authenticated;
--> statement-breakpoint

create policy profiles_read_self on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
--> statement-breakpoint

-- The project administrator sets a single allowed domain matching ALLOWED_EMAIL_DOMAIN.
create schema if not exists private;
--> statement-breakpoint
create table private.auth_config (
  singleton boolean primary key default true check (singleton),
  allowed_email_domain text not null check (
    allowed_email_domain = lower(btrim(allowed_email_domain))
    and allowed_email_domain ~ '^[a-z0-9.-]+[.][a-z]{2,}$'
  )
);
--> statement-breakpoint
alter table private.auth_config enable row level security;
--> statement-breakpoint
revoke all on private.auth_config from public, anon, authenticated;
--> statement-breakpoint

create function public.allow_internal_google_signup(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  allowed_domain text;
  email_parts text[] := string_to_array(lower(event->'user'->>'email'), '@');
begin
  select allowed_email_domain into allowed_domain from private.auth_config where singleton;

  if event->'user'->'app_metadata'->>'provider' is distinct from 'google'
     or allowed_domain is null
     or cardinality(email_parts) is distinct from 2
     or email_parts[1] = ''
     or email_parts[2] is distinct from allowed_domain then
    return jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Use your Aerion Motors Google account.')
    );
  end if;

  return '{}'::jsonb;
end;
$$;
--> statement-breakpoint

revoke all on function public.allow_internal_google_signup(jsonb) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.allow_internal_google_signup(jsonb) to supabase_auth_admin;
