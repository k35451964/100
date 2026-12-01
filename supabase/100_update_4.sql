-- =====================================================================
-- 업데이트 4: 조사 노트·인과 사슬, 포스터 피드백, 프롬프트 칸
--   classroom_notes     학생마다 1줄: 1차시 조사 노트(요인·조사 내용·출처·증거 생물) + 2차시 인과 사슬(세 칸 + 근거)
--   classroom_reps      조마다 대표 인과 사슬 (누구의 사슬인지)
--   poster_feedback     포스터 피드백 (생태지도 닉네임과 함께 보임, 자유 형식)
--   classroom_posters.prompt  포스터를 만들 때 쓴 프롬프트
-- 사용법: SQL Editor → New query → 붙여넣고 [Run]. 여러 번 실행해도 안전합니다.
-- (100_setup.sql 을 새로 실행하는 경우에는 이미 들어 있어 따로 안 해도 됨)
-- =====================================================================

-- ---------- 포스터 프롬프트 ----------
alter table public.classroom_posters
    add column if not exists prompt text not null default '' check (char_length(prompt) <= 1500);

-- ---------- 조사 노트 · 인과 사슬 ----------
create table if not exists public.classroom_notes (
    classroom_id bigint      not null references public.classrooms (id) on delete cascade,
    user_id      uuid        not null default auth.uid() references auth.users (id) on delete cascade,
    nickname     text        not null default '',
    team         smallint,
    factor       text        not null default '' check (char_length(factor) <= 20),
    note         jsonb       not null default '{}'::jsonb,   -- { finding, source, species }
    chain        jsonb       not null default '{}'::jsonb,   -- { cause, causeBasis, change, changeBasis, effect, effectBasis }
    updated_at   timestamptz not null default now(),
    primary key (classroom_id, user_id),
    check (pg_column_size(note) <= 8000 and pg_column_size(chain) <= 8000)
);

-- 닉네임·조는 학반 명단에서 채움 (다른 사람 이름으로 쓰지 못하게)
create or replace function public.classroom_notes_fill()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    m record;
begin
    new.updated_at := now();
    select cm.nickname, cm.team into m from public.classroom_members cm
    where cm.classroom_id = new.classroom_id and cm.user_id = new.user_id;
    if found then
        new.nickname := coalesce(nullif(m.nickname, ''), '이름 없음');
        new.team := m.team;
    else
        new.nickname := '선생님';
        new.team := null;
    end if;
    return new;
end;
$$;
drop trigger if exists classroom_notes_fill on public.classroom_notes;
create trigger classroom_notes_fill before insert or update on public.classroom_notes
    for each row execute function public.classroom_notes_fill();

alter table public.classroom_notes enable row level security;
drop policy if exists "노트 보기" on public.classroom_notes;
create policy "노트 보기" on public.classroom_notes for select
    using (public.classroom_is_member(classroom_id) or public.classroom_is_teacher(classroom_id));
drop policy if exists "노트 쓰기" on public.classroom_notes;
create policy "노트 쓰기" on public.classroom_notes for insert to authenticated
    with check (user_id = auth.uid() and (public.classroom_is_member(classroom_id) or public.classroom_is_teacher(classroom_id)));
drop policy if exists "노트 바꾸기" on public.classroom_notes;
create policy "노트 바꾸기" on public.classroom_notes for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
drop policy if exists "노트 지우기" on public.classroom_notes;
create policy "노트 지우기" on public.classroom_notes for delete to authenticated
    using (user_id = auth.uid() or public.classroom_is_teacher(classroom_id));
grant select, insert, update, delete on public.classroom_notes to authenticated;

-- ---------- 조 대표 인과 사슬 ----------
create table if not exists public.classroom_reps (
    classroom_id bigint      not null references public.classrooms (id) on delete cascade,
    team         smallint    not null,
    user_id      uuid        not null,   -- 대표로 고른 사슬을 쓴 학생
    updated_at   timestamptz not null default now(),
    primary key (classroom_id, team)
);
alter table public.classroom_reps enable row level security;
drop policy if exists "대표 보기" on public.classroom_reps;
create policy "대표 보기" on public.classroom_reps for select
    using (public.classroom_is_member(classroom_id) or public.classroom_is_teacher(classroom_id));
