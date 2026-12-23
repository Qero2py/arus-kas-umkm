-- Transactional production smoke: all fixture rows and journals are rolled back.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('a0000000-0000-4000-8000-0000000000e1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','purchase-owner-smoke@example.invalid','',now(),now(),now()),
 ('a0000000-0000-4000-8000-0000000000e2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','purchase-manager-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e1','Purchase basket smoke');
insert into public.business_members(business_id,user_id,member_email)
values('b0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e2',
  'purchase-manager-smoke@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000000e1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000000e1';
  v_owner uuid:='a0000000-0000-4000-8000-0000000000e1';
  v_manager uuid:='a0000000-0000-4000-8000-0000000000e2';
  v_today date:=(now() at time zone 'Asia/Jakarta')::date;
  v_stock_a uuid; v_stock_b uuid; v_supplier uuid;
  v_cash_purchase uuid:='d0000000-0000-4000-8000-0000000000e1';
  v_credit_purchase uuid:='d0000000-0000-4000-8000-0000000000e2';
  v_catalog jsonb; v_result jsonb; v_again jsonb; v_count integer; v_movement uuid;
  v_qty bigint; v_value bigint; v_manager_purchased boolean:=false;
begin
  perform public.post_accounting_journal(v_business,v_today,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":200000,"credit":0},{"accountCode":"3100","debit":0,"credit":200000}]'::jsonb);
  v_stock_a:=public.create_inventory_product(v_business,'stock','BUY-A','Barang pembelian A','pcs',
    5000,10000,0,'1200','5100','4100');
  v_stock_b:=public.create_inventory_product(v_business,'stock','BUY-B','Barang pembelian B','pcs',
    3000,6000,0,'1200','5100','4100');
  perform public.activate_inventory(v_business,jsonb_build_array(
    jsonb_build_object('productId',v_stock_a,'qtyMilli','0','value','0'),
    jsonb_build_object('productId',v_stock_b,'qtyMilli','0','value','0')));
  v_catalog:=public.get_purchase_catalog(v_business,'BUY');
  if jsonb_array_length(v_catalog->'products')<>2 then raise exception 'Purchase catalog missing products'; end if;

  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  v_catalog:=public.get_purchase_catalog(v_business,'');
  if jsonb_array_length(v_catalog->'products')<>2 then
    raise exception 'Manager purchase catalog missing products'; end if;
  begin
    perform public.post_stock_purchase_batch(v_business,'d0000000-0000-4000-8000-0000000000ef',
      jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
        'items',jsonb_build_array(jsonb_build_object('productId',v_stock_a,
          'qtyMilli','1000','unitPrice','5000'))));
    v_manager_purchased:=true;
    raise exception 'Roll back manager purchase fixture';
  exception when raise_exception then
    if not v_manager_purchased then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);

  v_result:=public.post_stock_purchase_batch(v_business,v_cash_purchase,
    jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
      'items',jsonb_build_array(
        jsonb_build_object('productId',v_stock_a,'qtyMilli','10000','unitPrice','5000'),
        jsonb_build_object('productId',v_stock_b,'qtyMilli','10000','unitPrice','3000'))));
  v_again:=public.post_stock_purchase_batch(v_business,v_cash_purchase,
    jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
      'items',jsonb_build_array(jsonb_build_object('productId',v_stock_a,
        'qtyMilli','1000','unitPrice','5000'))));
  if v_result<>v_again then raise exception 'Retry duplicated purchase'; end if;
  select count(*) into v_count from public.inventory_movements
    where business_id=v_business and journal_id=(v_result->>'journalId')::uuid;
  if v_count<>2 then raise exception 'Purchase did not link both stock movements'; end if;
  select m.id into v_movement from public.inventory_movements m
    where m.business_id=v_business and m.journal_id=(v_result->>'journalId')::uuid
      and m.product_id=v_stock_a;
  begin
    perform public.correct_cash_inventory_event(v_business,
      'c0000000-0000-4000-8000-0000000000e1',v_movement,
      'c0000000-0000-4000-8000-0000000000e2',v_today,'Koreksi satu baris ditolak',
      jsonb_build_object('kind','purchase','productId',v_stock_a,'qtyMilli','10000',
        'amount','50000','payment','cash','cashAccountCode','1010'));
    raise exception 'Partial purchase correction was accepted';
  exception when check_violation then null; end;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_a;
  if v_qty<>10000 or v_value<>50000 then raise exception 'First stock purchase balance wrong'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_b;
  if v_qty<>10000 or v_value<>30000 then raise exception 'Second stock purchase balance wrong'; end if;

  insert into public.accounting_contacts(business_id,kind,name)
    values(v_business,'supplier','Pemasok Uji') returning id into v_supplier;
  v_result:=public.post_stock_purchase_batch(v_business,v_credit_purchase,
    jsonb_build_object('date',v_today,'payment','credit','contactId',v_supplier,
      'documentNo','FAKTUR-RETAIL-SMOKE','dueDate',v_today,'controlAccountCode','2100',
      'items',jsonb_build_array(
        jsonb_build_object('productId',v_stock_a,'qtyMilli','2000','unitPrice','6000'),
        jsonb_build_object('productId',v_stock_b,'qtyMilli','3000','unitPrice','4000'))));
  if (v_result->>'documentId')::uuid<>v_credit_purchase then
    raise exception 'Credit purchase document missing'; end if;
  if not exists(select 1 from public.accounting_credit_documents d
    where d.id=v_credit_purchase and d.amount=24000 and d.journal_id=(v_result->>'journalId')::uuid) then
    raise exception 'Supplier payable does not match journal'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_a;
  if v_qty<>12000 or v_value<>62000 then raise exception 'First final stock balance wrong'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_b;
  if v_qty<>13000 or v_value<>42000 then raise exception 'Second final stock balance wrong'; end if;
  if not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
    where t.code='1010' and t.ending_debit='120000')
    or not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
      where t.code='1200' and t.ending_debit='104000')
    or not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
      where t.code='2100' and t.ending_credit='24000') then
    raise exception 'Cash, inventory, or payable does not reconcile'; end if;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_multi_item_purchase_smoke;
