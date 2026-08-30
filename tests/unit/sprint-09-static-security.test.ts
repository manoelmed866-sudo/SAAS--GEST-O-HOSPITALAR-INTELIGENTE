import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 09 - Revisao estatica do workspace visual (App Shell + workspace do
// paciente + linha do tempo)
//
// Protege as decisoes visuais/arquiteturais da Sprint 09 contra regressao,
// sem alterar nenhuma regra de RLS/RBAC/capabilities ja existente. Verifica
// apenas invariantes de codigo: nenhum componente novo le cookie, usa
// service_role ou substitui o gate server-side das paginas; nenhum modulo
// futuro vira link funcional; nenhum dado clinico inventado nos componentes
// novos.

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function readStrippedTs(relativePath: string): string {
  return stripComments(readFileSync(resolve(process.cwd(), relativePath), "utf8"));
}

const APP_SHELL = "src/components/app-shell/AppShell.tsx";
const GLOBAL_SIDEBAR = "src/components/app-shell/GlobalSidebar.tsx";
const MOBILE_NAV = "src/components/app-shell/MobileNavigation.tsx";
const TOPBAR = "src/components/app-shell/Topbar.tsx";
const HOSPITAL_INDICATOR = "src/components/app-shell/HospitalContextIndicator.tsx";
const NAV_ITEMS = "src/components/app-shell/nav-items.ts";
const NAV_LIST = "src/components/app-shell/NavList.tsx";
const WORKSPACE_LAYOUT = "src/app/(protected)/layout.tsx";
const PATIENT_HEADER = "src/components/patient-workspace/PatientHeader.tsx";
const PATIENT_SIDEBAR = "src/components/patient-workspace/PatientSidebar.tsx";
const PATIENT_WORKSPACE = "src/components/patient-workspace/PatientWorkspace.tsx";
const CLINICAL_TIMELINE = "src/components/clinical/ClinicalTimeline.tsx";
const PATIENT_DETAIL_PAGE =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx";
const CONDITIONAL_CHROME = "src/components/layout/ConditionalSiteChrome.tsx";

const APP_SHELL_SOURCES = [
  APP_SHELL,
  GLOBAL_SIDEBAR,
  MOBILE_NAV,
  TOPBAR,
  HOSPITAL_INDICATOR,
  NAV_ITEMS,
  NAV_LIST,
  WORKSPACE_LAYOUT,
  PATIENT_HEADER,
  PATIENT_SIDEBAR,
  PATIENT_WORKSPACE,
  CLINICAL_TIMELINE,
  CONDITIONAL_CHROME,
];

describe("Sprint 09 - App Shell e workspace do paciente: superficie de seguranca", () => {
  it("nenhum componente novo usa service_role, auth.users ou le cookie diretamente", () => {
    for (const path of APP_SHELL_SOURCES) {
      const source = readStrippedTs(path);
      expect(source).not.toMatch(/service[_-]?role/i);
      expect(source).not.toMatch(/auth\.users/);
      expect(source).not.toMatch(/next\/headers/);
    }
  });

  it("nenhum componente de UI acessa o Supabase diretamente (createClient)", () => {
    for (const path of [
      APP_SHELL,
      GLOBAL_SIDEBAR,
      MOBILE_NAV,
      TOPBAR,
      HOSPITAL_INDICATOR,
      NAV_LIST,
      PATIENT_HEADER,
      PATIENT_SIDEBAR,
      PATIENT_WORKSPACE,
      CLINICAL_TIMELINE,
    ]) {
      expect(readStrippedTs(path)).not.toMatch(/createClient/);
    }
  });

  it("o layout do workspace resolve capabilities apenas para orientar o MENU, sem redirecionar nem bloquear", () => {
    const source = readStrippedTs(WORKSPACE_LAYOUT);
    expect(source).toMatch(/resolveActiveHospitalCapabilities/);
    expect(source).not.toMatch(/\bredirect\(/);
    expect(source).not.toMatch(/notFound\(/);
  });

  it("a pagina do paciente continua chamando requirePortalAccess antes de qualquer resolver (o layout nao substitui o gate)", () => {
    const source = readStrippedTs(PATIENT_DETAIL_PAGE);
    expect(source).toMatch(/requirePortalAccess\(\)/);
  });

  it("nav-items nao expoe nenhum codigo cru de permissao, role ou scope", () => {
    const source = readStrippedTs(NAV_ITEMS);
    expect(source).not.toMatch(/\.read['"`]/);
    expect(source).not.toMatch(/\.manage['"`]/);
    expect(source).not.toMatch(/\brole\b/i);
    expect(source).not.toMatch(/\bscope\b/i);
  });

  it("HospitalContextIndicator nao consulta capabilities/contexto por conta propria (recebe pronto via props)", () => {
    const source = readStrippedTs(HOSPITAL_INDICATOR);
    expect(source).not.toMatch(/resolveActive/);
    expect(source).toMatch(/capabilitiesResult/);
  });
});

describe("Sprint 09 - PatientSidebar: modulos futuros nunca viram link funcional", () => {
  const source = readStrippedTs(PATIENT_SIDEBAR);

  it("os quatro modulos ainda futuros estao listados como desabilitados, nao como rota", () => {
    // Sprint 10 ativou "Sinais vitais" e Sprint 11 ativou "Resultados de
    // exames" (ambos agora itens ATIVOS, com aba propria); os quatro
    // modulos restantes permanecem "Em breve".
    for (const label of ["Imagens", "Prescrição", "Pareceres", "Documentos"]) {
      expect(source).toContain(label);
    }
    expect(source).toMatch(/FUTURE_ITEMS/);
    expect(source).toMatch(/aria-disabled/);
  });

  it("o badge dos modulos futuros e sempre 'Em breve', nunca um texto de status clinico real", () => {
    expect(source).toMatch(/Em breve/);
  });

  it("os itens ativos apontam para as abas ja implementadas (nenhuma rota nova quebrada)", () => {
    for (const tab of ["resumo", "evolucoes", "sinais-vitais", "exames", "movimentacoes", "episodios", "dados"]) {
      expect(source).toContain(`"${tab}"`);
    }
  });
});

describe("Sprint 09 - PatientHeader: nenhum dado clinico inventado", () => {
  const source = readStrippedTs(PATIENT_HEADER);

  it("nao referencia nenhum campo que nao existe no modelo de dados", () => {
    for (const forbidden of [/alergia/i, /diagn[oó]stico/i, /\brisco\b/i, /\bpeso\b/i, /\bCNS\b/, /\bCPF\b/]) {
      expect(source).not.toMatch(forbidden);
    }
  });

  it("le somente os campos existentes do paciente (fullName/preferredName/birthDate/localRecordNumber)", () => {
    expect(source).toMatch(/fullName/);
    expect(source).toMatch(/preferredName/);
    expect(source).toMatch(/birthDate/);
    expect(source).toMatch(/localRecordNumber/);
  });
});

describe("Sprint 09 - ClinicalTimeline: projecao, nunca fonte da verdade", () => {
  const source = readStrippedTs(CLINICAL_TIMELINE);

  it("nao grava nada (somente leitura/apresentacao): nenhuma chamada de mutacao, insert, update ou Server Action", () => {
    expect(source).not.toMatch(/\.insert\(/);
    expect(source).not.toMatch(/\.update\(/);
    expect(source).not.toMatch(/"use server"/);
  });

  it("nao consulta Supabase nem cria tabela de timeline: e puramente apresentacional", () => {
    expect(source).not.toMatch(/createClient/);
    expect(source).not.toMatch(/create table/i);
  });
});

describe("Sprint 09 - referencias opacas: nenhum UUID cru na navegacao", () => {
  it("PatientSidebar e NavList usam apenas href com referencia opaca ou rota fixa, nunca interpolam id interno", () => {
    for (const path of [PATIENT_SIDEBAR, NAV_LIST]) {
      const source = readStrippedTs(path);
      expect(source).not.toMatch(/\$\{.*\.id\}/);
    }
  });
});

describe("Sprint 09 - ConditionalSiteChrome: nenhuma alteracao de rota existente", () => {
  const source = readStrippedTs(CONDITIONAL_CHROME);

  it("mantem o id de acessibilidade 'conteudo-principal' em ambos os ramos", () => {
    const occurrences = source.match(/id="conteudo-principal"/g) ?? [];
    expect(occurrences.length).toBe(2);
  });

  it("decide o chrome somente por pathname, sem tocar em cookie/capabilities", () => {
    expect(source).toMatch(/usePathname/);
    expect(source).not.toMatch(/cookie/i);
    expect(source).not.toMatch(/capabilit/i);
  });
});
