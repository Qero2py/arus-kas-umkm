-- Runs with migrations in one transaction and leaves no production data.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values('a0000000-0000-4000-8000-0000000001f1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','auto-asset-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000001f1','a0000000-0000-4000-8000-0000000001f1','Auto asset smoke');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000001f1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000001f1';
  v_prior_month date:=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date;
begin
  perform public.post_accounting_journal(v_business,v_prior_month,'opening_balance','initial',
    'Saldo pembuka aset','[{"accountCode":"1500","debit":120000,"credit":0},
      {"accountCode":"3100","debit":0,"credit":120000}]'::jsonb);
  perform public.register_fixed_asset(v_business,'d0000000-0000-4000-8000-0000000001f1',
    jsonb_build_object('sourceKind','opening','category','equipment',
      'assetCode','AUTO-001','name','Mesin otomatis','acquiredOn',v_prior_month,
      'readyOn',v_prior_month,'cost','120000','initialAccumulated','0',
      'lifeMonths','12','assetAccountCode','1500','accumulatedAccountCode','1590',
      'expenseAccountCode','6200'));
  perform public.activate_fixed_assets(v_business);
  perform public.set_fixed_asset_automatic_depreciation(v_business,true);
end; $$;
reset role;
-- Align the fixture's register start with the prior-month opening journal.
-- Real businesses retain their own validated activation month.
update public.accounting_fixed_asset_books
set started_month=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date
where business_id='b0000000-0000-4000-8000-0000000001f1';
update public.accounting_fixed_assets
set depreciation_start_month=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date,
  remaining_months=12
where business_id='b0000000-0000-4000-8000-0000000001f1';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000001f1';
  v_prior_month date:=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date;
  v_count integer;
begin
  v_count:=private.run_due_fixed_asset_depreciation();
  if v_count<>1 then raise exception 'Scheduled depreciation did not process due month'; end if;
  if (select last_depreciated_month from public.accounting_fixed_asset_books
      where business_id=v_business)<>v_prior_month then
    raise exception 'Scheduled book month wrong'; end if;
  if (select accumulated from public.accounting_fixed_assets
      where business_id=v_business)<>10000 then
    raise exception 'Scheduled depreciation amount wrong'; end if;
  if not exists(select 1 from public.accounting_fixed_asset_depreciations
      where business_id=v_business and automated) then
    raise exception 'Scheduled depreciation lacks automation audit mark'; end if;
  if private.run_due_fixed_asset_depreciation()<>0
    or (select count(*) from public.accounting_fixed_asset_depreciations
      where business_id=v_business)<>1 then
    raise exception 'Scheduled depreciation duplicated journal'; end if;
  if (select auto_depreciation_error from public.accounting_fixed_asset_books
      where business_id=v_business) is not null then
    raise exception 'Scheduled depreciation recorded an error'; end if;
end; $$;
set constraints all immediate;
rollback;
select 'passed' as accounting_auto_depreciation_smoke;
