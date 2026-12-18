do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('spec-renders', 'spec-renders', false, 5242880, array['image/png'])
  on conflict (id) do nothing;

  create policy spec_renders_read on storage.objects for select to authenticated using (
    bucket_id = 'spec-renders'
    and exists (
      select 1 from public.custom_specs
      where (custom_specs.id::text || '.png') = storage.objects.name
    )
  );
end;
$$;
