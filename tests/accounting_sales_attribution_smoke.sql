-- Read/write integration check rolls back every fixture and transaction.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('a0000000-0000-4000-8000-0000000001e1','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','sales-owner-smoke@example.invalid','',now(),now(),now()),
 ('a0000000-0000-4000-8000-0000000001e2','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','sales-manager-smoke@example.invalid','',now(),now(),now());
insert into public.businesses(id,owner_id,name)
values('b0000000-0000-4000-8000-0000000001e1','a0000000-0000-4000-8000-0000000001e1','Sales smoke');
insert into public.business_members(business_id,user_id,member_email)
values('b0000000-0000-4000-8000-0000000001e1','a0000000-0000-4000-8000-0000000001e2',
  'sales-manager-smoke@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='a0000000-0000-4000-8000-0000000001e1';
set local request.jwt.claim.role='authenticated';
do $$
declare
  v_business uuid:='b0000000-0000-4000-8000-0000000001e1';
  v_owner uuid:='a0000000-0000-4000-8000-0000000001e1';
  v_manager uuid:='a0000000-0000-4000-8000-0000000001e2';
  v_cash uuid:='e0000000-0000-4000-8000-0000000001e1';
  v_credit uuid:='e0000000-0000-4000-8000-0000000001e2';
  v_customer uuid; v_service uuid; v_today date:=(now() at time zone 'Asia/Jakarta')::date;
  v_customers record; v_services record;
begin
  perform public.post_accounting_journal(v_business,v_today,'opening_balance','initial','Saldo pembuka',
    '[{"accountCode":"1010","debit":100000,"credit":0},{"accountCode":"3100","debit":0,"credit":100000}]'::jsonb);
  v_service:=public.create_inventory_product(v_business,'service','SERVICE-ATTR','Jasa antar',
    'layanan',0,7000,0,null,null,'4200');
  insert into public.accounting_contacts(business_id,kind,name)
    values(v_business,'customer','Pelanggan A') returning id into v_customer;
  perform public.post_retail_sale_attributed(v_business,v_cash,jsonb_build_object(
    'date',v_today,'payment','cash','cashAccountCode','1010',
    'items',jsonb_build_array(jsonb_build_object('productId',v_service,
      'qtyMilli','1000','unitPrice','7000'))),v_customer);
  perform public.post_retail_sale_attributed(v_business,v_credit,jsonb_build_object(
    'date',v_today,'payment','credit','contactId',v_customer,'documentNo','ATTR-CREDIT',
    'dueDate',v_today,'controlAccountCode','1100',
    'items',jsonb_build_array(jsonb_build_object('productId',v_service,
      'qtyMilli','1000','unitPrice','9000'))),null);
  select * into v_customers from public.get_accounting_customer_sales(v_business,v_today,v_today);
  if v_customers.document_count<>2 or v_customers.revenue<>'16000' then
    raise exception 'Cash and credit customer sales did not combine'; end if;
  select * into v_services from public.get_accounting_service_sales(v_business,v_today,v_today);
  if v_services.quantity_milli<>'2000' or v_services.revenue<>'16000' then
    raise exception 'Service sales missing from analytics'; end if;
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  begin
    perform public.post_retail_sale_attributed(v_business,'e0000000-0000-4000-8000-0000000001e3',
      jsonb_build_object('date',v_today,'payment','cash','cashAccountCode','1010',
        'items',jsonb_build_array(jsonb_build_object('productId',v_service,
          'qtyMilli','1000','unitPrice','7000'))),v_customer);
    raise exception 'Manager attributed a customer';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform public.void_trade_document(v_business,v_cash,'sale',
    'c0000000-0000-4000-8000-0000000001e1',v_today,'Kasir salah pelanggan',true);
  select * into v_customers from public.get_accounting_customer_sales(v_business,v_today,v_today);
  select * into v_services from public.get_accounting_service_sales(v_business,v_today,v_today);
  if v_customers.document_count<>1 or v_customers.revenue<>'9000'
    or v_services.quantity_milli<>'1000' or v_services.revenue<>'9000' then
    raise exception 'Voided cash sale remains in analytics'; end if;
end; $$;
set constraints all immediate;
reset role;
rollback;
select 'passed' as accounting_sales_attribution_smoke;
