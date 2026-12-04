# Pizza Party Picks

A Hebrew RTL pizza ordering app for a shared party. Guests can choose available toppings, mark a pizza vegan, request an AI-powered random combination, submit an order, and see their own confirmation. Admins can mark orders ready, manage toppings, and reset the party behind a passcode gate.

## Supabase setup

Create `orders` and `toppings` tables in Supabase.

The `orders` table should contain:

- `id` UUID primary key with `gen_random_uuid()` default
- `guest_name` text
- `toppings` text array
- `vegan` boolean default `false`
- `ready` boolean default `false`
- `created_at` timestamptz default `now()`

The `toppings` table should contain `id`, `name`, `color`, and `created_at` columns.

Run `supabase_rls.sql` in the Supabase SQL Editor to enable row-level security and reload the schema. Enable Realtime for `orders` and `toppings`.

## Environment variables

Create `.env.local` locally and configure:

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase anonymous/publishable key
- `VITE_ADMIN_PASSCODE` — passcode for the admin UI
