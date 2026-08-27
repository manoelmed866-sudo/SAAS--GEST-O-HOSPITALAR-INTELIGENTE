import { AppShell } from "@/components/app-shell/AppShell";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import { getPublicConfig } from "@/config/public-config";

// Sprint 09 - Layout compartilhado do workspace hospitalar
//
// Envolve TODAS as rotas /painel/** com o AppShell (Topbar + GlobalSidebar).
// Resolve capabilities uma vez por requisicao para decidir quais itens de
// menu aparecem; cada pagina continua chamando requirePortalAccess() e seu
// proprio resolver normalmente - este layout NAO substitui nenhum gate
// server-side existente, apenas informa o MENU. Se a resolucao aqui divergir
// da pagina (por exemplo, contexto expirou entre as duas chamadas), a pagina
// permanece a fonte da verdade: ela renderiza seu proprio estado
// denied/absent/invalid/error normalmente dentro do conteudo do AppShell.

const publicConfig = getPublicConfig();

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const capabilitiesResult = await resolveActiveHospitalCapabilities();

  return (
    <AppShell appName={publicConfig.appName} capabilitiesResult={capabilitiesResult}>
      {children}
    </AppShell>
  );
}
