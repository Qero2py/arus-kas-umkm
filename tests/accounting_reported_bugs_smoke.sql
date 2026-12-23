-- Rollback-only check of the closing guard and assistant preference isolation.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
  ('a0000000-0000-4000-8000-0000000000e1','00000000-0000-0000-0000-000000000000',
   'authenticated','authenticated','reported-owner@example.invalid','',now(),now(),now()),
  ('a0000000-0000-4000-8000-0000000000e2','00000000-0000-0000-0000-000000000000',
   'authenticated','authenticated','reported-other@example.invalid','',now(),now(),now()),
  ('a0000000-0000-4000-8000-0000000000e3','00000000-0000-0000-0000-000000000000',
   'authenticated','authenticated','reported-manager@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name) values
  ('b0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e1','Reported bugs owner'),
  ('b0000000-0000-4000-8000-0000000000e2','a0000000-0000-4000-8000-0000000000e2','Reported bugs other');
insert into public.business_members(business_id,user_id,member_email) values
  ('b0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e3',
   'reported-manager@example.invalid');
insert into public.obligations(business_id,kind,party,description,due_date,amount)
values ('b0000000-0000-4000-8000-0000000000e2','utang','Usaha lain',
  'Tagihan lintas usaha',current_date+7,1000);
insert into public.transactions(business_id,entry_date,title,category,type,amount,method)
values ('b0000000-0000-4000-8000-0000000000e2',current_date,
  'Transaksi usaha lain','Uji','in',1000,'Tunai');
insert into public.accounting_fixed_asset_books(business_id,started_month,created_by)
values ('b0000000-0000-4000-8000-0000000000e1',
  date_trunc('month',(now() at time zone 'Asia/Jakarta')::date-interval '1 month')::date,
  'a0000000-0000-4000-8000-0000000000e1');

set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000000e1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000000e1';
  v_other uuid:='b0000000-0000-4000-8000-0000000000e2';
  v_previous date:=date_trunc('month',(now() at time zone 'Asia/Jakarta')::date-interval '1 month')::date;
begin
  perform public.post_accounting_journal(v_business,v_previous,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":100000,"credit":0},
      {"accountCode":"3100","debit":0,"credit":100000}]'::jsonb);
  begin
    perform public.close_accounting_period(v_business,v_previous);
    raise exception 'Month closed before asset depreciation';
  exception when check_violation then null;
  end;
  if exists(select 1 from public.accounting_period_closures where business_id=v_business) then
    raise exception 'Rejected close left a closure';
  end if;
  if public.run_fixed_asset_depreciation(v_business,v_previous)<>0 then
    raise exception 'Empty asset register posted depreciation';
  end if;
  perform public.close_accounting_period(v_business,v_previous);
  if not exists(select 1 from public.accounting_period_closures where business_id=v_business
    and period_month=v_previous) then
    raise exception 'Completed depreciation did not permit closing';
  end if;

  perform set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-0000000000e3',true);
  insert into public.assistant_preferences(business_id,user_id,display_name)
    values(v_business,'a0000000-0000-4000-8000-0000000000e3','Arus Uji');
  begin
    insert into public.assistant_preferences(business_id,user_id,display_name)
      values(v_other,'a0000000-0000-4000-8000-0000000000e3','Arus Salah');
    raise exception 'Manager wrote preferences in another business';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.assistant_preferences
    where user_id='a0000000-0000-4000-8000-0000000000e3')<>1 then
    raise exception 'Preference isolation failed';
  end if;
  if exists(select 1 from public.obligations where business_id=v_other)
    or exists(select 1 from public.transactions where business_id=v_other) then
    raise exception 'Manager read another business legacy cash data';
  end if;
  begin
    insert into public.obligations(business_id,kind,party,description,due_date,amount)
    values(v_other,'utang','Tidak sah','Tagihan lintas usaha',current_date+7,1000);
    raise exception 'Manager created another business obligation';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.transactions(business_id,entry_date,title,category,type,amount,method)
    values(v_other,current_date,'Tidak sah','Uji','in',1000,'Tunai');
    raise exception 'Manager created another business transaction';
  exception when insufficient_privilege then null;
  end;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_reported_bugs_smoke;
