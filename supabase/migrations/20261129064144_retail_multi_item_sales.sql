-- One sale document owns one journal and one line per distinct catalog item.
-- Stock and journal writes happen inside one RPC transaction.
create table public.retail_sales (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_date date not null,
  payment text not null check (payment in ('cash','credit')),
  amount bigint not null check (amount between 1 and 9007199254740991),
  journal_id uuid not null unique,
  credit_document_id uuid unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (id,business_id),
  foreign key (journal_id,business_id) references public.accounting_journals(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (credit_document_id,business_id) references public.accounting_credit_documents(id,business_id)
    on delete no action deferrable initially deferred,
  check ((payment='cash' and credit_document_id is null) or
    (payment='credit' and credit_document_id is not null))
);

create table public.retail_sale_lines (
  sale_id uuid not null,
  business_id uuid not null,
  line_no integer not null check (line_no between 1 and 30),
  product_id uuid not null,
  sku text not null,
  product_name text not null,
  unit text not null,
  kind text not null check (kind in ('stock','service')),
  qty_milli bigint not null check (qty_milli between 1 and 1000000000000),
  unit_price bigint not null check (unit_price between 1 and 9007199254740991),
  amount bigint not null check (amount between 1 and 9007199254740991),
  movement_id uuid unique,
  primary key (sale_id,line_no),
  unique (sale_id,product_id),
  foreign key (sale_id,business_id) references public.retail_sales(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (product_id,business_id) references public.inventory_products(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (movement_id,business_id) references public.inventory_movements(id,business_id)
    on delete no action deferrable initially deferred,
  check ((kind='stock' and movement_id is not null) or
    (kind='service' and movement_id is null))
);
create index retail_sales_business_date_idx on public.retail_sales(business_id,sale_date,id);
create index retail_sale_lines_product_idx on public.retail_sale_lines(business_id,product_id);

alter table public.retail_sales enable row level security;
alter table public.retail_sale_lines enable row level security;
revoke all on public.retail_sales,public.retail_sale_lines from anon,authenticated;
grant select on public.retail_sales,public.retail_sale_lines to authenticated;
create policy "Owner reads retail sales" on public.retail_sales for select to authenticated
  using (exists(select 1 from public.businesses b where b.id=business_id and b.owner_id=(select auth.uid())));
create policy "Owner reads retail sale lines" on public.retail_sale_lines for select to authenticated
  using (exists(select 1 from public.businesses b where b.id=business_id and b.owner_id=(select auth.uid())));

-- The existing journal writer checks the actor and every balanced line. A manager
-- can post this source only when the deferred document guard succeeds.
create or replace function public.post_accounting_journal(
  p_business_id uuid,p_entry_date date,p_source_type text,p_source_id text,
  p_description text,p_lines jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_journal_id uuid; v_line jsonb; v_account_id uuid; v_code text;
  v_debit bigint; v_credit bigint; v_total_debit numeric:=0;
  v_total_credit numeric:=0; v_line_no integer:=0;
begin
  if (select auth.uid()) is null or not exists(
    select 1 from public.businesses b where b.id=p_business_id and
      (b.owner_id=(select auth.uid()) or (p_source_type in ('stock_sale','retail_sale') and exists(
        select 1 from public.business_members m where m.business_id=b.id
          and m.user_id=(select auth.uid()) and m.role='manager')))
  ) then raise exception 'Owner or authorized cashier required' using errcode='42501'; end if;
  if p_entry_date is null or p_entry_date>(now() at time zone 'Asia/Jakarta')::date
    or length(btrim(coalesce(p_source_type,''))) not between 1 and 40
    or length(btrim(coalesce(p_source_id,''))) not between 1 and 100
    or length(btrim(coalesce(p_description,''))) not between 1 and 250
    or p_lines is null or jsonb_typeof(p_lines)<>'array'
    or jsonb_array_length(p_lines) not between 2 and 200 then
    raise exception 'Invalid journal metadata or lines' using errcode='22023';
  end if;
  insert into public.accounting_journals(business_id,entry_date,source_type,source_id,description,created_by)
  values(p_business_id,p_entry_date,btrim(p_source_type),btrim(p_source_id),btrim(p_description),(select auth.uid()))
  returning id into v_journal_id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_line_no:=v_line_no+1; v_code:=v_line->>'accountCode';
    if jsonb_typeof(v_line)<>'object' or v_code is null
      or jsonb_typeof(v_line->'debit')<>'number' or jsonb_typeof(v_line->'credit')<>'number'
      or (v_line->>'debit') !~ '^[0-9]+$' or (v_line->>'credit') !~ '^[0-9]+$' then
      raise exception 'Invalid journal line' using errcode='22023'; end if;
    v_debit:=(v_line->>'debit')::bigint; v_credit:=(v_line->>'credit')::bigint;
    if (v_debit<=0 and v_credit<=0) or (v_debit>0 and v_credit>0)
      or v_debit>9007199254740991 or v_credit>9007199254740991 then
      raise exception 'Each line requires one positive side' using errcode='22023'; end if;
    select a.id into v_account_id from public.accounting_accounts a
      where a.business_id=p_business_id and a.code=v_code and a.active;
    if v_account_id is null then raise exception 'Account missing or inactive' using errcode='23503'; end if;
    insert into public.accounting_journal_lines(business_id,journal_id,account_id,line_no,debit,credit)
    values(p_business_id,v_journal_id,v_account_id,v_line_no,v_debit,v_credit);
    v_total_debit:=v_total_debit+v_debit; v_total_credit:=v_total_credit+v_credit;
    v_account_id:=null;
  end loop;
  if v_total_debit<>v_total_credit or v_total_debit>9007199254740991 then
    raise exception 'Journal is unbalanced or exceeds safe range' using errcode='23514'; end if;
  return v_journal_id;
end; $$;

create function private.require_retail_sale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.source_type<>'retail_sale' then return null; end if;
  if new.source_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}$'
    or not exists(select 1 from public.retail_sales s where s.id=new.source_id::uuid
      and s.business_id=new.business_id and s.journal_id=new.id and s.created_by=new.created_by)
    or not exists(select 1 from public.retail_sale_lines l where l.sale_id=new.source_id::uuid
      and l.business_id=new.business_id) then
    raise exception 'Retail journal needs its document and lines' using errcode='23514'; end if;
  return null;
end; $$;
create constraint trigger require_retail_sale_after_journal
after insert on public.accounting_journals deferrable initially deferred
for each row execute function private.require_retail_sale();
revoke all on function private.require_retail_sale() from public,anon,authenticated;

create function public.post_retail_sale(p_business_id uuid,p_sale_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_role text; v_date date; v_payment text; v_cash_code text; v_control_code text;
  v_contact_id uuid; v_contact_name text; v_document_no text; v_due_date date;
  v_book_date date; v_item jsonb; v_product public.inventory_products%rowtype;
  v_qty bigint; v_price bigint; v_amount bigint; v_cost bigint;
  v_total numeric:=0; v_lines jsonb:='[]'::jsonb; v_journal_lines jsonb:='[]'::jsonb;
  v_journal_id uuid; v_line_no integer:=0; v_movement_id uuid;
  v_first_revenue_id uuid; v_cash_id uuid; v_control_id uuid;
  v_gl numeric; v_stock numeric; v_new_qty bigint; v_new_value bigint;
  v_existing public.retail_sales%rowtype;
begin
  if (select auth.uid()) is null or p_business_id is null or p_sale_id is null
    or p_payload is null or jsonb_typeof(p_payload)<>'object' then
    raise exception 'Invalid retail sale' using errcode='22023'; end if;
  select case when b.owner_id=(select auth.uid()) then 'owner' else m.role end into v_role
  from public.businesses b left join public.business_members m
    on m.business_id=b.id and m.user_id=(select auth.uid())
  where b.id=p_business_id;
  if v_role not in ('owner','manager') or v_role is null then
    raise exception 'Business access required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,31));
  select * into v_existing from public.retail_sales where id=p_sale_id and business_id=p_business_id;
  if found then
    if v_role='manager' and v_existing.created_by<>(select auth.uid()) then
      raise exception 'Sale access denied' using errcode='42501'; end if;
    return jsonb_build_object('journalId',v_existing.journal_id,
      'documentId',v_existing.credit_document_id);
  end if;
  if coalesce(p_payload->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
    or coalesce(p_payload->>'payment','') not in ('cash','credit')
    or jsonb_typeof(p_payload->'items')<>'array'
    or jsonb_array_length(p_payload->'items') not between 1 and 30 then
    raise exception 'Invalid sale date, payment, or items' using errcode='22023'; end if;
  v_date:=(p_payload->>'date')::date; v_payment:=p_payload->>'payment';
  if v_date>(now() at time zone 'Asia/Jakarta')::date or (v_role='manager' and v_payment<>'cash') then
    raise exception 'Sale date or payment not permitted' using errcode='42501'; end if;
  if v_payment='cash' then
    v_cash_code:=p_payload->>'cashAccountCode';
    select a.id into v_cash_id from public.accounting_accounts a
      where a.business_id=p_business_id and a.code=v_cash_code and a.role='cash' and a.active;
    if v_cash_id is null then raise exception 'Cash account missing' using errcode='23514'; end if;
  else
    v_control_code:=p_payload->>'controlAccountCode';
    v_document_no:=upper(btrim(coalesce(p_payload->>'documentNo','')));
    if coalesce(p_payload->>'contactId','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}$'
      or v_document_no !~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'
      or coalesce(p_payload->>'dueDate','') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Invalid credit fields' using errcode='22023'; end if;
    v_contact_id:=(p_payload->>'contactId')::uuid;
    v_due_date:=(p_payload->>'dueDate')::date;
    if v_due_date<v_date then raise exception 'Due date before sale' using errcode='22023'; end if;
    select c.name into v_contact_name from public.accounting_contacts c
      where c.id=v_contact_id and c.business_id=p_business_id and c.kind in ('customer','both');
    select a.id into v_control_id from public.accounting_accounts a
      where a.business_id=p_business_id and a.code=v_control_code and a.role='receivable' and a.active;
    if v_contact_name is null or v_control_id is null then
      raise exception 'Customer or receivable account missing' using errcode='23514'; end if;
  end if;
  select started_on into v_book_date from public.inventory_books where business_id=p_business_id;
  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_line_no:=v_line_no+1;
    if jsonb_typeof(v_item)<>'object'
      or coalesce(v_item->>'productId','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}$'
      or coalesce(v_item->>'qtyMilli','') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'unitPrice','') !~ '^[1-9][0-9]*$' then
      raise exception 'Invalid item' using errcode='22023'; end if;
    v_qty:=(v_item->>'qtyMilli')::bigint; v_price:=(v_item->>'unitPrice')::bigint;
    if v_qty>1000000000000 or v_price>9007199254740991 or
      exists(select 1 from jsonb_array_elements(v_lines) x
        where x->>'productId'=v_item->>'productId') then
      raise exception 'Quantity, price, or duplicate item invalid' using errcode='22023'; end if;
    v_amount:=round(v_qty::numeric*v_price::numeric/1000)::bigint;
    if v_amount<1 or v_amount>9007199254740991 then
      raise exception 'Item amount out of range' using errcode='22023'; end if;
    select * into v_product from public.inventory_products p
      where p.id=(v_item->>'productId')::uuid and p.business_id=p_business_id for update;
    if not found then raise exception 'Product missing' using errcode='23514'; end if;
    select a.code into strict v_cash_code from public.accounting_accounts a
      where a.id=v_product.revenue_account_id and a.business_id=p_business_id
        and a.role='revenue' and a.active;
    if v_first_revenue_id is null then v_first_revenue_id:=v_product.revenue_account_id; end if;
    v_cost:=0; v_movement_id:=null;
    if v_product.kind='stock' then
      if v_book_date is null or v_date<v_book_date or v_qty>v_product.qty_milli
        or exists(select 1 from public.inventory_movements m
          where m.business_id=p_business_id and m.product_id=v_product.id and m.event_date>v_date) then
        raise exception 'Stock unavailable or transaction date out of order' using errcode='23514'; end if;
      if not exists(select 1 from public.accounting_accounts a where a.id=v_product.inventory_account_id
        and a.business_id=p_business_id and a.role='inventory' and a.active)
        or not exists(select 1 from public.accounting_accounts a where a.id=v_product.cogs_account_id
          and a.business_id=p_business_id and a.role='cogs' and a.active) then
        raise exception 'Stock account missing' using errcode='23514'; end if;
      select coalesce(sum(l.debit::numeric-l.credit::numeric),0) into v_gl
        from public.accounting_journal_lines l where l.business_id=p_business_id
          and l.account_id=v_product.inventory_account_id;
      select coalesce(sum(p.stock_value::numeric),0) into v_stock
        from public.inventory_products p where p.business_id=p_business_id
          and p.inventory_account_id=v_product.inventory_account_id;
      if v_gl<>v_stock then raise exception 'Reconcile inventory GL' using errcode='23514'; end if;
      v_cost:=case when v_product.stock_value=0 then 0
        when v_qty=v_product.qty_milli then v_product.stock_value else
        least(round(v_product.stock_value::numeric*v_qty::numeric/v_product.qty_milli)::bigint,
          v_product.stock_value-1) end;
      v_new_qty:=v_product.qty_milli-v_qty; v_new_value:=v_product.stock_value-v_cost;
      if v_cost>0 then
        select a.code into strict v_control_code from public.accounting_accounts a
          where a.id=v_product.cogs_account_id and a.business_id=p_business_id;
        v_journal_lines:=v_journal_lines || jsonb_build_array(
          jsonb_build_object('accountCode',v_control_code,'debit',v_cost,'credit',0));
        select a.code into strict v_control_code from public.accounting_accounts a
          where a.id=v_product.inventory_account_id and a.business_id=p_business_id;
        v_journal_lines:=v_journal_lines || jsonb_build_array(
          jsonb_build_object('accountCode',v_control_code,'debit',0,'credit',v_cost));
      end if;
      v_movement_id:=gen_random_uuid();
    end if;
    select a.code into strict v_control_code from public.accounting_accounts a
      where a.id=v_product.revenue_account_id and a.business_id=p_business_id;
    v_journal_lines:=v_journal_lines || jsonb_build_array(
      jsonb_build_object('accountCode',v_control_code,'debit',0,'credit',v_amount));
    v_lines:=v_lines || jsonb_build_array(jsonb_build_object(
      'productId',v_product.id,'sku',v_product.sku,'name',v_product.name,
      'unit',v_product.unit,'kind',v_product.kind,'qtyMilli',v_qty,
      'unitPrice',v_price,'amount',v_amount,'cost',v_cost,
      'movementId',v_movement_id,'newQty',v_new_qty,'newValue',v_new_value));
    v_total:=v_total+v_amount;
  end loop;
  if v_total>9007199254740991 then raise exception 'Sale total exceeds safe range' using errcode='22023'; end if;
  -- The debit is one receipt/receivable; every item contributes its own revenue and HPP.
  v_journal_lines:=jsonb_build_array(jsonb_build_object(
    'accountCode',case when v_payment='cash' then p_payload->>'cashAccountCode' else
      p_payload->>'controlAccountCode' end,'debit',v_total::bigint,'credit',0)) || v_journal_lines;
  v_journal_id:=public.post_accounting_journal(p_business_id,v_date,'retail_sale',
    p_sale_id::text,'Penjualan kasir '||p_sale_id::text,v_journal_lines);
  if v_payment='credit' then
    insert into public.accounting_credit_documents(id,business_id,kind,contact_id,contact_name,
      document_no,issue_date,due_date,description,amount,recognition_account_id,
      control_account_id,journal_id,created_by)
    values(p_sale_id,p_business_id,'sale',v_contact_id,v_contact_name,v_document_no,
      v_date,v_due_date,'Penjualan kasir '||p_sale_id::text,v_total::bigint,
      v_first_revenue_id,v_control_id,v_journal_id,(select auth.uid()));
  end if;
  insert into public.retail_sales(id,business_id,sale_date,payment,amount,journal_id,
    credit_document_id,created_by)
  values(p_sale_id,p_business_id,v_date,v_payment,v_total::bigint,v_journal_id,
    case when v_payment='credit' then p_sale_id else null end,(select auth.uid()));
  v_line_no:=0;
  for v_item in select value from jsonb_array_elements(v_lines) loop
    v_line_no:=v_line_no+1;
    if v_item->>'kind'='stock' then
      update public.inventory_products set qty_milli=(v_item->>'newQty')::bigint,
        stock_value=(v_item->>'newValue')::bigint where id=(v_item->>'productId')::uuid;
      insert into public.inventory_movements(id,business_id,product_id,event_kind,event_date,
        qty_delta_milli,value_delta,qty_after_milli,value_after,journal_id,credit_document_id,created_by)
      values((v_item->>'movementId')::uuid,p_business_id,(v_item->>'productId')::uuid,'sale',v_date,
        -(v_item->>'qtyMilli')::bigint,-(v_item->>'cost')::bigint,
        (v_item->>'newQty')::bigint,(v_item->>'newValue')::bigint,v_journal_id,
        case when v_payment='credit' then p_sale_id else null end,(select auth.uid()));
    end if;
    insert into public.retail_sale_lines(sale_id,business_id,line_no,product_id,sku,product_name,
      unit,kind,qty_milli,unit_price,amount,movement_id)
    values(p_sale_id,p_business_id,v_line_no,(v_item->>'productId')::uuid,
      v_item->>'sku',v_item->>'name',v_item->>'unit',v_item->>'kind',
      (v_item->>'qtyMilli')::bigint,(v_item->>'unitPrice')::bigint,
      (v_item->>'amount')::bigint,(v_item->>'movementId')::uuid);
  end loop;
  return jsonb_build_object('journalId',v_journal_id,
    'documentId',case when v_payment='credit' then p_sale_id else null end);
end; $$;
revoke all on function public.post_retail_sale(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.post_retail_sale(uuid,uuid,jsonb) to authenticated;

create function public.get_retail_sale_receipt(p_business_id uuid,p_journal_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_sale public.retail_sales%rowtype; v_business_name text; v_cash_name text;
  v_items jsonb; v_cash numeric;
begin
  if (select auth.uid()) is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into v_sale from public.retail_sales s where s.business_id=p_business_id
    and s.journal_id=p_journal_id and s.payment='cash';
  if not found then raise exception 'Retail sale not found' using errcode='P0002'; end if;
  select b.name into v_business_name from public.businesses b where b.id=p_business_id
    and (b.owner_id=(select auth.uid()) or (v_sale.created_by=(select auth.uid()) and exists(
      select 1 from public.business_members m where m.business_id=b.id
        and m.user_id=(select auth.uid()) and m.role='manager')));
  if v_business_name is null then raise exception 'Receipt access denied' using errcode='42501'; end if;
  select coalesce(sum(l.debit),0),max(a.name) into v_cash,v_cash_name
    from public.accounting_journal_lines l join public.accounting_accounts a
      on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_id=p_journal_id and l.business_id=p_business_id and a.role='cash';
  if v_cash<>v_sale.amount then raise exception 'Receipt does not reconcile' using errcode='23514'; end if;
  select jsonb_agg(jsonb_build_object('name',l.product_name,'sku',l.sku,'unit',l.unit,
    'qtyMilli',l.qty_milli::text,'unitPrice',l.unit_price::text,'amount',l.amount::text)
    order by l.line_no) into v_items from public.retail_sale_lines l
    where l.sale_id=v_sale.id and l.business_id=p_business_id;
  return jsonb_build_object('journalId',p_journal_id,'businessName',v_business_name,
    'receiptNo','TRX-'||upper(left(replace(p_journal_id::text,'-',''),12)),
    'date',v_sale.sale_date,'description','Penjualan kasir',
    'cashName',v_cash_name,'amount',v_sale.amount::text,'items',v_items,'corrected',false);
end; $$;
revoke all on function public.get_retail_sale_receipt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_retail_sale_receipt(uuid,uuid) to authenticated;

-- The legacy single-item correction cannot reverse a whole basket safely.
create function private.block_partial_retail_correction()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.retail_sale_lines l
    where l.business_id=new.business_id and l.movement_id=new.original_movement_id) then
    raise exception 'Correct the complete retail sale, not one stock line' using errcode='23514';
  end if;
  return new;
end; $$;
create trigger block_partial_retail_correction_before_insert
before insert on public.accounting_inventory_corrections
for each row execute function private.block_partial_retail_correction();
revoke all on function private.block_partial_retail_correction() from public,anon,authenticated;

-- Product revenue uses the matching sale line; the whole journal would repeat per item.
create or replace function public.get_accounting_product_sales(
  p_business_id uuid, p_start date, p_end date
) returns table (
  product_id uuid, sku text, product_name text, unit text,
  quantity_milli text, revenue text, cogs text
) language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.businesses b where b.id = p_business_id and b.owner_id = (select auth.uid())
  ) then raise exception 'Only owner may read sales analytics' using errcode = '42501'; end if;
  if p_start is null or p_end is null or p_start > p_end
    or p_end > (now() at time zone 'Asia/Jakarta')::date
    or p_end - p_start > 366 then
    raise exception 'Invalid sales analytics period' using errcode = '22023';
  end if;
  return query
  select p.id, p.sku, p.name, p.unit,
    sum(-m.qty_delta_milli)::text,
    sum(coalesce(rl.amount, r.amount, 0))::text,
    sum(-m.value_delta)::text
  from public.inventory_movements m
  join public.inventory_products p on p.id = m.product_id and p.business_id = m.business_id
  left join public.accounting_credit_documents d
    on d.id = m.credit_document_id and d.business_id = m.business_id
  left join public.retail_sale_lines rl
    on rl.movement_id = m.id and rl.business_id = m.business_id
  left join lateral (
    select coalesce(sum(l.credit - l.debit), 0) as amount
    from public.accounting_journal_lines l
    join public.accounting_accounts a on a.id = l.account_id and a.business_id = l.business_id
    where l.journal_id = coalesce(d.journal_id, m.journal_id)
      and l.business_id = p_business_id and a.role = 'revenue'
  ) r on true
  where m.business_id = p_business_id and m.event_date between p_start and p_end
    and (m.event_kind = 'sale' or (m.event_kind = 'correction_reversal'
      and exists (select 1 from public.accounting_inventory_corrections c
        join public.inventory_movements original on original.id = c.original_movement_id
        where c.reversal_movement_id = m.id and original.event_kind = 'sale')))
  group by p.id, p.sku, p.name, p.unit
  order by sum(coalesce(rl.amount, r.amount, 0)) desc, p.sku
  limit 1000;
end;
$$;
revoke all on function public.get_accounting_product_sales(uuid, date, date) from public, anon, authenticated;
grant execute on function public.get_accounting_product_sales(uuid, date, date) to authenticated;


-- Treat multi-item cash sales as ordinary operating receipts.
create or replace function public.get_accounting_cash_workspace(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_opening bigint := 0;
  v_entries jsonb := '[]'::jsonb;
  v_obligations jsonb := '[]'::jsonb;
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.businesses b
      where b.id = p_business_id and (
        b.owner_id = (select auth.uid()) or exists (
          select 1 from public.business_members m
          where m.business_id = b.id and m.user_id = (select auth.uid())
        )
      )
  ) then
    raise exception 'Business access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.accounting_journals j where j.business_id = p_business_id) then
    return null;
  end if;

  select coalesce(sum(l.debit - l.credit), 0)::bigint into v_opening
  from public.accounting_journals j
  join public.accounting_journal_lines l on l.journal_id = j.id and l.business_id = j.business_id
  join public.accounting_accounts a on a.id = l.account_id and a.business_id = j.business_id
  where j.business_id = p_business_id and j.source_type = 'opening_balance' and a.role = 'cash';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'journalId', q.journal_id, 'date', q.entry_date, 'title', q.description,
    'category', q.source_type, 'type', case when q.debit > 0 then 'in' else 'out' end,
    'amount', case when q.debit > 0 then q.debit else q.credit end::text,
    'method', q.account_name,
    'nonRoutine', not (
      q.source_type in ('cash_sale', 'cash_expense', 'stock_purchase', 'stock_sale', 'retail_sale')
      or (q.source_type = 'correction_reversal' and exists (
        select 1 from public.accounting_corrections c
        join public.accounting_journals original on original.id = c.original_journal_id
        where c.reversal_journal_id = q.journal_id and c.business_id = p_business_id
          and original.source_type in ('cash_sale', 'cash_expense', 'stock_purchase', 'stock_sale', 'retail_sale')
      ))
    )
  ) order by q.entry_date desc, q.created_at desc, q.line_no), '[]'::jsonb)
  into v_entries
  from (
    select l.id, l.journal_id, l.debit, l.credit, l.line_no, j.entry_date, j.description,
      j.source_type, j.created_at, a.name as account_name
    from public.accounting_journal_lines l
    join public.accounting_journals j on j.id = l.journal_id and j.business_id = l.business_id
    join public.accounting_accounts a on a.id = l.account_id and a.business_id = l.business_id
    where l.business_id = p_business_id and a.role = 'cash' and j.source_type <> 'opening_balance'
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'kind', case when q.kind = 'sale' then 'piutang' else 'utang' end,
    'party', q.contact_name, 'description', q.description,
    'date', q.issue_date, 'dueDate', q.due_date,
    'amount', q.amount::text, 'settled', q.settled::text
  ) order by q.due_date, q.id), '[]'::jsonb)
  into v_obligations
  from (
    select d.id, d.kind, d.contact_name, d.description, d.issue_date,
      d.due_date, d.amount, coalesce(sum(p.amount), 0)::bigint as settled
    from public.accounting_credit_documents d
    left join public.accounting_credit_payments p
      on p.document_id = d.id and p.business_id = d.business_id
    where d.business_id = p_business_id
    group by d.id
  ) q;

  return jsonb_build_object(
    'openingBalance', v_opening::text,
    'entries', v_entries,
    'obligations', v_obligations
  );
end;
$$;

revoke all on function public.get_accounting_cash_workspace(uuid) from public, anon, authenticated;
grant execute on function public.get_accounting_cash_workspace(uuid) to authenticated;
