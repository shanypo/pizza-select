-- Run this in the Supabase SQL Editor
alter table public.orders enable row level security;
alter table public.toppings enable row level security;

-- Guests (anon) may submit and view orders.
create policy "Guests can insert orders"
on public.orders
for insert
to anon
with check (true);

create policy "Guests can view orders"
on public.orders
for select
to anon
using (true);

-- Admins must be authenticated and carry app_metadata.admin = true.
create policy "Admins can update orders"
on public.orders
for update
to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean)
with check ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean);

create policy "Admins can delete orders"
on public.orders
for delete
to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean);

create policy "Everyone can view toppings"
on public.toppings
for select
to anon, authenticated
using (true);

create policy "Admins can insert toppings"
on public.toppings
for insert
to authenticated
with check ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean);

create policy "Admins can update toppings"
on public.toppings
for update
to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean)
with check ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean);

create policy "Admins can delete toppings"
on public.toppings
for delete
to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean);

notify pgrst, 'reload schema';
