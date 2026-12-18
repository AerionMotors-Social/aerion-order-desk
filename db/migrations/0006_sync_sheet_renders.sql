create table private.cmf_image_sources (
  po integer primary key check (po > 0),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  customer_key text not null check (customer_key <> '')
);
--> statement-breakpoint
create table private.cmf_image_settings (
  singleton boolean primary key default true check (singleton),
  token_hash bytea not null check (octet_length(token_hash) = 32)
);
--> statement-breakpoint
create table public.cmf_sheet_renders (
  spec_id uuid primary key references public.custom_specs (id) on delete cascade,
  digest text not null,
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  image bytea not null check (octet_length(image) between 12 and 3145728),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.cmf_sheet_renders enable row level security;
--> statement-breakpoint
revoke all on public.cmf_sheet_renders from public, anon, authenticated;
--> statement-breakpoint
grant select on public.cmf_sheet_renders to authenticated;
--> statement-breakpoint
create policy cmf_sheet_renders_read on public.cmf_sheet_renders for select to authenticated
using (exists (select 1 from public.custom_specs where id = cmf_sheet_renders.spec_id));
--> statement-breakpoint
create function public.sync_cmf_sheet_render(
  sync_key text,
  source_po integer,
  source_customer text,
  image_base64 text default null,
  expected_spec uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  target_spec uuid;
  bytes bytea;
  kind text;
  image_digest text;
begin
  if length(sync_key) is distinct from 64 or not exists (
    select 1 from private.cmf_image_settings
    where token_hash = sha256(convert_to(sync_key, 'UTF8'))
  ) then
    raise sqlstate 'PT401' using message = 'Unauthorized image sync';
  end if;

  select spec.id into target_spec
  from private.cmf_image_sources source
  cross join lateral (
    select id, sheet_managed, status from public.custom_specs
    where order_id = source.order_id order by version desc limit 1
  ) spec
  where source.po = source_po and source.customer_key = source_customer
    and spec.sheet_managed and spec.status <> 'approved';

  if not found then
    return jsonb_build_object('status', 'no_editable_spec');
  end if;

  if image_base64 is null then
    return jsonb_build_object(
      'status', 'ready',
      'specId', target_spec,
      'digest', (select digest from public.cmf_sheet_renders where spec_id = target_spec)
    );
  end if;

  if expected_spec is distinct from target_spec then
    return jsonb_build_object('status', 'spec_changed');
  end if;

  if length(image_base64) > 4194304 then
    raise sqlstate 'PT413' using message = 'Image exceeds the size limit';
  end if;

  bytes := decode(image_base64, 'base64');
  kind := case
    when substring(bytes from 1 for 8) = decode('89504e470d0a1a0a', 'hex') then 'image/png'
    when substring(bytes from 1 for 3) = decode('ffd8ff', 'hex') then 'image/jpeg'
    when substring(bytes from 1 for 4) = convert_to('RIFF', 'UTF8')
      and substring(bytes from 9 for 4) = convert_to('WEBP', 'UTF8') then 'image/webp'
  end;
  if kind is null or octet_length(bytes) < 12 or octet_length(bytes) > 3145728 then
    raise sqlstate 'PT415' using message = 'Unsupported image';
  end if;

  -- Serialize image publication with approvals and new spec versions.
  perform 1 from public.orders
    where id = (select order_id from private.cmf_image_sources where po = source_po)
    for update;
  if not exists (
    select 1 from public.custom_specs spec
    where spec.id = target_spec and spec.sheet_managed and spec.status <> 'approved'
      and not exists (select 1 from public.custom_specs next where next.order_id = spec.order_id and next.version > spec.version)
    for share
  ) then
    return jsonb_build_object('status', 'no_editable_spec');
  end if;

  image_digest := encode(sha256(bytes), 'hex');
  insert into public.cmf_sheet_renders (spec_id, digest, mime_type, image)
    values (target_spec, image_digest, kind, bytes)
    on conflict (spec_id) do update set
      digest = excluded.digest, mime_type = excluded.mime_type,
      image = excluded.image, updated_at = now()
    where cmf_sheet_renders.digest <> excluded.digest;
  return jsonb_build_object('status', 'ready', 'specId', target_spec, 'digest', image_digest);
end;
$$;
--> statement-breakpoint
revoke all on function public.sync_cmf_sheet_render(text,integer,text,text,uuid) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.sync_cmf_sheet_render(text,integer,text,text,uuid) to anon;
