-- Run in a transaction. The fixture and every posted journal are rolled back.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('a0000000-0000-4000-8000-0000000000d1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','retail-owner-smoke@example.invalid','',now(),now(),now()),
 ('a0000000-0000-4000-8000-0000000000d2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','retail-manager-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000000d1','a0000000-0000-4000-8000-0000000000d1','Retail basket smoke');
insert into public.business_members(business_id,user_id,member_email)
values('b0000000-0000-4000-8000-0000000000d1','a0000000-0000-4000-8000-0000000000d2',
  'retail-manager-smoke@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000000d1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000000d1';
  v_owner uuid:='a0000000-0000-4000-8000-0000000000d1';
  v_manager uuid:='a0000000-0000-4000-8000-0000000000d2';
  v_today date:=(now() at time zone 'Asia/Jakarta')::date;
  v_stock_a uuid; v_stock_b uuid; v_service uuid; v_customer uuid;
  v_cash_sale uuid:='e0000000-0000-4000-8000-0000000000d1';
  v_credit_sale uuid:='e0000000-0000-4000-8000-0000000000d2';
  v_result jsonb; v_again jsonb; v_receipt jsonb; v_invoice jsonb;
  v_count integer; v_qty bigint; v_value bigint;
begin
  perform public.post_accounting_journal(v_business,v_today,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":200000,"credit":0},{"accountCode":"3100","debit":0,"credit":200000}]'::jsonb);
  v_stock_a:=public.create_inventory_product(v_business,'stock','BASKET-A','Barang A','pcs',
    5000,10000,0,'1200','5100','4100');
  v_stock_b:=public.create_inventory_product(v_business,'stock','BASKET-B','Barang B','pcs',
    3000,6000,0,'1200','5100','4100');
  v_service:=public.create_inventory_product(v_business,'service','BASKET-S','Jasa bungkus','layanan',
    0,7000,0,null,null,'4200');
  perform public.activate_inventory(v_business,jsonb_build_array(
    jsonb_build_object('productId',v_stock_a,'qtyMilli','0','value','0'),
    jsonb_build_object('productId',v_stock_b,'qtyMilli','0','value','0')));
  perform public.post_inventory_event(v_business,'d0000000-0000-4000-8000-0000000000d1',
    jsonb_build_object('kind','purchase','productId',v_stock_a,'date',v_today,
      'qtyMilli','10000','amount','50000','payment','cash','cashAccountCode','1010'));
  perform public.post_inventory_event(v_business,'d0000000-0000-4000-8000-0000000000d2',
    jsonb_build_object('kind','purchase','productId',v_stock_b,'date',v_today,
      'qtyMilli','10000','amount','30000','payment','cash','cashAccountCode','1010'));

  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  begin
    perform public.post_retail_sale(v_business,'e0000000-0000-4000-8000-0000000000df',
      jsonb_build_object('date',v_today,'payment','credit','items',jsonb_build_array(
        jsonb_build_object('productId',v_stock_a,'qtyMilli','1000','unitPrice','10000'))));
    raise exception 'Manager posted a credit sale';
  exception when insufficient_privilege then null; end;
  v_result:=public.post_retail_sale(v_business,v_cash_sale,
    jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010','items',jsonb_build_array(
      jsonb_build_object('productId',v_stock_a,'qtyMilli','2000','unitPrice','10000'),
      jsonb_build_object('productId',v_stock_b,'qtyMilli','1000','unitPrice','6000'),
      jsonb_build_object('productId',v_service,'qtyMilli','1000','unitPrice','7000'))));
  v_again:=public.post_retail_sale(v_business,v_cash_sale,
    jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010','items',jsonb_build_array(
      jsonb_build_object('productId',v_stock_a,'qtyMilli','2000','unitPrice','10000'))));
  if v_result<>v_again then raise exception 'Retry posted a duplicate sale'; end if;
  v_receipt:=public.get_retail_sale_receipt(v_business,(v_result->>'journalId')::uuid);
  if (v_receipt->>'amount')::bigint<>33000 or jsonb_array_length(v_receipt->'items')<>3 then
    raise exception 'Multi-item receipt is wrong'; end if;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  select count(*) into v_count from public.inventory_movements
    where business_id=v_business and journal_id=(v_result->>'journalId')::uuid;
  if v_count<>2 then raise exception 'Stock movements are not linked to one journal'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_a;
  if v_qty<>8000 or v_value<>40000 then raise exception 'First stock balance wrong'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_stock_b;
  if v_qty<>9000 or v_value<>27000 then raise exception 'Second stock balance wrong'; end if;

  insert into public.accounting_contacts(business_id,kind,name)
    values(v_business,'customer','Pelanggan Uji') returning id into v_customer;
  v_invoice:=public.post_retail_sale(v_business,v_credit_sale,
    jsonb_build_object('date',v_today,'payment','credit','contactId',v_customer,
      'documentNo','BON-RETAIL-SMOKE','dueDate',v_today,'controlAccountCode','1100',
      'items',jsonb_build_array(
        jsonb_build_object('productId',v_stock_a,'qtyMilli','1000','unitPrice','12000'),
        jsonb_build_object('productId',v_service,'qtyMilli','1000','unitPrice','8000'))));
  if (v_invoice->>'documentId')::uuid<>v_credit_sale then
    raise exception 'Credit invoice missing'; end if;
  if not exists(select 1 from public.accounting_credit_documents d
    where d.id=v_credit_sale and d.amount=20000 and d.journal_id=(v_invoice->>'journalId')::uuid) then
    raise exception 'Credit document and journal disagree'; end if;

  begin
    perform public.post_retail_sale(v_business,'e0000000-0000-4000-8000-0000000000de',
      jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
        'items',jsonb_build_array(
          jsonb_build_object('productId',v_stock_a,'qtyMilli','999000','unitPrice','10000'),
          jsonb_build_object('productId',v_stock_b,'qtyMilli','1000','unitPrice','6000'))));
    raise exception 'Oversold stock';
  exception when check_violation then null; end;
  select count(*) into v_count from public.retail_sales where business_id=v_business;
  if v_count<>2 then raise exception 'Failed sale left a document'; end if;
  if not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
    where t.code='1010' and t.ending_debit='153000')
    or not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
      where t.code='1200' and t.ending_debit='62000')
    or not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
      where t.code='1100' and t.ending_debit='20000')
    or not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
      where t.code='5100' and t.ending_debit='18000') then
    raise exception 'Cash, stock, receivable, or HPP does not reconcile'; end if;
  if not exists(select 1 from public.get_accounting_product_sales(v_business,v_today,v_today) s
    where s.sku='BASKET-A' and s.revenue='32000') then
    raise exception 'Product revenue repeated the whole basket'; end if;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_retail_multi_item_smoke;
