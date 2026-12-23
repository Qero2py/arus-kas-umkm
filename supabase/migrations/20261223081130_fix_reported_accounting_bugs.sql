-- Fixes for the accounting defects reported on 23 December 2026.
-- Existing closed periods with missing depreciation need a separate audited repair.
create or replace function public.close_accounting_period(p_business_id uuid,p_month date) returns void
language plpgsql security definer set search_path='' as $$
declare v_first_month date; v_last_closed date; v_count integer; v_debit numeric; v_credit numeric;
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only the business owner may close a period' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,17));
  if p_month is null or p_month<>date_trunc('month',p_month)::date
    or p_month>=date_trunc('month',now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Close a completed calendar month only' using errcode='22023';
  end if;
  select date_trunc('month',min(j.entry_date))::date into v_first_month
    from public.accounting_journals j where j.business_id=p_business_id;
  select max(c.period_month) into v_last_closed from public.accounting_period_closures c
    where c.business_id=p_business_id;
  if v_first_month is null or p_month<>coalesce((v_last_closed+interval '1 month')::date,v_first_month) then
    raise exception 'Close periods in order, beginning with the first journal month' using errcode='23514';
  end if;
  select count(distinct j.id)::integer,coalesce(sum(l.debit),0),coalesce(sum(l.credit),0)
    into v_count,v_debit,v_credit from public.accounting_journals j
    join public.accounting_journal_lines l on l.journal_id=j.id
    where j.business_id=p_business_id and j.entry_date>=p_month
      and j.entry_date<(p_month+interval '1 month')::date;
  if v_debit<>v_credit then raise exception 'The period journal is not balanced' using errcode='23514'; end if;
  if exists (select 1 from public.accounting_fixed_asset_books f
    where f.business_id=p_business_id and f.started_month<=p_month
      and (f.last_depreciated_month is null or f.last_depreciated_month<p_month)) then
    raise exception 'Run depreciation before closing' using errcode='23514';
  end if;
  insert into public.accounting_period_closures(business_id,period_month,journal_count,total_debit,total_credit,closed_by)
    values(p_business_id,p_month,v_count,v_debit,v_credit,(select auth.uid()));
end; $$;

create or replace function private.mark_automatic_depreciation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.automated:=coalesce(current_setting('app.depreciation_automated',true),'')='true';
  return new;
end; $$;

create or replace function public.correct_accounting_credit_document(
  p_business_id uuid,p_correction_id uuid,p_document_id uuid,p_correction_date date,
  p_reason text,p_amount bigint,p_due_date date,p_description text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_document public.accounting_credit_documents%rowtype;
  v_recognition_code text; v_recognition_role text; v_control_code text;
  v_paid numeric; v_original_journal uuid; v_reversal uuid; v_replacement uuid; v_lines jsonb;
begin
  if (select auth.uid()) is null or not exists(select 1 from public.businesses b
    where b.id=p_business_id and b.owner_id=(select auth.uid())) then
    raise exception 'Only owner may correct credit documents' using errcode='42501';
  end if;
  select * into v_document from public.accounting_credit_documents d
    where d.id=p_document_id and d.business_id=p_business_id for update;
  if not found then raise exception 'Credit document missing' using errcode='23514'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,17));
  if p_correction_id is null or p_correction_date is null
    or p_correction_date<v_document.issue_date
    or p_correction_date>(now() at time zone 'Asia/Jakarta')::date
    or date_trunc('month',p_correction_date)<>date_trunc('month',v_document.issue_date)
    or p_amount is null or p_amount not between 1 and 9007199254740991
    or p_due_date is null or p_due_date<v_document.issue_date
    or length(btrim(coalesce(p_description,''))) not between 1 and 250
    or length(btrim(coalesce(p_reason,''))) not between 10 and 500 then
    raise exception 'Invalid credit document correction' using errcode='22023';
  end if;
  if exists(select 1 from public.accounting_period_closures c where c.business_id=p_business_id
    and c.period_month>=date_trunc('month',p_correction_date)::date) then
    raise exception 'Accounting period is closed' using errcode='23514';
  end if;
  if exists(select 1 from public.retail_sales s
    where s.business_id=p_business_id and s.credit_document_id=p_document_id) then
    raise exception 'Itemized cashier invoices cannot be corrected here' using errcode='23514';
  end if;
  if exists(select 1 from public.inventory_movements m where m.credit_document_id=p_document_id)
    or exists(select 1 from public.accounting_fixed_assets a where a.credit_document_id=p_document_id) then
    raise exception 'Stock and asset documents need a domain-specific correction' using errcode='23514';
  end if;
  select a.code,a.role into v_recognition_code,v_recognition_role from public.accounting_accounts a
    where a.id=v_document.recognition_account_id and a.business_id=p_business_id and a.active;
  select a.code into v_control_code from public.accounting_accounts a
    where a.id=v_document.control_account_id and a.business_id=p_business_id and a.active;
  if v_recognition_code is null or v_control_code is null
    or (v_document.kind='sale' and v_recognition_role<>'revenue')
    or (v_document.kind='purchase' and v_recognition_role<>'expense') then
    raise exception 'Only ordinary revenue or expense documents can be corrected here' using errcode='23514';
  end if;
  select coalesce(sum(p.amount),0) into v_paid from public.accounting_credit_payments p
    where p.business_id=p_business_id and p.document_id=p_document_id;
  if p_amount<v_paid then raise exception 'New document amount is below payments' using errcode='23514'; end if;
  v_original_journal:=coalesce(v_document.effective_journal_id,v_document.journal_id);
  insert into public.accounting_corrections(id,business_id,original_journal_id,correction_date,reason,corrected_by)
    values(p_correction_id,p_business_id,v_original_journal,p_correction_date,btrim(p_reason),(select auth.uid()));
  v_reversal:=private.reverse_accounting_journal_for_correction(
    p_business_id,v_original_journal,p_correction_id,p_correction_date);
  v_lines:=case when v_document.kind='sale' then jsonb_build_array(
    jsonb_build_object('accountCode',v_control_code,'debit',p_amount,'credit',0),
    jsonb_build_object('accountCode',v_recognition_code,'debit',0,'credit',p_amount)) else jsonb_build_array(
    jsonb_build_object('accountCode',v_recognition_code,'debit',p_amount,'credit',0),
    jsonb_build_object('accountCode',v_control_code,'debit',0,'credit',p_amount)) end;
  v_replacement:=public.post_accounting_journal(p_business_id,p_correction_date,
    'credit_document_correction',p_correction_id::text,btrim(p_description),v_lines);
  update public.accounting_credit_documents set amount=p_amount,due_date=p_due_date,
    description=btrim(p_description),effective_journal_id=v_replacement where id=p_document_id;
  insert into public.accounting_credit_document_revisions
    (correction_id,business_id,document_id,old_amount,new_amount,old_due_date,new_due_date,
      old_description,new_description)
    values(p_correction_id,p_business_id,p_document_id,v_document.amount,p_amount,
      v_document.due_date,p_due_date,v_document.description,btrim(p_description));
  update public.accounting_corrections set reversal_journal_id=v_reversal,
    replacement_journal_id=v_replacement where id=p_correction_id;
  return v_replacement;
