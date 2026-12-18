-- Reuse the signup domain and provider check for verified Google accounts without a staff profile.
create function private.is_company_google_reader()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
      and public.allow_internal_google_signup(jsonb_build_object(
        'user', jsonb_build_object('email', u.email, 'app_metadata', u.raw_app_meta_data)
      )) = '{}'::jsonb
  );
$$;
--> statement-breakpoint
revoke all on function private.is_company_google_reader() from public, anon, authenticated;
--> statement-breakpoint
grant execute on function private.is_company_google_reader() to authenticated;
--> statement-breakpoint
-- Keep the prior per-order role check for operations that use it independently of dashboard visibility.
create function private.has_order_staff_access(pic text)
returns boolean language sql stable set search_path = ''
as $$
  select (select private.current_profile_role()) in ('admin', 'product', 'supply', 'cx', 'management')
    or private.is_my_pic(pic);
$$;
--> statement-breakpoint
revoke all on function private.has_order_staff_access(text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function private.has_order_staff_access(text) to authenticated;
--> statement-breakpoint
alter policy orders_read on public.orders using (
  (select private.is_company_google_reader()) or private.has_order_staff_access(pic_name)
);
--> statement-breakpoint
alter policy catalog_read on public.cmf_catalog using (
  (select private.is_company_google_reader()) or (select private.current_profile_role()) is not null
);
--> statement-breakpoint
alter policy parts_read on public.parts using (
  (select private.is_company_google_reader()) or (select private.current_profile_role()) is not null
);
--> statement-breakpoint
alter policy plan_read on public.production_plan using (
  (select private.is_company_google_reader()) or (select private.current_profile_role()) is not null
);
--> statement-breakpoint
alter policy production_colors_read on public.production_part_colors using (
  (select private.is_company_google_reader()) or (select private.current_profile_role()) is not null
);
--> statement-breakpoint
alter policy payments_insert on public.payments with check (
  recorded_by = (select auth.uid())
  and exists (
    select 1 from public.orders o where o.id = payments.order_id
      and ((select private.current_profile_role()) = 'admin' or private.is_my_pic(o.pic_name))
  )
);
--> statement-breakpoint
alter policy notes_insert on public.notes with check (
  author_id = (select auth.uid())
  and exists (select 1 from public.orders o where o.id = notes.order_id and private.has_order_staff_access(o.pic_name))
);
--> statement-breakpoint
alter policy import_errors_read on public.import_errors using (
  (select private.current_profile_role()) = 'admin'
  or exists (select 1 from public.orders o where o.id = import_errors.order_id and private.has_order_staff_access(o.pic_name))
);
--> statement-breakpoint
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;

  alter policy payment_proofs_read on storage.objects using (
    bucket_id = 'payment-proofs'
    and exists (
      select 1 from public.orders o where o.id::text = split_part(name, '/', 1)
        and private.has_order_staff_access(o.pic_name)
    )
  );
  alter policy payment_proofs_upload on storage.objects with check (
    bucket_id = 'payment-proofs'
    and exists (
      select 1 from public.orders o where o.id::text = split_part(name, '/', 1)
        and ((select private.current_profile_role()) = 'admin' or private.is_my_pic(o.pic_name))
    )
  );
end;
$$;
--> statement-breakpoint
create or replace function private.order_factory_submitted_at(target_order uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select min(factory.submitted_at)
  from public.orders o
  join public.custom_specs spec on spec.order_id = o.id
  join public.factory_orders factory on factory.spec_ids @> array[spec.id]
  where o.id = target_order and (
    current_setting('role', true) = 'service_role'
    or private.is_company_google_reader()
    or private.has_order_staff_access(o.pic_name)
  );
$$;
--> statement-breakpoint
create or replace function public.last_sheet_sync()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(finished_at) from public.import_runs
  where sheet = 'Google Sheets' and failed_at is null
    and (private.is_company_google_reader() or private.current_profile_role() is not null);
$$;
