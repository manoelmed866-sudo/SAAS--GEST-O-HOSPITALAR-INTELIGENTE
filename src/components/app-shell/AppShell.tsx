"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import type { HospitalCapabilitiesResult } from "@/lib/auth/capabilities";
import { GlobalSidebar } from "./GlobalSidebar";
import { MobileNavigation } from "./MobileNavigation";
import { Topbar } from "./Topbar";

// Sprint 09 - Casca do workspace hospitalar (Topbar + GlobalSidebar + conteudo)
//
// Unico componente com estado de interface (colapso da sidebar no desktop,
// abertura do drawer no mobile); GlobalSidebar/MobileNavigation/Topbar sao
// apresentacionais. Recebe capabilitiesResult PRONTO do layout do servidor
// (`(protected)/layout.tsx`): nenhuma consulta a Supabase, cookie ou
// permissao crua acontece neste componente ou em qualquer filho dele - a UI
// apenas LE booleanos semanticos ja resolvidos sob RLS. Cada pagina
// continua responsavel pelo proprio gate server-side (requirePortalAccess +
// resolver); o AppShell nunca substitui essa autorizacao, apenas decide o
// que mostrar no MENU.

export function AppShell({
  appName,
  capabilitiesResult,
  children,
}: {
  appName: string;
  capabilitiesResult: HospitalCapabilitiesResult;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  const capabilities = capabilitiesResult.status === "active" ? capabilitiesResult.capabilities : null;
  const currentPath = pathname ?? "";

  return (
    <div className="app-shell">
      <Topbar
        appName={appName}
        capabilitiesResult={capabilitiesResult}
        isMobileNavOpen={isMobileNavOpen}
        onToggleMobileNav={() => setIsMobileNavOpen((open) => !open)}
      />
      <div className="app-shell__body">
        <GlobalSidebar
          appName={appName}
          capabilities={capabilities}
          currentPath={currentPath}
          isCollapsed={isCollapsed}
          onToggleCollapse={() => setIsCollapsed((collapsed) => !collapsed)}
        />
        <MobileNavigation
          appName={appName}
          capabilities={capabilities}
          currentPath={currentPath}
          isOpen={isMobileNavOpen}
          onClose={() => setIsMobileNavOpen(false)}
        />
        <div className="app-shell__content">{children}</div>
      </div>
    </div>
  );
}