drop policy if exists "대표 정하기" on public.classroom_reps;
create policy "대표 정하기" on public.classroom_reps for insert to authenticated
    with check (public.classroom_can_edit_poster(classroom_id, team));
drop policy if exists "대표 바꾸기" on public.classroom_reps;
create policy "대표 바꾸기" on public.classroom_reps for update to authenticated
    using (public.classroom_can_edit_poster(classroom_id, team))
    with check (public.classroom_can_edit_poster(classroom_id, team));
drop policy if exists "대표 지우기" on public.classroom_reps;
create policy "대표 지우기" on public.classroom_reps for delete to authenticated
    using (public.classroom_can_edit_poster(classroom_id, team));
grant select, insert, update, delete on public.classroom_reps to authenticated;

-- ---------- 포스터 피드백 ----------
create table if not exists public.poster_feedback (
    id           bigint generated always as identity primary key,
    poster_id    bigint      not null references public.classroom_posters (id) on delete cascade,
    classroom_id bigint      not null references public.classrooms (id) on delete cascade,
    author_id    uuid        not null default auth.uid(),
    nickname     text        not null default '',
    team         smallint,
    body         text        not null check (char_length(btrim(body)) between 1 and 300),
    created_at   timestamptz not null default now()
);
create index if not exists poster_feedback_class_idx on public.poster_feedback (classroom_id);

create or replace function public.poster_feedback_fill()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    m record;
begin
    -- 포스터의 학반으로 맞춤
    select p.classroom_id into new.classroom_id from public.classroom_posters p where p.id = new.poster_id;
    new.author_id := auth.uid();
    select cm.nickname, cm.team into m from public.classroom_members cm
    where cm.classroom_id = new.classroom_id and cm.user_id = new.author_id;
    if found then
        new.nickname := coalesce(nullif(m.nickname, ''), '이름 없음');
        new.team := m.team;
    else
        new.nickname := '선생님';
        new.team := null;
    end if;
    return new;
end;
$$;
drop trigger if exists poster_feedback_fill on public.poster_feedback;
create trigger poster_feedback_fill before insert on public.poster_feedback
    for each row execute function public.poster_feedback_fill();

alter table public.poster_feedback enable row level security;
drop policy if exists "피드백 보기" on public.poster_feedback;
create policy "피드백 보기" on public.poster_feedback for select
    using (public.classroom_is_member(classroom_id) or public.classroom_is_teacher(classroom_id));
-- 학반 학생(다른 조 포스터) 또는 담당 교사
drop policy if exists "피드백 쓰기" on public.poster_feedback;
create policy "피드백 쓰기" on public.poster_feedback for insert to authenticated
    with check (
        public.classroom_is_teacher(classroom_id)
        or (public.classroom_is_member(classroom_id)
            and exists (select 1 from public.classroom_posters p
                        where p.id = poster_id and p.classroom_id = poster_feedback.classroom_id
                          and p.team is distinct from public.classroom_my_team(p.classroom_id)))
    );
drop policy if exists "피드백 지우기" on public.poster_feedback;
create policy "피드백 지우기" on public.poster_feedback for delete to authenticated
    using (author_id = auth.uid() or public.classroom_is_teacher(classroom_id));
grant select, insert, delete on public.poster_feedback to authenticated;

-- ---------- 실시간 ----------
do $$
declare
    t text;
begin
    foreach t in array array['classroom_notes', 'classroom_reps', 'poster_feedback'] loop
        if not exists (select 1 from pg_publication_tables
                       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
            execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
    end loop;
end;
$$;

-- 새 칸·표를 사이트가 바로 알아보게
notify pgrst, 'reload schema';

select '조사 노트·인과 사슬·피드백·프롬프트 준비됨' as 결과;
