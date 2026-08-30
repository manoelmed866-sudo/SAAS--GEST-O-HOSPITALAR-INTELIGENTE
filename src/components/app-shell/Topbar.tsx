"use client";

import type { HospitalCapabilitiesResult } from "@/lib/auth/capabilities";
import { HospitalContextIndicator } from "./HospitalContextIndicator";

// Sprint 09 - Barra superior do workspace
//
// Contem apenas o essencial: botao de menu (mobile), marca reduzida e o
// indicador de contexto hospitalar. Nao duplica logout nem "voltar ao
// painel" - esses controles continuam nas paginas, que ja os implementam
// desde as sprints anteriores.

export function Topbar({
  appName,
  isMobileNavOpen,
  onToggleMobileNav,
  capabilitiesResult,
}: {
  appName: string;
  isMobileNavOpen: boolean;
  onToggleMobileNav: () => void;
  capabilitiesResult: HospitalCapabilitiesResult;
}) {
  return (
    <header className="app-topbar">
      <button
        aria-controls="mobile-nav"
        aria-expanded={isMobileNavOpen}
        aria-label={isMobileNavOpen ? "Fechar menu de navegação" : "Abrir menu de navegação"}
        className="app-topbar__menu-button"
        onClick={onToggleMobileNav}
        type="button"
      >
        <span aria-hidden="true">☰</span>
      </button>
      <span className="app-topbar__brand">{appName}</span>
      <div className="app-topbar__spacer" />
      <HospitalContextIndicator capabilitiesResult={capabilitiesResult} />
    </header>
  );
}
