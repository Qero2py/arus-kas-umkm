-- Multi-item stock purchases post one journal and a movement for each product.
create table public.stock_purchase_batches (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_date date not null,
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

create table public.stock_purchase_batch_lines (
  purchase_id uuid not null,
  business_id uuid not null,
  line_no integer not null check (line_no between 1 and 30),
  product_id uuid not null,
  sku text not null,
  product_name text not null,
  unit text not null,
  qty_milli bigint not null check (qty_milli between 1 and 1000000000000),
  unit_price bigint not null check (unit_price between 1 and 9007199254740991),
  amount bigint not null check (amount between 1 and 9007199254740991),
  movement_id uuid not null unique,
  primary key (purchase_id,line_no),
  unique (purchase_id,product_id),
  foreign key (purchase_id,business_id) references public.stock_purchase_batches(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (product_id,business_id) references public.inventory_products(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (movement_id,business_id) references public.inventory_movements(id,business_id)
    on delete no action deferrable initially deferred
);
create index stock_purchase_batches_business_date_idx
  on public.stock_purchase_batches(business_id,purchase_date,id);
create index stock_purchase_batch_lines_product_idx
  on public.stock_purchase_batch_lines(business_id,product_id);
alter table public.stock_purchase_batches enable row level security;
alter table public.stock_purchase_batch_lines enable row level security;
revoke all on public.stock_purchase_batches,public.stock_purchase_batch_lines from anon,authenticated;
grant select on public.stock_purchase_batches,public.stock_purchase_batch_lines to authenticated;
create policy "Owner reads stock purchase batches" on public.stock_purchase_batches
for select to authenticated using (exists(select 1 from public.businesses b
  where b.id=business_id and b.owner_id=(select auth.uid())));
create policy "Owner reads stock purchase batch lines" on public.stock_purchase_batch_lines
for select to authenticated using (exists(select 1 from public.businesses b
  where b.id=business_id and b.owner_id=(select auth.uid())));

create function private.require_stock_purchase_batch()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.source_type<>'stock_purchase_batch' then return null; end if;
  if new.source_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}$'
    or not exists(select 1 from public.stock_purchase_batches p
      where p.id=new.source_id::uuid and p.business_id=new.business_id
        and p.journal_id=new.id and p.created_by=new.created_by)
    or not exists(select 1 from public.stock_purchase_batch_lines l
      where l.purchase_id=new.source_id::uuid and l.business_id=new.business_id) then
    raise exception 'Purchase journal needs its document and lines' using errcode='23514'; end if;
  return null;
end; $$;
create constraint trigger require_stock_purchase_batch_after_journal
after insert on public.accounting_journals deferrable initially deferred
for each row execute function private.require_stock_purchase_batch();
revoke all on function private.require_stock_purchase_batch() from public,anon,authenticated;

create function public.get_purchase_catalog(p_business_id uuid,p_query text default '')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_products jsonb; v_book_date date; v_query text:=btrim(coalesce(p_query,''));
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may see purchase catalog' using errcode='42501'; end if;
  if length(v_query)>80 then raise exception 'Search too long' using errcode='22023'; end if;
  select started_on into v_book_date from public.inventory_books where business_id=p_business_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'sku',q.sku,'name',q.name,
    'unit',q.unit,'purchase_price',q.purchase_price,'qty_milli',q.qty_milli)
    order by q.sku),'[]'::jsonb) into v_products from (
      select p.id,p.sku,p.name,p.unit,p.purchase_price,p.qty_milli
      from public.inventory_products p where p.business_id=p_business_id and p.kind='stock'
        and (v_query='' or position(lower(v_query) in lower(p.name))>0
          or position(lower(v_query) in lower(p.sku))>0)
      order by p.sku limit 30
    ) q;
  return jsonb_build_object('bookDate',v_book_date,'products',v_products);
end; $$;
revoke all on function public.get_purchase_catalog(uuid,text) from public,anon,authenticated;
grant execute on function public.get_purchase_catalog(uuid,text) to authenticated;

