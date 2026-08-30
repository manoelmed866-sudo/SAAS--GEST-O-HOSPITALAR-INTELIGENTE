"use client";

import { useEffect } from "react";
import type { HospitalCapabilities } from "@/lib/auth/capabilities";
import { NavList } from "./NavList";

// Sprint 09 - Navegacao mobile (drawer)
//
// Em telas estreitas a GlobalSidebar vira este drawer acionado pelo botao de
// menu na Topbar. Fechamento por Escape, por clique no backdrop, por clique
// em "Fechar" ou automaticamente ao navegar (onNavigate). `hidden` (nao
// apenas CSS) remove o drawer fechado da arvore de acessibilidade e da
// ordem de tabulacao.

export function MobileNavigation({
  appName,
  currentPath,
  capabilities,
  isOpen,
  onClose,
}: {
  appName: string;
  currentPath: string;
  capabilities: HospitalCapabilities | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <div className="mobile-nav" hidden={!isOpen} id="mobile-nav">
      <button
        aria-label="Fechar menu de navegação"
        className="mobile-nav__backdrop"
        onClick={onClose}
        type="button"
      />
      <div aria-label="Menu de navegação" aria-modal="true" className="mobile-nav__drawer" role="dialog">
        <div className="mobile-nav__header">
          <span className="global-sidebar__brand-name">{appName}</span>
          <button
            aria-label="Fechar menu de navegação"
            className="mobile-nav__close"
            onClick={onClose}
            type="button"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <NavList capabilities={capabilities} currentPath={currentPath} onNavigate={onClose} />
      </div>
    </div>
  );
}
