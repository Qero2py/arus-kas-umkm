-- Read-only audit before and after the reported-bug migration.
-- Run with database administrator access on the intended project.

select c.business_id, c.period_month, f.started_month, f.last_depreciated_month
from public.accounting_period_closures c
join public.accounting_fixed_asset_books f on f.business_id = c.business_id
where f.started_month <= c.period_month
  and (f.last_depreciated_month is null or f.last_depreciated_month < c.period_month)
order by c.business_id, c.period_month;

select d.business_id, d.id as document_id, d.document_no, d.amount as document_amount,
  coalesce(sum(l.amount), 0) as item_total
from public.accounting_credit_documents d
join public.retail_sales s on s.credit_document_id = d.id and s.business_id = d.business_id
left join public.retail_sale_lines l on l.sale_id = s.id and l.business_id = s.business_id
group by d.business_id, d.id, d.document_no, d.amount
having d.amount <> coalesce(sum(l.amount), 0)
order by d.business_id, d.document_no;
