create view public.v_orders_dashboard with (security_invoker = true) as
select orders.order_id, orders.serial, orders.edition, orders.tier, orders.pic_name,
  orders.order_date, orders.payment_status, orders.customer_name, orders.city,
  orders.deposit_idr::text as deposit_idr,
  board.board_column,
  case
    when orders.payment_status = 'balance_due' then 1
    when board.board_column = 'waiting' then 2
  end as attention_priority
from public.v_orders_list as orders
left join public.v_custom_board as board using (order_id);
--> statement-breakpoint
revoke all on public.v_orders_dashboard from public, anon, authenticated;
--> statement-breakpoint
grant select on public.v_orders_dashboard to authenticated, service_role;
--> statement-breakpoint
create function public.record_order_payment(
  target_order uuid, payment_kind public.payment_type, amount bigint,
  payment_time timestamptz, proof_path text, payment_id uuid default gen_random_uuid()
)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  order_price bigint;
  current_status public.payment_status;
  net_paid numeric;
begin
  if amount is null or amount <= 0 or payment_time is null or payment_kind is null
    or (proof_path is not null and split_part(proof_path, '/', 1) <> target_order::text)
  then
    raise exception 'Invalid payment';
  end if;

  select price_idr, payment_status into order_price, current_status
    from public.orders where id = target_order for update;
  if not found then raise exception 'Order unavailable'; end if;

  if exists (
    select 1 from public.payments
    where id = payment_id and order_id = target_order and recorded_by = auth.uid()
      and type = payment_kind and amount_idr = amount and paid_at = payment_time
      and proof_url is not distinct from proof_path
  ) then
    return;
  end if;

  insert into public.payments (id, order_id, type, amount_idr, paid_at, proof_url, recorded_by)
  values (payment_id, target_order, payment_kind, amount, payment_time, proof_path, auth.uid());

  select coalesce(sum(case when type = 'refund' then -amount_idr else amount_idr end), 0)
    into net_paid from public.payments where order_id = target_order;

  update public.orders set payment_status = case
    when payment_kind = 'refund' and net_paid <= 0 then 'refunded'
    when current_status = 'paid_off' and payment_kind <> 'refund' then 'paid_off'
    when order_price > 0 and net_paid >= order_price then 'paid_off'
    when payment_kind = 'balance' or order_price > 0 then 'balance_due'
    else 'deposit_paid'
  end::public.payment_status where id = target_order;
  if not found then raise exception 'Order unavailable'; end if;
end;
$$;
--> statement-breakpoint
revoke all on function public.record_order_payment(uuid, public.payment_type, bigint, timestamptz, text, uuid)
  from public, anon;
--> statement-breakpoint
grant execute on function public.record_order_payment(uuid, public.payment_type, bigint, timestamptz, text, uuid)
  to authenticated;
--> statement-breakpoint
grant insert (id) on public.payments to authenticated;
--> statement-breakpoint
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
  on conflict (id) do nothing;

  create policy payment_proofs_read on storage.objects for select to authenticated using (
    bucket_id = 'payment-proofs'
    and exists (select 1 from public.orders where id::text = split_part(name, '/', 1))
  );

  create policy payment_proofs_upload on storage.objects for insert to authenticated with check (
    bucket_id = 'payment-proofs'
    and (select private.current_profile_role()) in ('admin', 'sales')
    and exists (select 1 from public.orders where id::text = split_part(name, '/', 1))
  );

  create policy payment_proofs_cleanup on storage.objects for delete to authenticated using (
    bucket_id = 'payment-proofs' and owner_id = (select auth.uid())::text
    and not exists (select 1 from public.payments where proof_url = name)
  );
end;
$$;
--> statement-breakpoint
create function public.order_journey(selected_edition public.order_edition default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'welcome', count(*) filter (where exists (
      select 1 from public.communications where order_id = orders.id and kind = 'receipt' and sent_at is not null
    ) and exists (
      select 1 from public.communications where order_id = orders.id and kind = 'welcome_email' and sent_at is not null
    )),
    'filled', count(*) filter (where board.board_column <> 'waiting'),
    'approved', count(*) filter (where board.board_column in ('spec_approved', 'sent_to_factory')),
    'factory', count(*) filter (where board.board_column = 'sent_to_factory'),
    'ready', count(*) filter (where fulfilment.unit_ready_at is not null),
    'shipped', count(*) filter (where fulfilment.kit_status in ('shipped', 'delivered')),
    'handed', count(*) filter (where fulfilment.handed_over_at is not null),
    'first_ride', count(*) filter (where fulfilment.first_ride_rating is not null),
    'custom', count(*) filter (where orders.edition = 'founders_edition' and orders.custom_type = 'custom'),
    'production', count(*) filter (where orders.edition = 'founders_edition' and orders.custom_type = 'production'),
    'production_edit', count(*) filter (where orders.edition = 'founders_edition' and orders.custom_type = 'production_edit')
  )
  from public.orders
  left join public.v_custom_board board on board.order_id = orders.id
  left join public.fulfilment on fulfilment.order_id = orders.id
  where selected_edition is null or orders.edition = selected_edition;
$$;
--> statement-breakpoint
revoke all on function public.order_journey(public.order_edition) from public, anon;
--> statement-breakpoint
grant execute on function public.order_journey(public.order_edition) to authenticated;
