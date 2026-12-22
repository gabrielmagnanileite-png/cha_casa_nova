# Chá de Casa Nova — Lista de Presentes

Aplicativo web simples para o seu chá de casa nova: você cadastra os presentes (com link da loja), os convidados reservam o que vão presentear e também podem contribuir via Pix. Você controla tudo pela área do anfitrião.

## Como funciona

- **Convidados (página pública):** veem a lista de presentes disponíveis, com foto, nome, preço, link da loja e botão **"Quero presentear"** para **reservar** o item (informando o nome, opcionalmente). Também podem contribuir via **Pix** se não quiserem escolher um produto.
- **Anfitrião (área protegida por PIN):** cadastra, edita, exclui e controla cada item:
  - **Reservado:** vê quem reservou; pode **Confirmar compra** ou **Liberar** o presente novamente.
  - **Comprado:** pode **Reabrir** se necessário.
  - **Disponível:** pode **Marcar comprado** direto.

Presentes reservados ou comprados saem da lista principal e aparecem em "Presentes já escolhidos".

## Como usar (rápido)

1. Abra o arquivo `index.html` no navegador (ou publique a pasta).
2. Clique em **"Área do anfitrião"** e digite o PIN (padrão: `1234`).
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
SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
SUPABASE_ANON_KEY: "SUA_CHAVE_PUBLICAVEL",
ADMIN_PIN: "um-pin-seu",
```

### 3) Publicar
Você pode publicar a pasta em qualquer hospedagem de site estático:
- **Render** (Static Site)
- **Netlify** / **Vercel**
- **GitHub Pages**

Depois é só enviar o link da página no convite.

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
- `ADMIN_PIN` (PIN da área do anfitrião)

## Arquivos

- `index.html` — estrutura da página
- `style.css` — estilos
- `app.js` — lógica (lista, cadastro, PIN, busca de metadados)
- `config.js` — configurações
- `supabase-schema.sql` — tabela/policies para o Supabase
