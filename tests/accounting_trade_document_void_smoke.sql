-- Production-safe rollback test for whole-document cancellation.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('a0000000-0000-4000-8000-0000000000f1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','void-owner-smoke@example.invalid','',now(),now(),now()),
 ('a0000000-0000-4000-8000-0000000000f2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','void-manager-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000000f1','a0000000-0000-4000-8000-0000000000f1','Trade void smoke');
insert into public.business_members(business_id,user_id,member_email)
values('b0000000-0000-4000-8000-0000000000f1','a0000000-0000-4000-8000-0000000000f2',
  'void-manager-smoke@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000000f1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000000f1';
  v_owner uuid:='a0000000-0000-4000-8000-0000000000f1';
  v_manager uuid:='a0000000-0000-4000-8000-0000000000f2';
  v_today date:=(now() at time zone 'Asia/Jakarta')::date;
  v_a uuid; v_b uuid; v_c uuid; v_service uuid; v_customer uuid; v_supplier uuid;
  v_purchase uuid:='d0000000-0000-4000-8000-0000000000f1';
  v_sale uuid:='e0000000-0000-4000-8000-0000000000f1';
  v_credit_sale uuid:='e0000000-0000-4000-8000-0000000000f2';
  v_credit_purchase uuid:='d0000000-0000-4000-8000-0000000000f2';
  v_receipt jsonb; v_workspace jsonb; v_sale_result jsonb; v_void_journal uuid;
  v_qty bigint; v_value bigint;
begin
  perform public.post_accounting_journal(v_business,v_today,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":300000,"credit":0},{"accountCode":"3100","debit":0,"credit":300000}]'::jsonb);
  v_a:=public.create_inventory_product(v_business,'stock','VOID-A','Barang A','pcs',5000,10000,0,'1200','5100','4100');
  v_b:=public.create_inventory_product(v_business,'stock','VOID-B','Barang B','pcs',3000,6000,0,'1200','5100','4100');
  v_c:=public.create_inventory_product(v_business,'stock','VOID-C','Barang C','pcs',4000,8000,0,'1200','5100','4100');
  v_service:=public.create_inventory_product(v_business,'service','VOID-S','Jasa','layanan',0,7000,0,null,null,'4200');
  perform public.activate_inventory(v_business,jsonb_build_array(
    jsonb_build_object('productId',v_a,'qtyMilli','0','value','0'),
    jsonb_build_object('productId',v_b,'qtyMilli','0','value','0'),
    jsonb_build_object('productId',v_c,'qtyMilli','0','value','0')));
  insert into public.accounting_contacts(business_id,kind,name)
    values(v_business,'customer','Pelanggan Batal') returning id into v_customer;
  insert into public.accounting_contacts(business_id,kind,name)
    values(v_business,'supplier','Pemasok Batal') returning id into v_supplier;

  perform public.post_stock_purchase_batch(v_business,v_purchase,jsonb_build_object(
    'date',v_today,'payment','cash','cashAccountCode','1010','items',jsonb_build_array(
      jsonb_build_object('productId',v_a,'qtyMilli','10000','unitPrice','5000'),
      jsonb_build_object('productId',v_b,'qtyMilli','10000','unitPrice','3000'))));
  v_sale_result:=public.post_retail_sale(v_business,v_sale,jsonb_build_object(
    'date',v_today,'payment','cash','cashAccountCode','1010','items',jsonb_build_array(
      jsonb_build_object('productId',v_a,'qtyMilli','2000','unitPrice','10000'),
      jsonb_build_object('productId',v_b,'qtyMilli','1000','unitPrice','6000'),
      jsonb_build_object('productId',v_service,'qtyMilli','1000','unitPrice','7000'))));
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  begin
    perform public.void_trade_document(v_business,v_sale,'sale',
      'c0000000-0000-4000-8000-0000000000f0',v_today,'Kasir salah harga',true);
    raise exception 'Manager canceled sale';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  begin
    perform public.void_trade_document(v_business,v_sale,'sale',
      'c0000000-0000-4000-8000-0000000000f0',v_today,'Kasir salah harga',false);
    raise exception 'Cash sale canceled without refund confirmation';
  exception when check_violation then null; end;
  v_void_journal:=public.void_trade_document(v_business,v_sale,'sale',
    'c0000000-0000-4000-8000-0000000000f1',v_today,'Kasir salah harga',true);
  if v_void_journal<>public.void_trade_document(v_business,v_sale,'sale',
    'c0000000-0000-4000-8000-0000000000f1',v_today,'Kasir salah harga',true) then
    raise exception 'Void retry duplicated reversal'; end if;
  v_receipt:=public.get_retail_sale_receipt(v_business,(v_sale_result->>'journalId')::uuid);
  if v_receipt->>'voided'<>'true' then raise exception 'Receipt still active'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_a;
  if v_qty<>10000 or v_value<>50000 then raise exception 'First sale stock not restored'; end if;
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_b;
  if v_qty<>10000 or v_value<>30000 then raise exception 'Second sale stock not restored'; end if;
  if exists(select 1 from public.get_accounting_product_sales(v_business,v_today,v_today) s
    where s.sku in ('VOID-A','VOID-B') and s.revenue<>'0') then
    raise exception 'Canceled sale still appears in product revenue'; end if;
  if not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
    where t.code='1010' and t.ending_debit='220000') then
    raise exception 'Cash refund was not reversed'; end if;
  begin
    perform public.void_trade_document(v_business,v_purchase,'purchase',
      'c0000000-0000-4000-8000-0000000000f2',v_today,'Pembelian dibatalkan',true);
    raise exception 'Earlier purchase canceled after later stock activity';
  exception when check_violation then null; end;

  perform public.post_stock_purchase_batch(v_business,'d0000000-0000-4000-8000-0000000000f3',
    jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
      'items',jsonb_build_array(jsonb_build_object('productId',v_c,
        'qtyMilli','2000','unitPrice','4000'))));
  perform public.void_trade_document(v_business,'d0000000-0000-4000-8000-0000000000f3','purchase',
    'c0000000-0000-4000-8000-0000000000f3',v_today,'Barang dikembalikan',true);
  select qty_milli,stock_value into v_qty,v_value from public.inventory_products where id=v_c;
  if v_qty<>0 or v_value<>0 then raise exception 'Cash purchase stock not restored'; end if;

  perform public.post_retail_sale(v_business,v_credit_sale,jsonb_build_object(
    'date',v_today,'payment','credit','contactId',v_customer,'documentNo','VOID-BON-1',
    'dueDate',v_today,'controlAccountCode','1100','items',jsonb_build_array(
      jsonb_build_object('productId',v_a,'qtyMilli','1000','unitPrice','12000'),
      jsonb_build_object('productId',v_service,'qtyMilli','1000','unitPrice','8000'))));
  perform public.void_trade_document(v_business,v_credit_sale,'sale',
    'c0000000-0000-4000-8000-0000000000f4',v_today,'Bon pelanggan batal',false);
  if not exists(select 1 from public.accounting_credit_documents d
    where d.id=v_credit_sale and d.voided_at is not null) then
    raise exception 'Credit sale still active'; end if;
  if exists(select 1 from public.get_accounting_customer_sales(v_business,v_today,v_today)) then
    raise exception 'Canceled invoice still appears in customer analytics'; end if;
  begin
    perform public.record_accounting_credit_payment(v_business,
      'f0000000-0000-4000-8000-0000000000f1',v_credit_sale,v_today,1000,'1010');
    raise exception 'Voided invoice accepted payment';
  exception when check_violation then null; end;

  perform public.post_stock_purchase_batch(v_business,v_credit_purchase,jsonb_build_object(
    'date',v_today,'payment','credit','contactId',v_supplier,'documentNo','VOID-BILL-1',
    'dueDate',v_today,'controlAccountCode','2100','items',jsonb_build_array(
      jsonb_build_object('productId',v_b,'qtyMilli','1000','unitPrice','4000'))));
  perform public.void_trade_document(v_business,v_credit_purchase,'purchase',
    'c0000000-0000-4000-8000-0000000000f5',v_today,'Tagihan pemasok batal',false);
  v_workspace:=public.get_accounting_cash_workspace(v_business);
  if jsonb_array_length(v_workspace->'obligations')<>0 then
    raise exception 'Canceled invoices remain in cash workspace'; end if;
  if not exists(select 1 from public.get_accounting_trial_balance(v_business,v_today) t
    where t.code='1200' and t.ending_debit='80000') then
    raise exception 'Inventory GL was not fully restored'; end if;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_trade_document_void_smoke;
