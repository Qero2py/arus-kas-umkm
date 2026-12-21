-- Each login keeps its own assistant preferences within its current business.
create table public.assistant_preferences (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null default 'Arus'
    check (length(btrim(display_name)) between 2 and 24),
  tone text not null default 'friendly'
    check (tone in ('friendly', 'concise', 'formal')),
  business_kind text not null default 'general'
    check (business_kind in ('general', 'retail', 'food', 'service')),
  updated_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

alter table public.assistant_preferences enable row level security;
revoke all on public.assistant_preferences from anon, authenticated;
grant select, insert on public.assistant_preferences to authenticated;
grant update (display_name, tone, business_kind, updated_at)
  on public.assistant_preferences to authenticated;

create policy "Account reads own assistant preferences"
on public.assistant_preferences for select to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = business_id and m.user_id = (select auth.uid()))
  )
);

create policy "Account creates own assistant preferences"
on public.assistant_preferences for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = business_id and m.user_id = (select auth.uid()))
  )
);

create policy "Account updates own assistant preferences"
on public.assistant_preferences for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = business_id and m.user_id = (select auth.uid()))
  )
)
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.businesses b
      where b.id = business_id and b.owner_id = (select auth.uid()))
    or exists (select 1 from public.business_members m
      where m.business_id = business_id and m.user_id = (select auth.uid()))
  )
);
