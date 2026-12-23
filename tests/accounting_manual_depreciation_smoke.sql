-- Manual depreciation must work before the automation setting has ever been set.
-- All fixture rows and journals are rolled back.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values('a0000000-0000-4000-8000-0000000001f2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','manual-asset-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000001f2','a0000000-0000-4000-8000-0000000001f2','Manual asset smoke');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000001f2';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000001f2';
  v_prior_month date:=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date;
begin
  perform public.post_accounting_journal(v_business,v_prior_month,'opening_balance','initial',
    'Saldo pembuka aset','[{"accountCode":"1500","debit":120000,"credit":0},
      {"accountCode":"3100","debit":0,"credit":120000}]'::jsonb);
  perform public.register_fixed_asset(v_business,'d0000000-0000-4000-8000-0000000001f2',
    jsonb_build_object('sourceKind','opening','category','equipment',
      'assetCode','MANUAL-001','name','Mesin manual','acquiredOn',v_prior_month,
      'readyOn',v_prior_month,'cost','120000','initialAccumulated','0',
      'lifeMonths','12','assetAccountCode','1500','accumulatedAccountCode','1590',
      'expenseAccountCode','6200'));
  perform public.activate_fixed_assets(v_business);
end; $$;
reset role;
-- Align the fixture's activation month with its prior-month opening journal.
update public.accounting_fixed_asset_books
set started_month=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date
where business_id='b0000000-0000-4000-8000-0000000001f2';
update public.accounting_fixed_assets
set depreciation_start_month=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date,
  remaining_months=12
where business_id='b0000000-0000-4000-8000-0000000001f2';
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000001f2';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000001f2';
  v_prior_month date:=(date_trunc('month',now() at time zone 'Asia/Jakarta')-interval '1 month')::date;
begin
  if current_setting('app.depreciation_automated',true) is not null then
    raise exception 'Automation setting was unexpectedly initialized';
  end if;
  if public.run_fixed_asset_depreciation(v_business,v_prior_month)<>1 then
    raise exception 'Manual depreciation did not post an asset';
  end if;
  if not exists(select 1 from public.accounting_fixed_asset_depreciations
    where business_id=v_business and period_month=v_prior_month
      and amount=10000 and automated=false) then
    raise exception 'Manual depreciation audit mark is wrong';
  end if;
end; $$;
set constraints all immediate;
rollback;
select 'passed' as accounting_manual_depreciation_smoke;
