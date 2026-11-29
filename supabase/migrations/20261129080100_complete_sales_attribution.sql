-- Optional customer attribution for paid retail sales is stored with the sale,
-- without creating a receivable or changing the posted journal.
create table public.retail_sale_customers (
  sale_id uuid primary key,
  business_id uuid not null,
  contact_id uuid not null,
  contact_name text not null,
  foreign key (sale_id,business_id) references public.retail_sales(id,business_id)
    on delete no action deferrable initially deferred,
  foreign key (contact_id,business_id) references public.accounting_contacts(id,business_id)
    on delete no action deferrable initially deferred
);
create index retail_sale_customers_contact_idx on public.retail_sale_customers
  (business_id,contact_id);
alter table public.retail_sale_customers enable row level security;
revoke all on public.retail_sale_customers from anon,authenticated;
grant select on public.retail_sale_customers to authenticated;
create policy "Owner reads attributed customers" on public.retail_sale_customers
for select to authenticated using (exists(select 1 from public.businesses b
  where b.id=business_id and b.owner_id=(select auth.uid())));

create function public.post_retail_sale_attributed(
  p_business_id uuid,p_sale_id uuid,p_payload jsonb,p_customer_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_existing public.retail_sales%rowtype; v_name text; v_result jsonb;
  v_old_customer uuid;
begin
  if (select auth.uid()) is null or p_business_id is null or p_sale_id is null
    or p_payload is null then
    raise exception 'Invalid attributed sale' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,31));
  select * into v_existing from public.retail_sales s
    where s.id=p_sale_id and s.business_id=p_business_id;
  if found then
    select c.contact_id into v_old_customer from public.retail_sale_customers c
      where c.sale_id=p_sale_id and c.business_id=p_business_id;
    if v_old_customer is distinct from p_customer_id then
      raise exception 'Sale customer cannot change on retry' using errcode='23505'; end if;
  end if;
  if p_customer_id is not null then
    if p_payload->>'payment'<>'cash' or not exists(select 1 from public.businesses b
      where b.id=p_business_id and b.owner_id=(select auth.uid())) then
      raise exception 'Only owner may attribute a cash customer' using errcode='42501'; end if;
    select c.name into v_name from public.accounting_contacts c
      where c.id=p_customer_id and c.business_id=p_business_id
        and c.kind in ('customer','both');
    if v_name is null then raise exception 'Customer missing' using errcode='23514'; end if;
  end if;
  v_result:=public.post_retail_sale(p_business_id,p_sale_id,p_payload);
  if v_existing.id is null and p_customer_id is not null then
    insert into public.retail_sale_customers(sale_id,business_id,contact_id,contact_name)
      values(p_sale_id,p_business_id,p_customer_id,v_name);
  end if;
  return v_result;
end; $$;
revoke all on function public.post_retail_sale_attributed(uuid,uuid,jsonb,uuid)
  from public,anon,authenticated;
grant execute on function public.post_retail_sale_attributed(uuid,uuid,jsonb,uuid)
  to authenticated;

-- Service lines have no inventory movement; aggregate them from retail sale lines.
create function public.get_accounting_service_sales(
  p_business_id uuid,p_start date,p_end date
) returns table (
  product_id uuid,sku text,product_name text,unit text,
  quantity_milli text,revenue text,cogs text
) language plpgsql stable security definer set search_path='' as $$
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may read sales analytics' using errcode='42501'; end if;
  if p_start is null or p_end is null or p_start>p_end
    or p_end>(now() at time zone 'Asia/Jakarta')::date or p_end-p_start>366 then
    raise exception 'Invalid sales analytics period' using errcode='22023'; end if;
  return query select l.product_id,l.sku,l.product_name,l.unit,
    sum(l.qty_milli)::text,sum(l.amount)::text,'0'::text
  from public.retail_sales s join public.retail_sale_lines l
    on l.sale_id=s.id and l.business_id=s.business_id
  where s.business_id=p_business_id and s.voided_at is null and l.kind='service'
    and s.sale_date between p_start and p_end
  group by l.product_id,l.sku,l.product_name,l.unit
  order by sum(l.amount) desc,l.sku limit 1000;
end; $$;
revoke all on function public.get_accounting_service_sales(uuid,date,date)
  from public,anon,authenticated;
grant execute on function public.get_accounting_service_sales(uuid,date,date) to authenticated;

create or replace function public.get_accounting_customer_sales(
  p_business_id uuid,p_start date,p_end date
) returns table (
  contact_id uuid,customer_name text,document_count bigint,revenue text
) language plpgsql stable security definer set search_path='' as $$
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may read sales analytics' using errcode='42501'; end if;
  if p_start is null or p_end is null or p_start>p_end
    or p_end>(now() at time zone 'Asia/Jakarta')::date or p_end-p_start>366 then
    raise exception 'Invalid sales analytics period' using errcode='22023'; end if;
  return query with sales as (
    select d.contact_id,d.contact_name,1::bigint as documents,d.amount::numeric as amount
    from public.accounting_credit_documents d
    join public.accounting_accounts a on a.id=d.recognition_account_id
      and a.business_id=d.business_id and a.role='revenue'
    where d.business_id=p_business_id and d.kind='sale' and d.voided_at is null
      and d.issue_date between p_start and p_end
    union all
    select c.contact_id,c.contact_name,1::bigint,s.amount::numeric
    from public.retail_sale_customers c join public.retail_sales s
      on s.id=c.sale_id and s.business_id=c.business_id
    where s.business_id=p_business_id and s.payment='cash' and s.voided_at is null
      and s.sale_date between p_start and p_end
  ) select x.contact_id,max(x.contact_name),sum(x.documents)::bigint,sum(x.amount)::text
    from sales x group by x.contact_id order by sum(x.amount) desc,max(x.contact_name)
    limit 1000;
end; $$;
revoke all on function public.get_accounting_customer_sales(uuid,date,date)
  from public,anon,authenticated;
grant execute on function public.get_accounting_customer_sales(uuid,date,date) to authenticated;
