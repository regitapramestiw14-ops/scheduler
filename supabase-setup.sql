-- Jalankan sekali di Supabase: SQL Editor -> New query -> Run

create table if not exists public.jadwal_data (
  id         int primary key default 1 check (id = 1),
  json       text,
  version    int not null default 0,
  updated_by text,
  updated_at timestamptz
);

create table if not exists public.jadwal_snapshot (   -- cadangan otomatis harian (14 hari)
  day  date primary key,
  json text not null
);

create table if not exists public.jadwal_login_rl (   -- pembatas percobaan login
  ip       text primary key,
  n        int not null default 0,
  reset_at timestamptz not null
);

-- Kunci semua tabel: RLS aktif TANPA policy = anon/authenticated tidak bisa membaca atau menulis.
-- Hanya kunci rahasia (service role) di server Vercel yang bisa mengakses.
alter table public.jadwal_data     enable row level security;
alter table public.jadwal_snapshot enable row level security;
alter table public.jadwal_login_rl enable row level security;
revoke all on public.jadwal_data, public.jadwal_snapshot, public.jadwal_login_rl from anon, authenticated;

create or replace function public.save_jadwal(p_json text, p_base int, p_force boolean, p_by text)
returns table(r_ok boolean, r_version int, r_by text, r_at timestamptz)
language plpgsql set search_path = public as $$
declare cur public.jadwal_data%rowtype;
begin
  insert into public.jadwal_data(id) values (1) on conflict (id) do nothing;
  select * into cur from public.jadwal_data where id = 1 for update;
  if not p_force and cur.version <> p_base then
    return query select false, cur.version, cur.updated_by, cur.updated_at;
    return;
  end if;
  if cur.json is not null then
    insert into public.jadwal_snapshot(day, json) values (current_date, cur.json) on conflict (day) do nothing;
    delete from public.jadwal_snapshot where day < current_date - 14;
  end if;
  update public.jadwal_data
     set json = p_json, version = cur.version + 1, updated_by = p_by, updated_at = now()
   where id = 1;
  return query select true, cur.version + 1, p_by, now();
end $$;

create or replace function public.hit_login(p_ip text)
returns int language plpgsql set search_path = public as $$
declare c int;
begin
  insert into public.jadwal_login_rl(ip, n, reset_at) values (p_ip, 1, now() + interval '15 minutes')
  on conflict (ip) do update set
    n        = case when public.jadwal_login_rl.reset_at < now() then 1 else public.jadwal_login_rl.n + 1 end,
    reset_at = case when public.jadwal_login_rl.reset_at < now() then now() + interval '15 minutes' else public.jadwal_login_rl.reset_at end
  returning n into c;
  return c;
end $$;

revoke execute on function public.save_jadwal(text,int,boolean,text) from public, anon, authenticated;
revoke execute on function public.hit_login(text) from public, anon, authenticated;
grant  execute on function public.save_jadwal(text,int,boolean,text) to service_role;
grant  execute on function public.hit_login(text) to service_role;