create function public.post_stock_purchase_batch(p_business_id uuid,p_purchase_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_date date; v_payment text; v_cash_code text; v_control_code text;
  v_cash_id uuid; v_control_id uuid; v_contact_id uuid; v_contact_name text;
  v_document_no text; v_due_date date; v_book_date date;
  v_item jsonb; v_product public.inventory_products%rowtype;
  v_qty bigint; v_price bigint; v_amount bigint; v_total numeric:=0;
  v_first_inventory_id uuid; v_inventory_code text; v_journal_id uuid;
  v_lines jsonb:='[]'::jsonb; v_journal_lines jsonb:='[]'::jsonb;
  v_line_no integer:=0; v_movement_id uuid; v_gl numeric; v_stock numeric;
  v_new_qty bigint; v_new_value bigint; v_existing public.stock_purchase_batches%rowtype;
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may purchase stock' using errcode='42501'; end if;
  if p_purchase_id is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then
    raise exception 'Invalid purchase' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,31));
  select * into v_existing from public.stock_purchase_batches
    where id=p_purchase_id and business_id=p_business_id;
  if found then return jsonb_build_object('journalId',v_existing.journal_id,
    'documentId',v_existing.credit_document_id); end if;
  if coalesce(p_payload->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
    or coalesce(p_payload->>'payment','') not in ('cash','credit')
    or jsonb_typeof(p_payload->'items')<>'array'
    or jsonb_array_length(p_payload->'items') not between 1 and 30 then
    raise exception 'Invalid purchase date, payment, or items' using errcode='22023'; end if;
  v_date:=(p_payload->>'date')::date; v_payment:=p_payload->>'payment';
  select started_on into v_book_date from public.inventory_books where business_id=p_business_id;
  if v_book_date is null or v_date<v_book_date
    or v_date>(now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Stock is not active or date out of range' using errcode='23514'; end if;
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
      raise exception 'Invalid supplier credit details' using errcode='22023'; end if;
    v_contact_id:=(p_payload->>'contactId')::uuid;
    v_due_date:=(p_payload->>'dueDate')::date;
    if v_due_date<v_date then raise exception 'Due date before purchase' using errcode='22023'; end if;
    select c.name into v_contact_name from public.accounting_contacts c
      where c.id=v_contact_id and c.business_id=p_business_id and c.kind in ('supplier','both');
    select a.id into v_control_id from public.accounting_accounts a
      where a.business_id=p_business_id and a.code=v_control_code and a.role='payable' and a.active;
    if v_contact_name is null or v_control_id is null then
      raise exception 'Supplier or payable account missing' using errcode='23514'; end if;
  end if;
  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_line_no:=v_line_no+1;
    if jsonb_typeof(v_item)<>'object'
      or coalesce(v_item->>'productId','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}$'
      or coalesce(v_item->>'qtyMilli','') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'unitPrice','') !~ '^[1-9][0-9]*$' then
      raise exception 'Invalid purchase line' using errcode='22023'; end if;
    v_qty:=(v_item->>'qtyMilli')::bigint; v_price:=(v_item->>'unitPrice')::bigint;
    if v_qty>1000000000000 or v_price>9007199254740991 or
      exists(select 1 from jsonb_array_elements(v_lines) x
        where x->>'productId'=v_item->>'productId') then
      raise exception 'Quantity, price, or duplicate product invalid' using errcode='22023'; end if;
    v_amount:=round(v_qty::numeric*v_price::numeric/1000)::bigint;
    if v_amount<1 or v_amount>9007199254740991 then
      raise exception 'Purchase line amount out of range' using errcode='22023'; end if;
    select * into v_product from public.inventory_products p
      where p.id=(v_item->>'productId')::uuid and p.business_id=p_business_id and p.kind='stock' for update;
    if not found then raise exception 'Stock product missing' using errcode='23514'; end if;
    if exists(select 1 from public.inventory_movements m where m.business_id=p_business_id
      and m.product_id=v_product.id and m.event_date>v_date) then
      raise exception 'Purchase date before later stock movement' using errcode='23514'; end if;
    select a.code into v_inventory_code from public.accounting_accounts a
      where a.id=v_product.inventory_account_id and a.business_id=p_business_id
        and a.role='inventory' and a.active;
    if v_inventory_code is null then raise exception 'Inventory account missing' using errcode='23514'; end if;
    if v_first_inventory_id is null then v_first_inventory_id:=v_product.inventory_account_id; end if;
    select coalesce(sum(l.debit::numeric-l.credit::numeric),0) into v_gl
      from public.accounting_journal_lines l where l.business_id=p_business_id
        and l.account_id=v_product.inventory_account_id;
    select coalesce(sum(p.stock_value::numeric),0) into v_stock
      from public.inventory_products p where p.business_id=p_business_id
        and p.inventory_account_id=v_product.inventory_account_id;
    if v_gl<>v_stock then raise exception 'Reconcile inventory GL' using errcode='23514'; end if;
    v_new_qty:=v_product.qty_milli+v_qty; v_new_value:=v_product.stock_value+v_amount;
    if v_new_qty>1000000000000 or v_new_value>9007199254740991 then
      raise exception 'Stock balance exceeds supported range' using errcode='22023'; end if;
    v_movement_id:=gen_random_uuid();
    v_journal_lines:=v_journal_lines || jsonb_build_array(jsonb_build_object(
      'accountCode',v_inventory_code,'debit',v_amount,'credit',0));
    v_lines:=v_lines || jsonb_build_array(jsonb_build_object(
      'productId',v_product.id,'sku',v_product.sku,'name',v_product.name,
      'unit',v_product.unit,'qtyMilli',v_qty,'unitPrice',v_price,'amount',v_amount,
      'movementId',v_movement_id,'newQty',v_new_qty,'newValue',v_new_value));
    v_total:=v_total+v_amount;
  end loop;
  if v_total>9007199254740991 then raise exception 'Purchase total exceeds safe range' using errcode='22023'; end if;
  v_journal_lines:=v_journal_lines || jsonb_build_array(jsonb_build_object(
    'accountCode',case when v_payment='cash' then v_cash_code else v_control_code end,
    'debit',0,'credit',v_total::bigint));
  v_journal_id:=public.post_accounting_journal(p_business_id,v_date,'stock_purchase_batch',
    p_purchase_id::text,'Pembelian stok '||p_purchase_id::text,v_journal_lines);
  if v_payment='credit' then
    insert into public.accounting_credit_documents(id,business_id,kind,contact_id,contact_name,
      document_no,issue_date,due_date,description,amount,recognition_account_id,
      control_account_id,journal_id,created_by)
    values(p_purchase_id,p_business_id,'purchase',v_contact_id,v_contact_name,v_document_no,
      v_date,v_due_date,'Pembelian stok '||p_purchase_id::text,v_total::bigint,
      v_first_inventory_id,v_control_id,v_journal_id,(select auth.uid()));
  end if;
  insert into public.stock_purchase_batches(id,business_id,purchase_date,payment,amount,
    journal_id,credit_document_id,created_by)
  values(p_purchase_id,p_business_id,v_date,v_payment,v_total::bigint,v_journal_id,
    case when v_payment='credit' then p_purchase_id else null end,(select auth.uid()));
  v_line_no:=0;
  for v_item in select value from jsonb_array_elements(v_lines) loop
    v_line_no:=v_line_no+1;
    update public.inventory_products set qty_milli=(v_item->>'newQty')::bigint,
      stock_value=(v_item->>'newValue')::bigint where id=(v_item->>'productId')::uuid;
    insert into public.inventory_movements(id,business_id,product_id,event_kind,event_date,
      qty_delta_milli,value_delta,qty_after_milli,value_after,journal_id,credit_document_id,created_by)
    values((v_item->>'movementId')::uuid,p_business_id,(v_item->>'productId')::uuid,'purchase',v_date,
      (v_item->>'qtyMilli')::bigint,(v_item->>'amount')::bigint,
      (v_item->>'newQty')::bigint,(v_item->>'newValue')::bigint,v_journal_id,
      case when v_payment='credit' then p_purchase_id else null end,(select auth.uid()));
    insert into public.stock_purchase_batch_lines(purchase_id,business_id,line_no,product_id,
      sku,product_name,unit,qty_milli,unit_price,amount,movement_id)
    values(p_purchase_id,p_business_id,v_line_no,(v_item->>'productId')::uuid,
      v_item->>'sku',v_item->>'name',v_item->>'unit',
      (v_item->>'qtyMilli')::bigint,(v_item->>'unitPrice')::bigint,
      (v_item->>'amount')::bigint,(v_item->>'movementId')::uuid);
  end loop;
  return jsonb_build_object('journalId',v_journal_id,
    'documentId',case when v_payment='credit' then p_purchase_id else null end);
end; $$;
revoke all on function public.post_stock_purchase_batch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.post_stock_purchase_batch(uuid,uuid,jsonb) to authenticated;

create or replace function private.block_partial_retail_correction()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.retail_sale_lines l
    where l.business_id=new.business_id and l.movement_id=new.original_movement_id)
    or exists(select 1 from public.stock_purchase_batch_lines l
      where l.business_id=new.business_id and l.movement_id=new.original_movement_id) then
    raise exception 'Correct the complete trade document, not one stock line' using errcode='23514';
  end if;
  return new;
end; $$;

-- Cash projection treats a batch purchase as an ordinary stock expense.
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
      q.source_type in ('cash_sale', 'cash_expense', 'stock_purchase', 'stock_sale', 'retail_sale', 'stock_purchase_batch')
      or (q.source_type = 'correction_reversal' and exists (
        select 1 from public.accounting_corrections c
        join public.accounting_journals original on original.id = c.original_journal_id
        where c.reversal_journal_id = q.journal_id and c.business_id = p_business_id
          and original.source_type in ('cash_sale', 'cash_expense', 'stock_purchase', 'stock_sale', 'retail_sale', 'stock_purchase_batch')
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
