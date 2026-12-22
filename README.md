# Chá de Casa Nova — Lista de Presentes

Aplicativo web simples para o seu chá de casa nova: você cadastra os presentes (com link da loja), os convidados reservam o que vão presentear e também podem contribuir via Pix. Você controla tudo pelo painel de Administrador.

## Como funciona

- **Convidados (página pública):** veem a lista de presentes disponíveis, com foto, nome, preço, link da loja e botão **"Quero presentear"** para **reservar** o item (informando o nome, opcionalmente). Também podem contribuir via **Pix** se não quiserem escolher um produto.
- **Administrador (painel protegido por PIN):** cadastra, edita, exclui e controla cada item:
  - **Reservado:** vê quem reservou; pode **Confirmar compra** ou **Liberar** o presente novamente.
  - **Comprado:** pode **Reabrir** se necessário.
  - **Disponível:** pode **Marcar comprado** direto.

Presentes reservados ou comprados saem da lista principal e aparecem em "Presentes já escolhidos".

## Como usar (rápido)

1. Abra o arquivo `index.html` no navegador (ou publique a pasta).
2. Clique em **"Administrador"** e digite o PIN configurado em `config.js`.
3. Clique em **"Novo presente"**, cole o link do produto e use **"Buscar dados"** para puxar nome/imagem automaticamente (quando possível).
4. Salve. O presente aparece na lista.

> Troque o PIN em `config.js` (`ADMIN_PIN`).

### Ativar o Pix

Em `config.js`, preencha:

```js
PIX_KEY: "sua-chave-pix@email.com",  // CPF, e-mail, telefone ou chave aleatória
PIX_NAME: "Seu Nome",
PIX_CITY: "Sua Cidade",
```

Ao preencher a chave, aparece na página a opção de **Pix com valor livre**, com botão para copiar o código copia-e-cola e um **QR Code** (o valor é definido livremente pelo convidado no app do banco). Se deixar `PIX_KEY` vazio, a seção fica oculta.

## Compartilhar com os convidados (recomendado)

Para que todos vejam a **mesma lista** (e as atualizações que você fizer), publique o app e use o Supabase como banco:

### 1) Criar o banco (Supabase)
1. Crie um projeto em https://supabase.com
2. No **SQL Editor**, rode o conteúdo de `supabase-schema.sql`.
3. Em **Project Settings > API**, copie a **Project URL** e a chave **anon/publishable**.

### 2) Configurar o app
Edite `config.js`:

```js
SUPABASE_URL: "https://SEU-PROJETO.supabase.co", // URL completa (https:// + ref + .supabase.co)
SUPABASE_ANON_KEY: "SUA_CHAVE_PUBLICAVEL",
ADMIN_PIN: "um-pin-seu",
```

> Atenção: cole a **Project URL** completa (`https://xxxx.supabase.co`), não apenas o "Project Ref" (`xxxx`). Se o app ficar preso em "modo local" e o botão **Administrador** não responder, confira essa URL e o console do navegador.

### 3) Grants automáticos (importante para o Render)
Se você rodou o `supabase-schema.sql` antes dos grants, execute também `supabase-grants-fix.sql` no SQL Editor do Supabase. Ele garante `grant select, insert, update, delete on public.cha_presentes to anon, authenticated, service_role`, mantém as policies RLS e recarrega o cache da API (`notify pgrst, 'reload schema'`).

### 4) Publicar no Render
Na pasta `cha-casa-nova/` já existe um `render.yaml`. No Render:
1. **New > Blueprint** apontando para o repositório (ou **New > Static Site**).
2. Se criar pelo formulário: **Build Command** = `true`, **Publish Directory** = `.` (raiz da pasta `cha-casa-nova`).
3. Publique e envie o link da página no convite.

> Ao publicar sem preencher `SUPABASE_URL`/`SUPABASE_ANON_KEY`, o app roda em modo local e cada convidado vê uma lista própria. Para a lista ser compartilhada, preencha as chaves antes de publicar.

## Modo local (sem Supabase)

Se `SUPABASE_URL`/`SUPABASE_ANON_KEY` estiverem vazios, o app salva no **localStorage do navegador**. Isso é ótimo para testar, mas **não é compartilhado** com outras pessoas/dispositivos.

## Sobre a busca automática da imagem

Ao colar o link, o botão **"Buscar dados"** tenta ler as informações públicas da página (título/imagem). Isso funciona na maioria dos casos, mas alguns sites bloqueiam essa leitura. Se não vier a imagem:
- cole manualmente a URL da imagem no campo "URL da imagem", ou
- salve sem imagem (o card mostra um marcador elegante).

## Personalização

Em `config.js` você pode alterar:
- `EVENT_NAME` (nome do evento)
- `EVENT_SUBTITLE` (frase pequena no topo)
- `HOSTS` (nomes)
- `WELCOME_MESSAGE` (mensagem para os convidados)
- `ADMIN_PIN` (PIN do painel Administrador)

## Arquivos

- `index.html` — estrutura da página
- `style.css` — estilos
- `app.js` — lógica (lista, cadastro, PIN, busca de metadados)
- `config.js` — configurações
- `supabase-schema.sql` — tabela/policies para o Supabase