end; $$;

drop policy if exists "Account reads own assistant preferences" on public.assistant_preferences;
drop policy if exists "Account creates own assistant preferences" on public.assistant_preferences;
drop policy if exists "Account updates own assistant preferences" on public.assistant_preferences;

create policy "Account reads own assistant preferences"
on public.assistant_preferences for select to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = assistant_preferences.business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = assistant_preferences.business_id and m.user_id = (select auth.uid()))
  )
);

create policy "Account creates own assistant preferences"
on public.assistant_preferences for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = assistant_preferences.business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = assistant_preferences.business_id and m.user_id = (select auth.uid()))
  )
);

create policy "Account updates own assistant preferences"
on public.assistant_preferences for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = assistant_preferences.business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = assistant_preferences.business_id and m.user_id = (select auth.uid()))
  )
)
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = assistant_preferences.business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = assistant_preferences.business_id and m.user_id = (select auth.uid()))
  )
);

-- The same unqualified member comparison also affected legacy cash tables.
drop policy if exists "Manager reads obligations" on public.obligations;
drop policy if exists "Manager creates obligations" on public.obligations;
drop policy if exists "Manager reads transactions" on public.transactions;
drop policy if exists "Manager creates transactions" on public.transactions;
drop policy if exists "Manager corrects transactions" on public.transactions;

create policy "Manager reads obligations" on public.obligations
  for select to authenticated
  using (exists (select 1 from public.business_members m
    where m.business_id = obligations.business_id and m.user_id = (select auth.uid())));
create policy "Manager creates obligations" on public.obligations
  for insert to authenticated
  with check (exists (select 1 from public.business_members m
    where m.business_id = obligations.business_id and m.user_id = (select auth.uid())));

create policy "Manager reads transactions" on public.transactions
  for select to authenticated
  using (exists (select 1 from public.business_members m
    where m.business_id = transactions.business_id and m.user_id = (select auth.uid())));
create policy "Manager creates transactions" on public.transactions
  for insert to authenticated
  with check (exists (select 1 from public.business_members m
    where m.business_id = transactions.business_id and m.user_id = (select auth.uid())));
create policy "Manager corrects transactions" on public.transactions
  for update to authenticated
  using (exists (select 1 from public.business_members m
    where m.business_id = transactions.business_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.business_members m
    where m.business_id = transactions.business_id and m.user_id = (select auth.uid())));
