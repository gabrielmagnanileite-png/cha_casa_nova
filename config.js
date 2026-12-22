/**
 * Configuração do Chá de Casa Nova
 *
 * MODO LOCAL (padrão): se SUPABASE_URL/KEY estiverem vazios, o app usa
 * localStorage (funciona só neste navegador). Ótimo para testar.
 *
 * MODO COMPARTILHADO (recomendado para os convidados): crie um projeto novo
 * no Supabase, rode `supabase-schema.sql` (ou `supabase-grants-fix.sql`, que
 * já inclui tabela, policies e grants) e preencha as chaves abaixo antes de
 * publicar no Render.
 * A chave anon/publishable é segura no frontend (a segurança vem do RLS).
 */
window.APP_CONFIG = {
  // --- Supabase (opcional) ---
  SUPABASE_URL: "pfwsbufsymmpfswbitfn",            // ex: "https://xxxx.supabase.co"
  SUPABASE_ANON_KEY: "sb_publishable_eYo2dpgIteMsL9Lh9LZTDw_JsJDdbDU",       // ex: "sb_publishable_..."

  // --- Administração ---
  // PIN simples para liberar a área de cadastro/edição.
  // Troque para um PIN seu. (Proteção leve, adequada para uso pessoal.)
  ADMIN_PIN: "troquei@2021",

  // --- Personalização ---
  EVENT_NAME: "Chá de Casa Nova",
  EVENT_SUBTITLE: "Ajude a montar nosso cantinho com carinho 💚",
  // Nome(s) dos anfitriões exibido na página
  HOSTS: "Gabriel e Keith",
  // Mensagem opcional no topo (deixe "" para ocultar)
  WELCOME_MESSAGE: "Escolha um presente, clique para abrir o link e comprar no site de sua preferência. Muito obrigado pelo carinho!",

  // --- Pix (opcional) ---
  // Se preencher a chave, aparece um botão para os convidados presentearem via Pix.
  PIX_KEY: "gabrielmagnanileite@gmail.com", // CPF, e-mail, telefone ou chave aleatória
  PIX_NAME: "Gabriel Magnani Leite",        // nome do beneficiário (usado no QR Code)
  PIX_CITY: "",                             // cidade (opcional, usado no copia-e-cola)
  PIX_MESSAGE: "Se preferir, você também pode contribuir com um Pix no valor que desejar. 💚",
};
