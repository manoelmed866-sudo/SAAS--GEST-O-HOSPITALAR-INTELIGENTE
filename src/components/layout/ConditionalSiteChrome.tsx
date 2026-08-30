"use client";

import { usePathname } from "next/navigation";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

// Sprint 09 - Chrome condicional do site
//
// O cabecalho/rodape de marketing (SiteHeader/SiteFooter) faz sentido para a
// pagina inicial e para as paginas de autenticacao, mas nao para o workspace
// hospitalar autenticado (/painel/**), que passa a ter seu proprio AppShell
// (Topbar + GlobalSidebar). Este componente decide, por pathname, qual chrome
// mostrar, sem exigir mover nenhuma rota existente nem alterar imports.
//
// O id "conteudo-principal" permanece sempre presente (skip-link do layout
// raiz continua funcionando em toda pagina, workspace ou nao).

export function ConditionalSiteChrome({
  appName,
  children,
}: {
  appName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isWorkspace = pathname?.startsWith("/painel") ?? false;

  if (isWorkspace) {
    return (
      <main className="main-content main-content--workspace" id="conteudo-principal">
        {children}
      </main>
    );
  }

  return (
    <>
      <SiteHeader appName={appName} />
      <main className="main-content" id="conteudo-principal">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
