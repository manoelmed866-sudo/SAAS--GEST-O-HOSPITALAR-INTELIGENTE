import { ADMIN_NAV_ITEMS, filterVisibleItems, PRIMARY_NAV_ITEMS } from "@/components/app-shell/nav-items";
import type { HospitalCapabilities } from "@/lib/auth/capabilities";

// Sprint 09 - Configuracao declarativa da navegacao global
//
// A responsabilidade de mostrar/ocultar cada item de menu por capacidade
// semantica e testada aqui de forma isolada (sem renderizar componente),
// garantindo que nenhum item apareca sem a capacidade correspondente.

const ALL_FALSE: HospitalCapabilities = {
  canReadHospital: false,
  canReadMemberships: false,
  canManageMemberships: false,
  canReadAudit: false,
  canSwitchContext: false,
  canReadStructure: false,
  canManageStructure: false,
  canReadReferralNetwork: false,
  canManageReferralNetwork: false,
  canReadPatients: false,
  canManagePatients: false,
  canReadCareEpisodes: false,
  canManageCareEpisodes: false,
  canReadClinicalNotes: false,
  canManageClinicalNotes: false,
  canReadBedOccupancy: false,
  canManageBedOccupancy: false,
  canReadVitalSigns: false,
  canManageVitalSigns: false,
  canReadLaboratoryExams: false,
  canManageLaboratoryExams: false,
};

describe("nav-items - filterVisibleItems", () => {
  it("mostra 'Visão geral' mesmo sem nenhuma capacidade (item sem capability)", () => {
    const visible = filterVisibleItems(PRIMARY_NAV_ITEMS, ALL_FALSE);

    expect(visible.map((item) => item.href)).toContain("/painel");
  });

  it("oculta Pacientes e Ocupação quando as capacidades correspondentes são falsas", () => {
    const visible = filterVisibleItems(PRIMARY_NAV_ITEMS, ALL_FALSE);

    expect(visible.map((item) => item.href)).not.toContain("/painel/assistencia/pacientes");
    expect(visible.map((item) => item.href)).not.toContain("/painel/assistencia/ocupacao");
  });

  it("mostra Pacientes quando canReadPatients é verdadeiro", () => {
    const visible = filterVisibleItems(PRIMARY_NAV_ITEMS, { ...ALL_FALSE, canReadPatients: true });

    expect(visible.map((item) => item.href)).toContain("/painel/assistencia/pacientes");
  });

  it("mostra Ocupação quando canReadBedOccupancy é verdadeiro", () => {
    const visible = filterVisibleItems(PRIMARY_NAV_ITEMS, { ...ALL_FALSE, canReadBedOccupancy: true });

    expect(visible.map((item) => item.href)).toContain("/painel/assistencia/ocupacao");
  });

  it("oculta todos os itens de administração sem nenhuma capacidade administrativa", () => {
    const visible = filterVisibleItems(ADMIN_NAV_ITEMS, ALL_FALSE);

    expect(visible).toHaveLength(0);
  });

  it("mostra somente o item de administração cuja capacidade é verdadeira", () => {
    const visible = filterVisibleItems(ADMIN_NAV_ITEMS, { ...ALL_FALSE, canReadStructure: true });

    expect(visible.map((item) => item.href)).toEqual(["/painel/admin/estrutura"]);
  });

  it("sem capacidades resolvidas (null), somente itens sem capability aparecem", () => {
    const visible = filterVisibleItems(PRIMARY_NAV_ITEMS, null);

    expect(visible.map((item) => item.href)).toEqual(["/painel"]);
  });
});
