-- SUB-VENDOR SALES filter: list everyone under me, even those with no orders.
-- Read-only. Safe to run more than once.
create or replace function public.my_downline_members()
returns table(seller_name text, seller_code text, seller_level integer, via text,
              all_orders bigint, paid_orders bigint)
language sql stable security definer set search_path to 'public' as $f$
  with recursive tree(id, lvl, path) as (
    select p.id, 1, array[p.id] from public.profiles p where p.parent_vendor_id = auth.uid()
    union all
    select c.id, t.lvl + 1, t.path || c.id
      from public.profiles c join tree t on c.parent_vendor_id = t.id
     where t.lvl < 10 and not (c.id = any (t.path))
  ),
  team(id, lvl) as (
    select p.id, 1 from public.profiles p where p.team_parent = auth.uid()
    union all
    select c.id, t.lvl + 1 from public.profiles c join team t on c.team_parent = t.id where t.lvl < 3
  ),
  members as (
    select distinct on (id) id, lvl, via from (
      select id, lvl, 'sub-vendor'::text as via from tree
      union all
      select id, lvl, 'team'::text from team
    ) x order by id, lvl
  )
  select p.full_name::text, p.vendor_id::text, m.lvl, m.via,
         (select count(*) from public.orders o where o.vendor_id = p.id),
         (select count(*) from public.orders o where o.vendor_id = p.id
            and o.status in ('paid', 'processed', 'delivered', 'completed'))
    from members m join public.profiles p on p.id = m.id
   where auth.uid() is not null
   order by 6 desc, p.full_name;
$f$;

grant execute on function public.my_downline_members() to authenticated;

select 'Sub-vendor list step done' as result;
