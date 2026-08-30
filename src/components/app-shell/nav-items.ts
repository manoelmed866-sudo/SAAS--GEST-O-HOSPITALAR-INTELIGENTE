import type { HospitalCapabilities } from "@/lib/auth/capabilities";

// Sprint 09 - Configuracao declarativa da navegacao global do workspace
//
// Fonte unica dos itens de navegacao global (usada por GlobalSidebar e
// MobileNavigation, para nunca haver duas listas divergentes). `capability`
// e opcional: quando ausente, o item e sempre visivel (ex.: "Visao geral");
// quando presente, o item so aparece quando a capacidade correspondente do
// hospital ativo e verdadeira. Nenhuma permissao crua (codigo de banco,
// scope ou role) aparece aqui: apenas o booleano semantico ja resolvido pelo
// servidor.

export type GlobalNavItem = {
  label: string;
  href: string;
  capability?: keyof HospitalCapabilities;
};

export const PRIMARY_NAV_ITEMS: GlobalNavItem[] = [
  { label: "Visão geral", href: "/painel" },
  { label: "Pacientes", href: "/painel/assistencia/pacientes", capability: "canReadPatients" },
  { label: "Ocupação", href: "/painel/assistencia/ocupacao", capability: "canReadBedOccupancy" },
];

export const ADMIN_NAV_ITEMS: GlobalNavItem[] = [
  { label: "Equipe", href: "/painel/admin/equipe", capability: "canReadMemberships" },
  { label: "Estrutura", href: "/painel/admin/estrutura", capability: "canReadStructure" },
  {
    label: "Rede de referência",
    href: "/painel/admin/rede-referencia",
    capability: "canReadReferralNetwork",
  },
];

export function filterVisibleItems(
  items: GlobalNavItem[],
  capabilities: HospitalCapabilities | null,
): GlobalNavItem[] {
  return items.filter((item) => {
    if (!item.capability) {
      return true;
    }
    return capabilities?.[item.capability] === true;
  });
}
