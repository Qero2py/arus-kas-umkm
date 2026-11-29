-- All fixtures and journals are rolled back after checking the manager role.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('a0000000-0000-4000-8000-0000000002a1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','stock-owner-smoke@example.invalid','',now(),now(),now()),
 ('a0000000-0000-4000-8000-0000000002a2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','stock-manager-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000002a1','a0000000-0000-4000-8000-0000000002a1','Manager stock smoke');
insert into public.business_members(business_id,user_id,member_email)
values('b0000000-0000-4000-8000-0000000002a1','a0000000-0000-4000-8000-0000000002a2',
  'stock-manager-smoke@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000002a1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000002a1';
  v_owner uuid:='a0000000-0000-4000-8000-0000000002a1';
  v_manager uuid:='a0000000-0000-4000-8000-0000000002a2';
  v_today date:=(now() at time zone 'Asia/Jakarta')::date;
  v_product uuid; v_purchase uuid:='d0000000-0000-4000-8000-0000000002a1';
  v_opname uuid:='d0000000-0000-4000-8000-0000000002a2';
  v_result jsonb; v_qty bigint; v_value bigint;
begin
  perform public.post_accounting_journal(v_business,v_today,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":200000,"credit":0},
      {"accountCode":"3100","debit":0,"credit":200000}]'::jsonb);
  v_product:=public.create_inventory_product(v_business,'stock','STAFF-STOCK','Barang staf',
    'pcs',5000,10000,0,'1200','5100','4100');
  perform public.activate_inventory(v_business,jsonb_build_array(
    jsonb_build_object('productId',v_product,'qtyMilli','0','value','0')));
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  if jsonb_array_length(public.get_purchase_catalog(v_business,'STAFF')->'products')<>1 then
    raise exception 'Manager cannot search purchase catalog'; end if;
  v_result:=public.post_stock_purchase_batch(v_business,v_purchase,jsonb_build_object(
    'date',v_today,'payment','cash','cashAccountCode','1010',
    'items',jsonb_build_array(jsonb_build_object(
      'productId',v_product,'qtyMilli','2000','unitPrice','5000'))));
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  if not exists(select 1 from public.accounting_journals j
    where j.id=(v_result->>'journalId')::uuid and j.created_by=v_manager) then
    raise exception 'Purchase journal lost manager identity'; end if;
  if not exists(select 1 from public.stock_purchase_batches p
    where p.id=v_purchase and p.created_by=v_manager) then
    raise exception 'Purchase document lost manager identity'; end if;
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  begin
    perform public.post_stock_purchase_batch(v_business,
      'd0000000-0000-4000-8000-0000000002a3',
      jsonb_build_object('date',v_today,'payment','credit'));
    raise exception 'Manager posted supplier credit';
  exception when insufficient_privilege then null; end;
  perform public.post_inventory_event(v_business,v_opname,jsonb_build_object(
    'kind','opname','productId',v_product,'date',v_today,'qtyMilli','1000',
    'amount','0','expenseAccountCode','6100'));
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  if not exists(select 1 from public.inventory_movements m
    where m.id=v_opname and m.created_by=v_manager) then
    raise exception 'Stock count lost manager identity'; end if;
  select qty_milli,stock_value into v_qty,v_value
    from public.inventory_products where id=v_product;
  if v_qty<>1000 or v_value<>5000 then raise exception 'Manager stock balance wrong'; end if;
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  begin
    perform public.get_accounting_trial_balance(v_business,v_today);
    raise exception 'Manager read trial balance';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  if not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
    where t.code='1200' and t.ending_debit='5000') then
    raise exception 'Inventory GL does not match manager stock count'; end if;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_manager_stock_smoke;
