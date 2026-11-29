-- A whole-document void retains the original document, journal, and audit trail.
alter table public.retail_sales add column voided_at timestamptz;
alter table public.stock_purchase_batches add column voided_at timestamptz;
alter table public.accounting_credit_documents add column voided_at timestamptz;

create function private.guard_voided_credit_document()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.voided_at is not null then
    raise exception 'Voided credit document cannot be changed' using errcode='23514';
  end if;
  return new;
end; $$;
create trigger guard_voided_credit_document_before_update
before update on public.accounting_credit_documents
for each row execute function private.guard_voided_credit_document();
revoke all on function private.guard_voided_credit_document() from public,anon,authenticated;

create function private.guard_voided_credit_payment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.accounting_credit_documents d
    where d.id=new.document_id and d.business_id=new.business_id and d.voided_at is not null) then
    raise exception 'Voided credit document cannot receive payment' using errcode='23514';
  end if;
  return new;
end; $$;
create trigger guard_voided_credit_payment_before_insert
before insert on public.accounting_credit_payments
for each row execute function private.guard_voided_credit_payment();
revoke all on function private.guard_voided_credit_payment() from public,anon,authenticated;

create function public.void_trade_document(
  p_business_id uuid,p_document_id uuid,p_kind text,p_void_id uuid,
  p_void_date date,p_reason text,p_cash_return_confirmed boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_original_journal uuid; v_original_date date; v_payment text;
  v_already_voided timestamptz; v_reversal uuid; v_doc public.accounting_credit_documents%rowtype;
  v_movement public.inventory_movements%rowtype; v_product public.inventory_products%rowtype;
  v_latest uuid; v_expected_count integer; v_actual_count integer;
  v_before_qty bigint; v_before_value bigint;
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may void trade documents' using errcode='42501'; end if;
  if p_business_id is null or p_document_id is null or p_void_id is null
    or p_kind is null or p_kind not in ('sale','purchase') or p_void_date is null
    or p_void_date>(now() at time zone 'Asia/Jakarta')::date
    or length(btrim(coalesce(p_reason,''))) not between 10 and 500 then
    raise exception 'Invalid void request' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,31));
  if p_kind='sale' then
    select s.journal_id,s.sale_date,s.payment,s.voided_at
      into v_original_journal,v_original_date,v_payment,v_already_voided
    from public.retail_sales s where s.id=p_document_id and s.business_id=p_business_id for update;
  else
    select p.journal_id,p.purchase_date,p.payment,p.voided_at
      into v_original_journal,v_original_date,v_payment,v_already_voided
    from public.stock_purchase_batches p where p.id=p_document_id and p.business_id=p_business_id for update;
  end if;
  if v_original_journal is null then raise exception 'Trade document missing' using errcode='P0002'; end if;
  if v_already_voided is not null then
    select c.reversal_journal_id into v_reversal from public.accounting_corrections c
      where c.id=p_void_id and c.business_id=p_business_id
        and c.original_journal_id=v_original_journal;
    if v_reversal is not null then return v_reversal; end if;
    raise exception 'Trade document already voided' using errcode='23505';
  end if;
  if p_void_date<v_original_date or date_trunc('month',p_void_date)<>date_trunc('month',v_original_date)
    or (v_payment='cash' and p_cash_return_confirmed is distinct from true) then
    raise exception 'Void requires same open month and confirmed cash return' using errcode='23514'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,17));
  if exists(select 1 from public.accounting_period_closures c where c.business_id=p_business_id
    and c.period_month>=date_trunc('month',p_void_date)::date)
    or exists(select 1 from public.accounting_corrections c where c.business_id=p_business_id
      and c.original_journal_id=v_original_journal) then
    raise exception 'Period closed or document previously corrected' using errcode='23514'; end if;
  if v_payment='credit' then
    select * into v_doc from public.accounting_credit_documents d
      where d.id=p_document_id and d.business_id=p_business_id
        and d.kind=p_kind and d.journal_id=v_original_journal for update;
    if not found or v_doc.voided_at is not null or v_doc.effective_journal_id is not null
      or exists(select 1 from public.accounting_credit_payments p
        where p.business_id=p_business_id and p.document_id=p_document_id)
      or exists(select 1 from public.accounting_credit_document_revisions r
        where r.business_id=p_business_id and r.document_id=p_document_id) then
      raise exception 'Paid or revised credit document cannot be voided' using errcode='23514'; end if;
  end if;
  if p_kind='sale' then
    select count(*) into v_expected_count from public.retail_sale_lines l
      where l.sale_id=p_document_id and l.business_id=p_business_id and l.kind='stock';
  else
    select count(*) into v_expected_count from public.stock_purchase_batch_lines l
      where l.purchase_id=p_document_id and l.business_id=p_business_id;
  end if;
  select count(*) into v_actual_count from public.inventory_movements m
    where m.business_id=p_business_id and m.journal_id=v_original_journal
      and m.event_kind=p_kind;
  if v_actual_count<>v_expected_count then
    raise exception 'Stock movement count differs from document' using errcode='23514'; end if;
  for v_movement in select m.* from public.inventory_movements m
    where m.business_id=p_business_id and m.journal_id=v_original_journal
      and m.event_kind=p_kind order by m.posting_order loop
    select m.id into v_latest from public.inventory_movements m
      where m.business_id=p_business_id and m.product_id=v_movement.product_id
      order by m.posting_order desc limit 1;
    select * into v_product from public.inventory_products p
      where p.id=v_movement.product_id and p.business_id=p_business_id for update;
    if v_latest<>v_movement.id or v_product.qty_milli<>v_movement.qty_after_milli
      or v_product.stock_value<>v_movement.value_after then
      raise exception 'A later stock movement prevents whole-document void' using errcode='23514'; end if;
    v_before_qty:=v_movement.qty_after_milli-v_movement.qty_delta_milli;
    v_before_value:=v_movement.value_after-v_movement.value_delta;
    if v_before_qty not between 0 and 1000000000000
      or v_before_value not between 0 and 9007199254740991 then
      raise exception 'Prior stock state invalid' using errcode='23514'; end if;
  end loop;
  insert into public.accounting_corrections(id,business_id,original_journal_id,
    correction_date,reason,corrected_by)
  values(p_void_id,p_business_id,v_original_journal,p_void_date,btrim(p_reason),(select auth.uid()));
  v_reversal:=private.reverse_accounting_journal_for_correction(
    p_business_id,v_original_journal,p_void_id,p_void_date);
  update public.accounting_corrections set reversal_journal_id=v_reversal where id=p_void_id;
  for v_movement in select m.* from public.inventory_movements m
    where m.business_id=p_business_id and m.journal_id=v_original_journal
      and m.event_kind=p_kind order by m.posting_order loop
    v_before_qty:=v_movement.qty_after_milli-v_movement.qty_delta_milli;
    v_before_value:=v_movement.value_after-v_movement.value_delta;
    update public.inventory_products set qty_milli=v_before_qty,stock_value=v_before_value
      where id=v_movement.product_id and business_id=p_business_id;
    insert into public.inventory_movements(id,business_id,product_id,event_kind,event_date,
      qty_delta_milli,value_delta,qty_after_milli,value_after,journal_id,created_by)
    values(gen_random_uuid(),p_business_id,v_movement.product_id,'correction_reversal',p_void_date,
      -v_movement.qty_delta_milli,-v_movement.value_delta,v_before_qty,v_before_value,
      case when v_movement.value_delta=0 then null else v_reversal end,(select auth.uid()));
  end loop;
  if p_kind='sale' then
    update public.retail_sales set voided_at=now() where id=p_document_id and business_id=p_business_id;
  else
    update public.stock_purchase_batches set voided_at=now() where id=p_document_id and business_id=p_business_id;
  end if;
  if v_payment='credit' then
    update public.accounting_credit_documents set voided_at=now()
      where id=p_document_id and business_id=p_business_id;
  end if;
  return v_reversal;
