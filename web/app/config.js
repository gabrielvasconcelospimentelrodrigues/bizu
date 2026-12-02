// Configuração do app. Preencha quando o servidor (pasta servidor/) estiver no ar.
window.BIZU_CONFIG = {
  // Endereço do servidor, sem barra no final. Vazio = modo local: sem login e sem validar a compra de verdade.
  servidor: "",
  // Supabase (contas e cadastro obrigatório sem servidor próprio). Supabase → Project Settings → API:
  // "Project URL" e a chave "anon public" (pode ficar no app; quem protege os dados é o RLS de supabase/schema.sql).
  // Preenchido = o app só abre depois de entrar com o e-mail e completar nome e celular.
  supabaseUrl: "https://qetlpvcwwfqggprvrizb.supabase.co",
  supabaseChave: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFldGxwdmN3d2ZxZ2dwcnZyaXpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNTAxNDEsImV4cCI6MjExMTcyNjE0MX0.ggWt6sgarkW1Y95Bptr-3Kf4vCW7FZeN15ja3EPaqZc",
  // Contatos de suporte (opcionais). WhatsApp com DDI+DDD+número, só dígitos (ex.: "5511912345678").
  suporteWhatsapp: "",
  suporteEmail: "contato@bizu.site",
};
