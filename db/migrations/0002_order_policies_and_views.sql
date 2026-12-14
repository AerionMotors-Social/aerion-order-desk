-- Policies use the server-assigned profile instead of account metadata supplied by clients.
create function private.current_profile_role()
returns public.profile_role
language sql stable security definer set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid());
$$;
--> statement-breakpoint
create function private.is_my_pic(pic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'sales' and display_name = pic
  );
$$;
--> statement-breakpoint
create function private.can_use_order_customer(target_customer uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    where o.customer_id = target_customer and private.is_my_pic(o.pic_name)
  );
$$;
--> statement-breakpoint
revoke all on function private.current_profile_role(), private.is_my_pic(text),
  private.can_use_order_customer(uuid) from public, anon;
--> statement-breakpoint
grant usage on schema private to authenticated, service_role;
--> statement-breakpoint
grant execute on function private.current_profile_role(), private.is_my_pic(text),
  private.can_use_order_customer(uuid) to authenticated;
--> statement-breakpoint
-- Supabase may assign grants when public tables are created. Apply the explicit allowlist below.
revoke all on public.customers, public.orders, public.payments, public.communications,
  public.cmf_catalog, public.parts, public.custom_specs, public.custom_spec_parts,
  public.production_plan, public.production_part_colors, public.factory_orders,
  public.fulfilment, public.notes, public.import_runs, public.import_errors from public, anon, authenticated;
--> statement-breakpoint
grant all on public.customers, public.orders, public.payments, public.communications,
  public.cmf_catalog, public.parts, public.custom_specs, public.custom_spec_parts,
  public.production_plan, public.production_part_colors, public.factory_orders,
  public.fulfilment, public.notes, public.import_runs, public.import_errors to service_role;
--> statement-breakpoint
grant select on public.customers, public.orders, public.payments, public.communications,
  public.cmf_catalog, public.parts, public.custom_specs, public.custom_spec_parts,
  public.production_plan, public.production_part_colors, public.factory_orders,
  public.fulfilment, public.notes, public.import_runs to authenticated;
--> statement-breakpoint
grant select (id, run_id, order_id, sheet, tab, row, message, created_at)
  on public.import_errors to authenticated;
--> statement-breakpoint
grant insert (serial, referral_code, customer_id, order_date, edition, tier, pic_name,
  test_ride, source, source_group, reason, customer_notes, color_raw, color_status,
  custom_type, model_unconfirmed, price_idr, payment_status, sheet_note) on public.orders to authenticated;
--> statement-breakpoint
grant update (serial, referral_code, order_date, edition, tier, pic_name,
  test_ride, source, source_group, reason, customer_notes, color_raw, color_status,
  custom_type, model_unconfirmed, price_idr, payment_status, sheet_note) on public.orders to authenticated;
--> statement-breakpoint
grant insert (order_id, type, amount_idr, paid_at, proof_url, recorded_by) on public.payments to authenticated;
--> statement-breakpoint
grant insert (order_id, body, author_id) on public.notes to authenticated;
--> statement-breakpoint
grant insert (order_id, version, production_batch, base_model, accent_type, render_url, status, sent_at, approved_at,
  approved_by_customer, created_by) on public.custom_specs to authenticated;
--> statement-breakpoint
grant update (production_batch, base_model, accent_type, render_url, status, sent_at, approved_at, approved_by_customer)
  on public.custom_specs to authenticated;
