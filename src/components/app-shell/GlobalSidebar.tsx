"use client";

import type { HospitalCapabilities } from "@/lib/auth/capabilities";
import { NavList } from "./NavList";

// Sprint 09 - Sidebar global (desktop)
//
// Fixa visualmente a esquerda via `position: sticky` (nunca `fixed`, para nao
// quebrar o fluxo de acessibilidade/layout do restante da pagina). Recolhivel
// por um botao simples que alterna `data-collapsed`; o estado vive no
// AppShell (pai), este componente e apenas apresentacional.

export function GlobalSidebar({
  appName,
  currentPath,
  capabilities,
  isCollapsed,
  onToggleCollapse,
}: {
  appName: string;
  currentPath: string;
  capabilities: HospitalCapabilities | null;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}) {
  return (
    <aside
      aria-label="Barra lateral de navegação"
      className="global-sidebar"
      data-collapsed={isCollapsed ? "true" : "false"}
    >
      <div className="global-sidebar__header">
        <span className="global-sidebar__brand" title={appName}>
          <span className="global-sidebar__brand-mark" aria-hidden="true">
            PI
          </span>
          {!isCollapsed ? <span className="global-sidebar__brand-name">{appName}</span> : null}
        </span>
        <button
          aria-expanded={!isCollapsed}
          aria-label={isCollapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
          className="global-sidebar__collapse-toggle"
          onClick={onToggleCollapse}
          type="button"
        >
          {isCollapsed ? "»" : "«"}
        </button>
      </div>

      <div className="global-sidebar__nav">
        <NavList capabilities={capabilities} currentPath={currentPath} />
      </div>
    </aside>
  );
}
