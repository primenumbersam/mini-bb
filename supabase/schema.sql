-- mini-bb Supabase Schema & RLS Setup
-- 실행 전 아래 배열의 'user1@example.com', 'user2@example.com' 한 곳만 실제 부부 2인 Google 이메일로 교체하세요.

create or replace function public.is_allowed_user()
returns boolean
language sql
stable
as $$
  select (auth.jwt() ->> 'email') = any (array[
    'primenumbersam@gmail.com',
    'laroeofficial@gmail.com'
  ]);
$$;

-- 1. 보드 테이블
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  owner_id uuid references auth.users(id) on delete cascade,
  is_shared boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- 2. 위젯 테이블
create table if not exists public.widgets (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  type text not null check (type in ('bookmarks', 'iframes', 'markdown', 'visuals', 'bases', 'rss')),
  x int not null default 0,
  y int not null default 0,
  w int not null default 4,
  h int not null default 4,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Realtime 활성화
alter publication supabase_realtime add table public.boards;
alter publication supabase_realtime add table public.widgets;

-- 4. API 권한 부여 및 RLS 활성화 (부부 2인 화이트리스트 + 비공개 보드 분리 정책)
grant usage on schema public to authenticated;
grant all on table public.boards, public.widgets to authenticated;
grant execute on function public.is_allowed_user() to authenticated;

alter table public.boards enable row level security;
alter table public.widgets enable row level security;

create policy "Allow whitelisted couple on boards"
on public.boards for all
using (
  public.is_allowed_user()
  and (is_shared = true or owner_id = auth.uid())
)
with check (
  public.is_allowed_user()
  and (is_shared = true or owner_id = auth.uid())
);

create policy "Allow whitelisted couple on widgets"
on public.widgets for all
using (
  exists (
    select 1 from public.boards b
    where b.id = widgets.board_id
      and public.is_allowed_user()
      and (b.is_shared = true or b.owner_id = auth.uid())
  )
)
with check (
  exists (
    select 1 from public.boards b
    where b.id = widgets.board_id
      and public.is_allowed_user()
      and (b.is_shared = true or b.owner_id = auth.uid())
  )
);

-- 5. Bases 위젯 첨부파일용 Private Storage 버킷 및 RLS 정책
insert into storage.buckets (id, name, public)
values ('bases', 'bases', false)
on conflict (id) do nothing;

create policy "Allow whitelisted couple on bases storage"
on storage.objects for all
using (
  bucket_id = 'bases'
  and public.is_allowed_user()
)
with check (
  bucket_id = 'bases'
  and public.is_allowed_user()
);
