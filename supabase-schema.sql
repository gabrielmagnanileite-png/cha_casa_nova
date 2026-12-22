-- Chá de Casa Nova - schema Supabase
-- Rode este SQL no SQL Editor do seu projeto Supabase.

create table if not exists public.cha_presentes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text,
  preco numeric(10,2),
  url text not null,
  imagem_url text,
  categoria text,
  comprado boolean not null default false,
  ativo boolean not null default true,
  -- reserva (convidado)
  status text not null default 'disponivel', -- disponivel | reservado | comprado
  reservado_por text,
  reservado_em timestamptz,
  created_at timestamptz not null default now()
);

-- Índices úteis
create index if not exists cha_presentes_ativo_idx on public.cha_presentes (ativo, comprado, created_at desc);
create index if not exists cha_presentes_status_idx on public.cha_presentes (status, created_at desc);

-- RLS
alter table public.cha_presentes enable row level security;

-- Leitura pública (convidados podem ver)
drop policy if exists "cha_presentes_read" on public.cha_presentes;
create policy "cha_presentes_read"
  on public.cha_presentes for select
  using (true);

-- Escrita pública (o app controla o acesso por PIN no frontend).
-- Para um evento pessoal isso é suficiente. Se quiser travar mais,
-- restrinja por uma chave de serviço no backend.
drop policy if exists "cha_presentes_insert" on public.cha_presentes;
create policy "cha_presentes_insert"
  on public.cha_presentes for insert
  with check (true);

drop policy if exists "cha_presentes_update" on public.cha_presentes;
create policy "cha_presentes_update"
  on public.cha_presentes for update
  using (true)
  with check (true);

drop policy if exists "cha_presentes_delete" on public.cha_presentes;
create policy "cha_presentes_delete"
  on public.cha_presentes for delete
  using (true);

-- Se você já tinha criado a tabela antes (sem os campos de reserva), rode também:
-- alter table public.cha_presentes add column if not exists status text not null default 'disponivel';
-- alter table public.cha_presentes add column if not exists reservado_por text;
-- alter table public.cha_presentes add column if not exists reservado_em timestamptz;
-- update public.cha_presentes set status = 'comprado' where comprado = true and status = 'disponivel';

-- Habilita realtime (opcional, para atualizar a lista ao vivo)
-- No painel do Supabase: Database > Replication > adicione cha_presentes.