--> statement-breakpoint
grant insert, update, delete on public.custom_spec_parts to authenticated;
--> statement-breakpoint
grant insert, update on public.fulfilment to authenticated;
--> statement-breakpoint
grant insert, update on public.factory_orders to authenticated;
--> statement-breakpoint
create policy orders_read on public.orders for select to authenticated using (
  (select private.current_profile_role()) in ('admin', 'product', 'supply', 'cx', 'management')
  or private.is_my_pic(pic_name)
);
--> statement-breakpoint
create policy orders_insert on public.orders for insert to authenticated with check (
  (select private.current_profile_role()) = 'admin'
  or (private.is_my_pic(pic_name) and private.can_use_order_customer(customer_id))
);
--> statement-breakpoint
create policy orders_update on public.orders for update to authenticated using (
  (select private.current_profile_role()) = 'admin' or private.is_my_pic(pic_name)
) with check (
  (select private.current_profile_role()) = 'admin' or private.is_my_pic(pic_name)
);
--> statement-breakpoint
create policy customers_read on public.customers for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.customer_id = customers.id)
);
--> statement-breakpoint
create policy payments_read on public.payments for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.id = payments.order_id)
);
--> statement-breakpoint
create policy payments_insert on public.payments for insert to authenticated with check (
  recorded_by = (select auth.uid())
  and (select private.current_profile_role()) in ('admin', 'sales')
  and exists (select 1 from public.orders as visible_order where visible_order.id = payments.order_id)
);
--> statement-breakpoint
create policy communications_read on public.communications for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.id = communications.order_id)
);
--> statement-breakpoint
create policy catalog_read on public.cmf_catalog for select to authenticated using ((select private.current_profile_role()) is not null);
--> statement-breakpoint
create policy parts_read on public.parts for select to authenticated using ((select private.current_profile_role()) is not null);
--> statement-breakpoint
create policy plan_read on public.production_plan for select to authenticated using ((select private.current_profile_role()) is not null);
--> statement-breakpoint
create policy production_colors_read on public.production_part_colors for select to authenticated using ((select private.current_profile_role()) is not null);
--> statement-breakpoint
create policy custom_specs_read on public.custom_specs for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.id = custom_specs.order_id)
);
--> statement-breakpoint
create policy custom_specs_insert on public.custom_specs for insert to authenticated with check (
  (select private.current_profile_role()) = 'product' and created_by = (select auth.uid()) and status = 'draft'
);
--> statement-breakpoint
create policy custom_specs_update on public.custom_specs for update to authenticated using (
  (select private.current_profile_role()) = 'product'
);
--> statement-breakpoint
create policy spec_parts_read on public.custom_spec_parts for select to authenticated using (
  exists (select 1 from public.custom_specs as visible_spec where visible_spec.id = custom_spec_parts.spec_id)
);
--> statement-breakpoint
create policy spec_parts_write on public.custom_spec_parts for all to authenticated using (
  (select private.current_profile_role()) = 'product'
) with check (
  (select private.current_profile_role()) = 'product'
);
--> statement-breakpoint
create policy fulfilment_read on public.fulfilment for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.id = fulfilment.order_id)
);
--> statement-breakpoint
create policy fulfilment_write on public.fulfilment for all to authenticated using (
  (select private.current_profile_role()) = 'cx'
) with check (
  (select private.current_profile_role()) = 'cx'
);
--> statement-breakpoint
-- A factory order contains an array of specs for multiple PICs, so sales do not see the raw array.
create policy factory_orders_read on public.factory_orders for select to authenticated using (
  (select private.current_profile_role()) in ('admin', 'product', 'supply', 'cx', 'management')
);
--> statement-breakpoint
create policy factory_orders_write on public.factory_orders for all to authenticated using (
  (select private.current_profile_role()) = 'supply'
) with check (
  (select private.current_profile_role()) = 'supply'
);
--> statement-breakpoint
create policy notes_read on public.notes for select to authenticated using (
  exists (select 1 from public.orders as visible_order where visible_order.id = notes.order_id)
);
--> statement-breakpoint
create policy notes_insert on public.notes for insert to authenticated with check (
  author_id = (select auth.uid())
  and exists (select 1 from public.orders as visible_order where visible_order.id = notes.order_id)
);
--> statement-breakpoint
create policy import_runs_read on public.import_runs for select to authenticated using (
  (select private.current_profile_role()) in ('admin', 'product', 'supply', 'cx', 'management')
);
--> statement-breakpoint
create policy import_errors_read on public.import_errors for select to authenticated using (
  (select private.current_profile_role()) = 'admin'
  or exists (select 1 from public.orders as visible_order where visible_order.id = import_errors.order_id)
);
--> statement-breakpoint
create function private.lock_approved_spec()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.status = 'approved' then
    raise exception 'Approved specifications are immutable' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger custom_specs_lock_approved
before update or delete on public.custom_specs
for each row execute function private.lock_approved_spec();
--> statement-breakpoint
create function private.lock_approved_spec_parts()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  source_spec uuid;
  destination_spec uuid;
  spec_state public.spec_status;
begin
  if tg_op <> 'INSERT' then source_spec := old.spec_id; end if;
  if tg_op <> 'DELETE' then destination_spec := new.spec_id; end if;

  -- A concurrent approval takes the same row lock as a part edit.
  for spec_state in
    select status from public.custom_specs
    where id in (source_spec, destination_spec) order by id for update
  loop
    if spec_state = 'approved' then
      raise exception 'Parts of approved specifications are immutable' using errcode = '23514';
    end if;
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger custom_spec_parts_lock_approved
before insert or update or delete on public.custom_spec_parts
for each row execute function private.lock_approved_spec_parts();
--> statement-breakpoint
create function private.validate_factory_specs()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from unnest(new.spec_ids) as requested(id)
    left join public.custom_specs as spec on spec.id = requested.id
    where spec.id is null or (new.submitted_at is not null and spec.status <> 'approved')
  ) then
    raise exception 'Factory orders require valid specs and submitted specs must be approved' using errcode = '23514';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger factory_orders_validate_specs
