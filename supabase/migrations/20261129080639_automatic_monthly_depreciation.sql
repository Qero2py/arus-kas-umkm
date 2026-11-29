-- Automation is opt-in so deployment never posts to an existing business
-- before its owner enables the feature.
create extension if not exists pg_cron with schema extensions;
alter table public.accounting_fixed_asset_books
  add column auto_depreciation_enabled boolean not null default false,
  add column auto_depreciation_checked_at timestamptz,
  add column auto_depreciation_error text;
alter table public.accounting_fixed_asset_depreciations
  add column automated boolean not null default false;

create function private.mark_automatic_depreciation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.automated:=current_setting('app.depreciation_automated',true)='true';
  return new;
end; $$;
create trigger mark_automatic_depreciation_before_insert
before insert on public.accounting_fixed_asset_depreciations
for each row execute function private.mark_automatic_depreciation();
revoke all on function private.mark_automatic_depreciation() from public,anon,authenticated;

create function public.set_fixed_asset_automatic_depreciation(
  p_business_id uuid,p_enabled boolean
) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_enabled is null or (select auth.uid()) is null or not exists(
    select 1 from public.businesses b where b.id=p_business_id
      and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may change asset automation' using errcode='42501'; end if;
  update public.accounting_fixed_asset_books
    set auto_depreciation_enabled=p_enabled,auto_depreciation_error=null
    where business_id=p_business_id;
  if not found then raise exception 'Asset register is not active' using errcode='23514'; end if;
end; $$;
revoke all on function public.set_fixed_asset_automatic_depreciation(uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.set_fixed_asset_automatic_depreciation(uuid,boolean)
  to authenticated;

-- Runs completed months in order. Each business has its own savepoint so one
-- unreconciled account does not prevent other businesses from being processed.
create function private.run_due_fixed_asset_depreciation()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_book record; v_month date; v_target date;
  v_previous_sub text:=current_setting('request.jwt.claim.sub',true);
  v_previous_auto text:=current_setting('app.depreciation_automated',true);
  v_done integer:=0; v_business_done integer;
begin
  v_target:=(date_trunc('month',now() at time zone 'Asia/Jakarta')
    - interval '1 month')::date;
  for v_book in select f.business_id,f.started_month,f.last_depreciated_month,b.owner_id
    from public.accounting_fixed_asset_books f join public.businesses b
      on b.id=f.business_id where f.auto_depreciation_enabled
    order by f.business_id loop
    begin
      v_business_done:=0;
      perform set_config('request.jwt.claim.sub',v_book.owner_id::text,true);
      perform set_config('app.depreciation_automated','true',true);
      v_month:=coalesce((v_book.last_depreciated_month+interval '1 month')::date,
        v_book.started_month);
      while v_month<=v_target loop
        perform public.run_fixed_asset_depreciation(v_book.business_id,v_month);
        v_business_done:=v_business_done+1;
        v_month:=(v_month+interval '1 month')::date;
      end loop;
      update public.accounting_fixed_asset_books
        set auto_depreciation_checked_at=now(),auto_depreciation_error=null
        where business_id=v_book.business_id;
      v_done:=v_done+v_business_done;
    exception when others then
      update public.accounting_fixed_asset_books
        set auto_depreciation_checked_at=now(),
          auto_depreciation_error=left(sqlerrm,250)
        where business_id=v_book.business_id;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub',coalesce(v_previous_sub,''),true);
  perform set_config('app.depreciation_automated',coalesce(v_previous_auto,''),true);
  return v_done;
end; $$;
revoke all on function private.run_due_fixed_asset_depreciation()
  from public,anon,authenticated;

-- pg_cron uses UTC here: 00:10 UTC is 07:10 WIB. Daily retries catch temporary
-- failures, while only completed Jakarta calendar months are eligible.
select cron.schedule('arus-monthly-fixed-asset-depreciation','10 0 * * *',
  'select private.run_due_fixed_asset_depreciation();');
