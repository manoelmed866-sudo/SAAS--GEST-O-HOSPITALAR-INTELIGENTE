"use client";

import Link from "next/link";
import type { HospitalCapabilities } from "@/lib/auth/capabilities";
import { ADMIN_NAV_ITEMS, filterVisibleItems, PRIMARY_NAV_ITEMS } from "./nav-items";

// Sprint 09 - Lista de navegacao compartilhada entre GlobalSidebar e
// MobileNavigation (fonte unica de markup, evita duas implementacoes
// divergentes). Marca o item ativo com aria-current="page"; itens sem
// capacidade suficiente simplesmente nao sao renderizados (nenhum item
// desabilitado por permissao: se nao pode ver, nao aparece).

export function NavList({
  currentPath,
  capabilities,
  onNavigate,
}: {
  currentPath: string;
  capabilities: HospitalCapabilities | null;
  onNavigate?: () => void;
}) {
  const primaryItems = filterVisibleItems(PRIMARY_NAV_ITEMS, capabilities);
  const adminItems = filterVisibleItems(ADMIN_NAV_ITEMS, capabilities);

  return (
    <nav aria-label="Navegação do workspace" className="global-nav">
      <ul className="global-nav__list">
        {primaryItems.map((item) => (
          <li key={item.href}>
            <Link
              aria-current={currentPath === item.href ? "page" : undefined}
              className="global-nav__link"
              href={item.href}
              onClick={onNavigate}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>

      {adminItems.length > 0 ? (
        <>
          <p className="global-nav__section-title">Administração</p>
          <ul className="global-nav__list">
            {adminItems.map((item) => (
              <li key={item.href}>
                <Link
                  aria-current={currentPath === item.href ? "page" : undefined}
                  className="global-nav__link"
                  href={item.href}
                  onClick={onNavigate}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </nav>
  );
}