before insert or update of spec_ids, submitted_at on public.factory_orders
for each row execute function private.validate_factory_specs();
--> statement-breakpoint
create function private.compute_order_stage(
  target_order uuid, recorded_status public.payment_status, order_price bigint
)
returns public.order_stage
language sql security definer set search_path = ''
as $$
  with latest_spec as (
    select id, status from public.custom_specs where order_id = target_order order by version desc limit 1
  ), money as (
    select
      coalesce(sum(amount_idr) filter (where type in ('deposit', 'balance')), 0)
        - coalesce(sum(amount_idr) filter (where type = 'refund'), 0) as net_paid,
      coalesce(bool_or(type in ('deposit', 'balance')), false) as any_payment,
      coalesce(bool_or(type = 'refund'), false) as any_refund
    from public.payments where order_id = target_order
  )
  select case
    when f.handed_over_at is not null then 'handed_over'
    when f.kit_status in ('shipped', 'delivered') or f.kit_shipped_at is not null then 'kit_shipped'
    when f.unit_ready_at is not null then 'unit_ready'
    when exists (
      select 1 from public.custom_specs as submitted_spec
      join public.factory_orders as factory on factory.spec_ids @> array[submitted_spec.id]
      where submitted_spec.order_id = target_order and factory.submitted_at is not null
    ) then 'sent_to_factory'
    when s.status = 'approved' then 'spec_approved'
    when s.id is not null then 'spec_filled'
    when recorded_status = 'refunded' or (money.any_refund and money.net_paid <= 0) then 'pre_ordered'
    when recorded_status = 'paid_off' or (order_price > 0 and money.net_paid >= order_price) then 'paid_off'
    when recorded_status in ('deposit_paid', 'balance_due') or money.any_payment then 'deposit_paid'
    else 'pre_ordered'
  end::public.order_stage
  from money
  left join public.fulfilment f on f.order_id = target_order
  left join latest_spec s on true;
$$;
--> statement-breakpoint
create function private.set_order_stage()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.stage := private.compute_order_stage(new.id, new.payment_status, new.price_idr);
  if tg_op = 'UPDATE' then new.updated_at := statement_timestamp(); end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger orders_compute_stage