end; $$;
revoke all on function public.void_trade_document(uuid,uuid,text,uuid,date,text,boolean)
  from public,anon,authenticated;
grant execute on function public.void_trade_document(uuid,uuid,text,uuid,date,text,boolean)
  to authenticated;

-- Canceled sale lines no longer contribute to operational product sales.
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
  left join public.retail_sales rs on rs.id=rl.sale_id and rs.business_id=rl.business_id
  left join lateral (
    select coalesce(sum(l.credit - l.debit), 0) as amount
    from public.accounting_journal_lines l
    join public.accounting_accounts a on a.id = l.account_id and a.business_id = l.business_id
    where l.journal_id = coalesce(d.journal_id, m.journal_id)
      and l.business_id = p_business_id and a.role = 'revenue'
  ) r on true
  where m.business_id = p_business_id and m.event_date between p_start and p_end
    and (rs.id is null or rs.voided_at is null)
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



-- Canceled invoices no longer contribute to customer revenue rankings.
create or replace function public.get_accounting_customer_sales(
  p_business_id uuid, p_start date, p_end date
) returns table (
  contact_id uuid, customer_name text, document_count bigint, revenue text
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
  select d.contact_id, d.contact_name, count(*)::bigint, sum(d.amount)::text
  from public.accounting_credit_documents d
  join public.accounting_accounts a on a.id = d.recognition_account_id
    and a.business_id = d.business_id and a.role = 'revenue'
  where d.business_id = p_business_id and d.kind = 'sale'
    and d.voided_at is null
    and d.issue_date between p_start and p_end
  group by d.contact_id, d.contact_name
  order by sum(d.amount) desc, d.contact_name
  limit 1000;
end;
$$;
revoke all on function public.get_accounting_customer_sales(uuid, date, date) from public, anon, authenticated;
grant execute on function public.get_accounting_customer_sales(uuid, date, date) to authenticated;

-- Canceled credit documents are removed from active obligations.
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
    where d.business_id = p_business_id and d.voided_at is null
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

-- Owners and cashiers see a clear cancellation mark on old receipts.
create or replace function public.get_retail_sale_receipt(p_business_id uuid,p_journal_id uuid)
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
    'cashName',v_cash_name,'amount',v_sale.amount::text,'items',v_items,
    'corrected',false,'voided',v_sale.voided_at is not null,'saleId',v_sale.id);
end; $$;
revoke all on function public.get_retail_sale_receipt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_retail_sale_receipt(uuid,uuid) to authenticated;