before insert or update on public.orders for each row execute function private.set_order_stage();
--> statement-breakpoint
create function private.refresh_order_stage(target_order uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if target_order is null then return; end if;
  perform 1 from public.orders where id = target_order for no key update;
  update public.orders as o set stage = o.stage
  where o.id = target_order and o.stage is distinct from private.compute_order_stage(o.id, o.payment_status, o.price_idr);
end;
$$;
--> statement-breakpoint
create function private.refresh_related_order_stage()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  previous_order uuid;
  next_order uuid;
begin
  if tg_op <> 'INSERT' then previous_order := old.order_id; end if;
  if tg_op <> 'DELETE' then next_order := new.order_id; end if;
  if previous_order is distinct from next_order then perform private.refresh_order_stage(previous_order); end if;
  perform private.refresh_order_stage(next_order);
  return null;
end;
$$;
--> statement-breakpoint
create trigger payments_refresh_stage after insert or update or delete on public.payments
for each row execute function private.refresh_related_order_stage();
--> statement-breakpoint
create trigger specs_refresh_stage after insert or update or delete on public.custom_specs
for each row execute function private.refresh_related_order_stage();
--> statement-breakpoint
create trigger fulfilment_refresh_stage after insert or update or delete on public.fulfilment
for each row execute function private.refresh_related_order_stage();
--> statement-breakpoint
create function private.refresh_factory_order_stages()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  old_ids uuid[] := '{}';
  new_ids uuid[] := '{}';
  target_order uuid;
begin
  if tg_op <> 'INSERT' then old_ids := old.spec_ids; end if;
  if tg_op <> 'DELETE' then new_ids := new.spec_ids; end if;
  for target_order in
    select distinct order_id from public.custom_specs where id = any(old_ids || new_ids) order by order_id
  loop
    perform private.refresh_order_stage(target_order);
  end loop;
  return null;
end;
$$;
--> statement-breakpoint
create trigger factory_orders_refresh_stage after insert or update or delete on public.factory_orders
for each row execute function private.refresh_factory_order_stages();
--> statement-breakpoint
-- Trigger helpers must not be callable directly by the Data API or application roles.
revoke all on function private.lock_approved_spec(), private.lock_approved_spec_parts(),
  private.validate_factory_specs(), private.compute_order_stage(uuid, public.payment_status, bigint),
  private.set_order_stage(), private.refresh_order_stage(uuid), private.refresh_related_order_stage(),
  private.refresh_factory_order_stages() from public, anon, authenticated;
--> statement-breakpoint
create view public.v_orders_list with (security_invoker = true) as
select o.id as order_id, o.serial, o.edition, o.tier, o.pic_name, o.order_date, o.payment_status, o.stage,
  o.custom_type, o.color_status, o.price_idr, c.full_name as customer_name, c.city,
  coalesce(p.deposit_idr, 0)::bigint as deposit_idr
from public.orders o
join public.customers c on c.id = o.customer_id
left join lateral (
  select sum(amount_idr) as deposit_idr from public.payments where order_id = o.id and type = 'deposit'
) p on true;
--> statement-breakpoint
create view public.v_overview_kpis with (security_invoker = true) as
select o.edition, grouping(o.edition) = 1 as all_editions,
  count(*) as pre_orders, min(o.order_date) as first_order_date, max(o.order_date) as last_order_date,
  count(*) filter (where o.payment_status in ('deposit_paid', 'balance_due', 'paid_off')) as paid,
  count(*) filter (where o.payment_status = 'paid_off') as paid_off,
  count(*) filter (where o.payment_status = 'balance_due') as balance_due,
  count(*) filter (where o.payment_status = 'refunded') as refunded,
  count(*) filter (where o.payment_status = 'unknown') as status_missing,
  count(*) filter (where o.edition = 'founders_edition') as founder_orders,
  count(*) filter (where o.edition = 'founders_edition' and not exists (
    select 1 from public.custom_specs s where s.order_id = o.id
  )) as specs_waiting,
  count(*) filter (where f.kit_status = 'delivered') as kits_delivered,
  count(f.order_id) filter (where f.kit_status <> 'not_started') as kits_tracked
from public.orders o
left join public.fulfilment f on o.id = f.order_id
group by grouping sets ((), (o.edition));
--> statement-breakpoint
create view public.v_custom_board with (security_invoker = true) as
select o.id as order_id, o.serial, c.full_name as customer_name, o.pic_name, o.order_date,
  o.custom_type, o.model_unconfirmed, o.stage, s.id as spec_id, s.version, s.status as spec_status,
  s.base_model, s.accent_type, s.render_url,
  swatches.main_body_hex, swatches.fins_hex,
  case
    when o.stage >= 'sent_to_factory' and s.id is not null then 'sent_to_factory'
    when s.status = 'approved' then 'spec_approved'
    when s.id is not null then 'spec_filled'
    else 'waiting'
  end as board_column
from public.orders o
join public.customers c on c.id = o.customer_id
left join lateral (
  select * from public.custom_specs where order_id = o.id order by version desc limit 1
) s on true
left join lateral (
  select
    max(cmf.hex_preview) filter (where lower(part.part_group) = 'main body panels') as main_body_hex,
    max(cmf.hex_preview) filter (where lower(part.part_group) = 'fins panel') as fins_hex
  from public.custom_spec_parts part
  left join public.cmf_catalog cmf on cmf.id = part.cmf_catalog_id
  where part.spec_id = s.id
) swatches on true
where o.edition = 'founders_edition';
--> statement-breakpoint
create view public.v_cmf_demand with (security_invoker = true) as
with latest_specs as (
  select distinct on (order_id) id, production_batch
  from public.custom_specs order by order_id, version desc
), demand as (
  select plan.batch, mapping.part_group, mapping.cmf_catalog_id, null::text as unmapped_color,
    plan.units::bigint as production_units, 0::bigint as custom_units
  from public.production_part_colors mapping
  join public.production_plan plan using (batch, model_color)
  union all
  select spec.production_batch, part.part_group, part.cmf_catalog_id,
    case when part.cmf_catalog_id is null then part.color_raw end, 0::bigint, 1::bigint
  from latest_specs spec
  join public.custom_spec_parts part on part.spec_id = spec.id
  where part.cmf_catalog_id is not null or nullif(btrim(part.color_raw), '') is not null
)
select d.batch, d.part_group, d.cmf_catalog_id, cmf.code as cmf_code,
  coalesce(cmf.color, d.unmapped_color) as color, cmf.finish, cmf.hex_preview,
  sum(d.production_units)::bigint as production_units,
  sum(d.custom_units)::bigint as custom_units,
  sum(d.production_units + d.custom_units)::bigint as total_units,
  sum(d.production_units) = 0 as not_in_plan
from demand d
left join public.cmf_catalog cmf on cmf.id = d.cmf_catalog_id
group by d.batch, d.part_group, d.cmf_catalog_id, cmf.id, d.unmapped_color;
--> statement-breakpoint
create view public.v_kit_tracker with (security_invoker = true) as
select o.id as order_id, o.serial, c.full_name as customer_name, c.city, o.order_date,
  o.payment_status, f.handover_type, f.handover_confirmed_at, f.unit_eta,
  coalesce(f.kit_status, 'not_started') as kit_status, f.kit_shipped_at, f.kit_tracking_no,
  f.handed_over_at, f.first_ride_rating
from public.orders o
join public.customers c on c.id = o.customer_id
left join public.fulfilment f on o.id = f.order_id
where o.payment_status in ('deposit_paid', 'balance_due', 'paid_off') or f.order_id is not null;
--> statement-breakpoint
-- Sales need their own submission time without access to other PICs' batch membership.
create function private.order_factory_submitted_at(target_order uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select min(factory.submitted_at)
  from public.orders o
  join public.custom_specs as spec on spec.order_id = o.id
  join public.factory_orders as factory on factory.spec_ids @> array[spec.id]
  where o.id = target_order and (
    current_setting('role', true) = 'service_role'
    or private.current_profile_role() in ('admin', 'product', 'supply', 'cx', 'management')
    or private.is_my_pic(o.pic_name)
  );
$$;
--> statement-breakpoint
revoke all on function private.order_factory_submitted_at(uuid) from public, anon;
--> statement-breakpoint
grant execute on function private.order_factory_submitted_at(uuid) to authenticated, service_role;
--> statement-breakpoint
create view public.v_order_timeline with (security_invoker = true) as
select o.id as order_id, o.serial, o.stage as current_stage,
  event.position, event.event_key, event.event_date, event.event_at, event.amount_idr,
  case
    when event.event_key = 'receipt_and_welcome_email' then messages.sent_count = 2
    when event.event_date is not null or event.event_at is not null then true
    else o.stage >= event.event_key::public.order_stage
  end as reached,
  messages.receipt_sent_at, messages.welcome_email_sent_at
from public.orders o
left join public.fulfilment f on f.order_id = o.id
left join lateral (
  select
    min(p.paid_at) filter (where p.type = 'deposit') as deposit_at,
    sum(p.amount_idr) filter (where p.type = 'deposit')::bigint as deposit_idr,
    max(p.paid_at) filter (where p.type = 'balance') as balance_at,
    sum(p.amount_idr) filter (where p.type = 'balance')::bigint as balance_idr
  from public.payments p where p.order_id = o.id
) payments on true
left join lateral (
  select
    max(c.sent_at) filter (where c.kind = 'receipt') as receipt_sent_at,
    max(c.sent_at) filter (where c.kind = 'welcome_email') as welcome_email_sent_at,
    count(*) filter (where c.kind in ('receipt', 'welcome_email')) as sent_count
  from public.communications c where c.order_id = o.id
) messages on true
left join lateral (
  select created_at, approved_at from public.custom_specs where order_id = o.id order by version desc limit 1
) spec on true
cross join lateral (values
  (1, 'pre_ordered', o.order_date, null::timestamptz, null::bigint),
  (2, 'deposit_paid', null, payments.deposit_at, payments.deposit_idr),
  (3, 'receipt_and_welcome_email', null, greatest(messages.receipt_sent_at, messages.welcome_email_sent_at), null),
  (4, 'paid_off', null, case when o.stage >= 'paid_off' then payments.balance_at end, payments.balance_idr),
  (5, 'spec_filled', null, spec.created_at, null),
  (6, 'spec_approved', null, spec.approved_at, null),
  (7, 'sent_to_factory', null, private.order_factory_submitted_at(o.id), null),
  (8, 'unit_ready', null, f.unit_ready_at, null),
  (9, 'kit_shipped', null, f.kit_shipped_at, null),
  (10, 'handed_over', null, f.handed_over_at, null)
) event(position, event_key, event_date, event_at, amount_idr);
--> statement-breakpoint
revoke all on public.v_orders_list, public.v_overview_kpis, public.v_custom_board, public.v_cmf_demand,
  public.v_kit_tracker, public.v_order_timeline from public, anon, authenticated;
--> statement-breakpoint
grant select on public.v_orders_list, public.v_overview_kpis, public.v_custom_board, public.v_cmf_demand,
  public.v_kit_tracker, public.v_order_timeline to authenticated, service_role;
