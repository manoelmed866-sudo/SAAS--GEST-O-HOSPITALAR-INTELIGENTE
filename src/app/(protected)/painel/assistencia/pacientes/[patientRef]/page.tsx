import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { ClinicalCard } from "@/components/clinical/ClinicalCard";
import { ClinicalSection } from "@/components/clinical/ClinicalSection";
import { type ClinicalTimelineEvent, ClinicalTimeline } from "@/components/clinical/ClinicalTimeline";
import { EmptyState } from "@/components/clinical/EmptyState";
import { StatusBadge } from "@/components/clinical/StatusBadge";
import { PatientHeader } from "@/components/patient-workspace/PatientHeader";
import { type PatientTab, PatientSidebar } from "@/components/patient-workspace/PatientSidebar";
import { PatientWorkspace } from "@/components/patient-workspace/PatientWorkspace";
import { requirePortalAccess } from "@/lib/auth/access";
import {
  type BedLocation,
  resolveEpisodeOccupancy,
  resolveHospitalAvailableBeds,
} from "@/lib/auth/bed-occupancy";
import {
  type EpisodeStatus,
  resolvePatientEpisodes,
} from "@/lib/auth/care-episodes";
import {
  type ClinicalNoteListItem,
  type NoteDiscipline,
  type NoteKind,
  resolveEpisodeClinicalNotes,
  resolvePatientClinicalSummary,
} from "@/lib/auth/clinical-notes";
import { resolveActivePatientDetail } from "@/lib/auth/patients";
import {
  type VitalSignRecord,
  type VitalSignTrendPoint,
  resolveEpisodeVitalSigns,
  resolveVitalSignTrends,
} from "@/lib/auth/vital-signs";
import {
  type LaboratoryOrder,
  type LaboratoryOrderStatus,
  type LaboratoryResultComponent,
  type LaboratoryResultSummaryEntry,
  resolveEffectiveLaboratoryResults,
  resolveEpisodeLaboratoryOrders,
} from "@/lib/auth/laboratory-exams";
import { CreateCareEpisodeForm, EpisodeCloseControl } from "./episode-controls";
import { CreateClinicalNoteForm } from "./clinical-note-form";
import {
  type LaboratoryComponentFormDefaults,
  CancelOrderControl,
  CorrectLaboratoryResultControl,
  CreateLaboratoryOrderForm,
  CreateLaboratoryResultForm,
  FinalizeLaboratoryResultControl,
  MarkOrderCollectedControl,
} from "./laboratory-exam-controls";
import { AssignBedForm, ReleaseBedControl, TransferBedForm } from "./occupancy-controls";
import { CorrectVitalSignControl, CreateVitalSignForm } from "./vital-sign-controls";

// Sprint 07/08/09 - Workspace do paciente: resumo, evolucoes, movimentacoes,
// episodios e dados
//
// A pagina aplica requirePortalAccess() e delega a resolveActivePatientDetail
// (identidade cadastral), resolvePatientEpisodes (episodios + contagens) e,
// conforme a aba selecionada via ?tab=, aos demais resolvers das Sprints
// 07/08. patientRef e SEMPRE a referencia opaca de 32 hex, nunca o UUID
// interno. Nenhum UUID entra em URL, HTML ou FormData.
//
// Sprint 09 (visual, sem alterar nenhuma regra de autorizacao ou de ciclo de
// vida clinico): a pagina passou a compor PatientWorkspace/PatientHeader/
// PatientSidebar (componentes reutilizaveis de
// src/components/patient-workspace). Abas continuam por query string
// (?tab=), preservando a URL existente (nenhuma rota quebrada); a Sprint
// acrescenta a aba "movimentacoes" (derivada de bed_occupancies, sem tabela
// nova) e uma Linha do Tempo (ClinicalTimeline) no resumo, projetando
// episodio/evolucoes finalizadas/ocupacao do episodio atual - nunca fonte da
// verdade, sempre um espelho do que ja existe nas tabelas reais. Modulos
// ainda nao implementados (exames, imagens, prescricao, pareceres, sinais
// vitais, documentos) aparecem na PatientSidebar como "Em breve", sem link
// funcional e sem dado inventado.

export const dynamic = "force-dynamic";

const NOTE_KIND_LABEL: Record<NoteKind, string> = {
  daily_progress: "Evolução diária",
  admission_note: "Nota de admissão",
  reassessment: "Reavaliação",
  interconsultation: "Interconsulta",
  general_note: "Nota geral",
};

const EPISODE_STATUS_LABEL: Record<EpisodeStatus, string> = {
  open: "Aberto",
  closed: "Fechado",
};

type NoteFilter = "all" | "medicine" | "nursing" | "multi";

const NOTE_FILTERS: { key: NoteFilter; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "medicine", label: "Médicas" },
  { key: "nursing", label: "Enfermagem" },
  { key: "multi", label: "Multiprofissionais" },
];

type TrendFilter = "pa" | "fc" | "fr" | "spo2" | "temp" | "glicemia";

const TREND_FILTERS: { key: TrendFilter; label: string }[] = [
  { key: "pa", label: "PA" },
  { key: "fc", label: "FC" },
  { key: "fr", label: "FR" },
  { key: "spo2", label: "SpO₂" },
  { key: "temp", label: "Temperatura" },
  { key: "glicemia", label: "Glicemia" },
];

type ExamFilter = "all" | "pending" | "collected" | "resulted";

const EXAM_FILTERS: { key: ExamFilter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "pending", label: "Pendentes" },
  { key: "collected", label: "Coletados" },
  { key: "resulted", label: "Com resultado" },
];

const LABORATORY_ORDER_STATUS_LABEL: Record<LaboratoryOrderStatus, string> = {
  requested: "Solicitado",
  collected: "Coletado",
  partially_resulted: "Parcialmente resultado",
  resulted: "Resultado disponível",
  cancelled: "Cancelado",
};

function matchesExamFilter(status: LaboratoryOrderStatus, filter: ExamFilter): boolean {
  if (filter === "all") {
    return true;
  }
  if (filter === "pending") {
    return status === "requested";
  }
  if (filter === "collected") {
    return status === "collected";
  }
  return status === "partially_resulted" || status === "resulted";
}

function classifyDiscipline(discipline: NoteDiscipline): NoteFilter {
  if (discipline === "medicine") {
    return "medicine";
  }
  if (discipline === "nursing") {
    return "nursing";
  }
  return "multi";
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR");
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatBirthDate(birthDate: string | null): string | null {
  if (birthDate === null) {
    return null;
  }

  const [year, month, day] = birthDate.split("-");

  return `${day}/${month}/${year}`;
}

function StateActions({ showSelectContext }: { showSelectContext?: boolean }) {
  return (
    <div className="state-actions">
      {showSelectContext ? (
        <Link className="button button--secondary" href="/painel/selecionar-contexto">
          Selecionar hospital
        </Link>
      ) : null}
      <Link className="button button--secondary" href="/painel/assistencia/pacientes">
        Voltar aos pacientes
      </Link>
      <Link className="button button--secondary" href="/painel">
        Voltar ao painel
      </Link>
      <form action={logoutAction}>
        <button className="button" type="submit">
          Sair
        </button>
      </form>
    </div>
  );
}

export default async function PatientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ patientRef: string }>;
  searchParams: Promise<{ tab?: string; filter?: string; trend?: string; examFilter?: string }>;
}) {
  await requirePortalAccess();
  const { patientRef } = await params;
  const { tab, filter, trend, examFilter } = await searchParams;
  const activeTab: PatientTab =
    tab === "evolucoes" ||
    tab === "sinais-vitais" ||
    tab === "exames" ||
    tab === "movimentacoes" ||
    tab === "episodios" ||
    tab === "dados"
      ? tab
      : "resumo";
  const activeFilter: NoteFilter =
    filter === "medicine" || filter === "nursing" || filter === "multi" ? filter : "all";
  const activeTrend: TrendFilter =
    trend === "fc" || trend === "fr" || trend === "spo2" || trend === "temp" || trend === "glicemia"
      ? trend
      : "pa";
  const activeExamFilter: ExamFilter =
    examFilter === "pending" || examFilter === "collected" || examFilter === "resulted" ? examFilter : "all";

  const patientResult = await resolveActivePatientDetail(patientRef);

  if (patientResult.status === "denied") {
    return (
      <section className="state-page" aria-labelledby="patient-denied-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-denied-title">Sem permissão para visualizar este paciente</h1>
          <p>Sua conta não está autorizada a acessar o cadastro de pacientes desta unidade.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  if (patientResult.status === "not_found") {
    return (
      <section className="state-page" aria-labelledby="patient-not-found-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-not-found-title">Paciente não encontrado</h1>
          <p>Este paciente não existe ou não está disponível para o hospital ativo.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  if (patientResult.status === "absent") {
    return (
      <section className="state-page" aria-labelledby="patient-absent-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-absent-title">Selecione um hospital</h1>
          <p>Selecione a unidade em que você irá trabalhar para acessar este paciente.</p>
          <StateActions showSelectContext />
        </div>
      </section>
    );
  }

  if (patientResult.status === "invalid") {
    return (
      <section className="state-page" aria-labelledby="patient-invalid-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-invalid-title">Selecione novamente o hospital</h1>
          <p>O contexto do hospital não está mais disponível.</p>
          <StateActions showSelectContext />
        </div>
      </section>
    );
  }

  if (patientResult.status === "error") {
    return (
      <section className="state-page" aria-labelledby="patient-error-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-error-title">Não foi possível carregar o paciente</h1>
          <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  const { patient } = patientResult;

  const episodesResult = await resolvePatientEpisodes(patientRef);
  const episodes = episodesResult.status === "allowed" ? episodesResult.episodes : [];
  const canManageEpisodes = episodesResult.status === "allowed" && episodesResult.canManage;
  // "Episodio atual" e o episodio OPEN mais recente (episodes ja vem
  // ordenado por opened_at desc). Se todos os episodios estiverem fechados,
  // nao ha episodio atual: "Sem episodio assistencial aberto." (secao 16 da
  // Sprint 07).
  const currentEpisode = episodes.find((episode) => episode.status === "open") ?? null;

  const currentOccupancyResult =
    currentEpisode !== null ? await resolveEpisodeOccupancy(currentEpisode.managementRef) : null;
  const currentLocation =
    currentOccupancyResult !== null && currentOccupancyResult.status === "allowed"
      ? currentOccupancyResult.current
      : null;

  return (
    <section aria-labelledby="patient-title">
      <p className="eyebrow">Assistência</p>
      <h2 id="patient-title" className="visually-hidden">
        {patient.fullName}
      </h2>

      <PatientWorkspace
        header={
          <PatientHeader currentEpisode={currentEpisode} currentLocation={currentLocation} patient={patient} />
        }
        sidebar={<PatientSidebar activeTab={activeTab} patientRef={patientRef} />}
      >
        {canManageEpisodes ? <CreateCareEpisodeForm patientRef={patientRef} /> : null}

        {activeTab === "resumo"
          ? await renderSummaryTab(patientRef, currentEpisode, currentLocation)
          : null}
        {activeTab === "evolucoes"
          ? await renderNotesTab(patientRef, currentEpisode, activeFilter)
          : null}
        {activeTab === "sinais-vitais"
          ? await renderVitalSignsTab(patientRef, currentEpisode, activeTrend)
          : null}
        {activeTab === "exames" ? await renderExamsTab(patientRef, currentEpisode, activeExamFilter) : null}
        {activeTab === "movimentacoes" ? await renderMovementsTab(episodes) : null}
        {activeTab === "episodios"
          ? await renderEpisodesTab(episodes, patientRef, canManageEpisodes)
          : null}
        {activeTab === "dados" ? renderDataTab(patient) : null}
      </PatientWorkspace>

      <StateActions />
    </section>
  );
}

function renderLocationCard(current: BedLocation | null) {
  return (
    <ClinicalCard title="Localização atual">
      {current === null ? (
        <EmptyState message="Sem leito atribuído." />
      ) : (
        <p>
          {current.unitDisplayName} · {current.sectorDisplayName} · {current.bedDisplayName}
          <br />
          desde {formatDateTime(current.startedAt)}
        </p>
      )}
    </ClinicalCard>
  );
}

function buildOccupancyTimelineEvents(history: BedLocation[]): ClinicalTimelineEvent[] {
  if (history.length === 0) {
    return [];
  }

  // history vem ordenado do mais recente para o mais antigo; percorremos do
  // mais antigo para o mais recente para diferenciar a PRIMEIRA atribuicao
  // das transferencias seguintes (inferido pela propria sequencia temporal,
  // nenhum texto "transferencia" e salvo em banco).
  const chronological = [...history].reverse();
  const events: ClinicalTimelineEvent[] = chronological.map((entry, index) => ({
    id: `occupancy-start-${entry.managementRef}`,
    kind: "occupancy",
    title:
      index === 0
        ? `Leito atribuído: ${entry.bedDisplayName}`
        : `Transferência para ${entry.bedDisplayName}`,
    meta: `${entry.unitDisplayName} · ${entry.sectorDisplayName}`,
    occurredAt: entry.startedAt,
  }));

  const mostRecent = history[0];
  if (mostRecent.endedAt !== null) {
    events.push({
      id: `occupancy-end-${mostRecent.managementRef}`,
      kind: "occupancy",
      title: "Leito liberado",
      meta: `${mostRecent.unitDisplayName} · ${mostRecent.sectorDisplayName} · ${mostRecent.bedDisplayName}`,
      occurredAt: mostRecent.endedAt,
    });
  }

  return events;
}

function buildVitalSignPreview(record: VitalSignRecord): string | undefined {
  const parts: string[] = [];

  if (record.systolicBp !== null && record.diastolicBp !== null) {
    parts.push(`PA ${record.systolicBp}/${record.diastolicBp}`);
  }
  if (record.heartRate !== null) {
    parts.push(`FC ${record.heartRate}`);
  }
  if (record.respiratoryRate !== null) {
    parts.push(`FR ${record.respiratoryRate}`);
  }
  if (record.oxygenSaturation !== null) {
    parts.push(`SpO₂ ${record.oxygenSaturation}%`);
  }
  if (record.temperature !== null) {
    parts.push(`Temp ${record.temperature}°C`);
  }

  return parts.length > 0 ? parts.join(" · ") : undefined;
}

// A linha do tempo distingue o EVENTO DE AFERICAO (recorded_at) do EVENTO DE
// CORRECAO (created_at): uma correcao nunca e representada como se fosse uma
// nova afericao fisiologica no instante em que foi lancada - ela documenta,
// no instante em que foi GRAVADA, uma correcao de uma afericao anterior.
function buildVitalSignTimelineEvents(history: VitalSignRecord[]): ClinicalTimelineEvent[] {
  return history.map((record) => {
    if (record.correctsRecordRef !== null) {
      const correctedPreview = buildVitalSignPreview(record);
      const correctedAtLabel =
        record.correctsRecordRecordedAt !== null ? formatDateTime(record.correctsRecordRecordedAt) : "";

      return {
        id: `vitals-${record.managementRef}`,
        kind: "vitals",
        title: "Correção de sinais vitais",
        meta:
          correctedPreview !== undefined
            ? `Corrige aferição de ${correctedAtLabel} · ${correctedPreview}`
            : `Corrige aferição de ${correctedAtLabel}`,
        occurredAt: record.createdAt,
      };
    }

    return {
      id: `vitals-${record.managementRef}`,
      kind: "vitals",
      title: record.isCorrected ? "Sinais vitais registrados (corrigido)" : "Sinais vitais registrados",
      meta: buildVitalSignPreview(record),
      occurredAt: record.recordedAt,
    };
  });
}

function renderVitalSignValues(record: VitalSignRecord | null) {
  if (record === null) {
    return <EmptyState message="Nenhum sinal vital registrado." />;
  }

  const estimatedMap =
    record.meanArterialPressure === null && record.systolicBp !== null && record.diastolicBp !== null
      ? Math.round((record.systolicBp + 2 * record.diastolicBp) / 3)
      : null;

  return (
    <>
      <ul className="vital-sign-values">
        <li>
          PA:{" "}
          {record.systolicBp !== null && record.diastolicBp !== null
            ? `${record.systolicBp}/${record.diastolicBp} mmHg`
            : "—"}
        </li>
        <li>
          PAM:{" "}
          {record.meanArterialPressure !== null
            ? `${record.meanArterialPressure} mmHg`
            : estimatedMap !== null
              ? `${estimatedMap} mmHg (estimada)`
              : "—"}
        </li>
        <li>FC: {record.heartRate !== null ? `${record.heartRate} bpm` : "—"}</li>
        <li>FR: {record.respiratoryRate !== null ? `${record.respiratoryRate} irpm` : "—"}</li>
        <li>SpO₂: {record.oxygenSaturation !== null ? `${record.oxygenSaturation}%` : "—"}</li>
        <li>Temp: {record.temperature !== null ? `${record.temperature} °C` : "—"}</li>
        <li>Glicemia: {record.capillaryGlucose !== null ? `${record.capillaryGlucose} mg/dL` : "—"}</li>
        <li>Dor: {record.painScore !== null ? `${record.painScore}/10` : "—"}</li>
        <li>Glasgow: {record.glasgowTotal !== null ? record.glasgowTotal : "—"}</li>
      </ul>
      <p>
        Registrado em {formatDateTime(record.recordedAt)}
        {record.recordedByDisplayName !== null ? ` por ${record.recordedByDisplayName}` : ""}
      </p>
    </>
  );
}

// === Sprint 11 - Exames laboratoriais e resultados =============================

function formatLaboratoryResultValue(result: {
  resultType: "numeric" | "text";
  numericValue: number | null;
  textValue: string | null;
  unit: string | null;
}): string {
  if (result.resultType === "numeric") {
    return result.unit !== null ? `${result.numericValue} ${result.unit}` : `${result.numericValue}`;
  }
  return result.textValue ?? "";
}

// Renderiza o snapshot de componentes de UM resultado: exame simples (1
// componente) permanece direto, sem repetir o nome do componente (ja
// exibido pelo nome do item); painel (N componentes) lista cada analito com
// seu proprio nome, valor, unidade, faixa de referencia e flag.
function renderLaboratoryResultComponents(components: LaboratoryResultComponent[]) {
  if (components.length === 0) {
    return <EmptyState message="Sem componentes registrados." />;
  }

  if (components.length === 1) {
    const component = components[0];
    return (
      <p>
        <span className="laboratory-result-value">{formatLaboratoryResultValue(component)}</span>{" "}
        {component.referenceRangeText !== null ? `(ref.: ${component.referenceRangeText}) ` : ""}
        {component.sourceFlag !== null ? `· Flag informada pelo laboratório: ${component.sourceFlag} ` : ""}
      </p>
    );
  }

  return (
    <ul className="referral-list">
      {components.map((component) => (
        <li className="laboratory-result-component" key={component.managementRef}>
          <span className="referral-item__name">{component.componentName}</span>{" "}
          <span className="laboratory-result-value">{formatLaboratoryResultValue(component)}</span>
          {component.referenceRangeText !== null ? <> (ref.: {component.referenceRangeText})</> : null}
          {component.sourceFlag !== null ? <> · Flag informada pelo laboratório: {component.sourceFlag}</> : null}
        </li>
      ))}
    </ul>
  );
}

function toComponentFormDefaults(component: LaboratoryResultComponent): LaboratoryComponentFormDefaults {
  return {
    componentName: component.componentName,
    localCode: component.localCode,
    resultType: component.resultType,
    numericValue: component.numericValue,
    textValue: component.textValue,
    unit: component.unit,
    referenceRangeText: component.referenceRangeText,
    sourceFlag: component.sourceFlag,
  };
}

function buildLaboratoryOrderPreview(order: LaboratoryOrder): string | undefined {
  const names = order.items.map((item) => item.examName);
  return names.length > 0 ? names.join(" · ") : undefined;
}

function formatComponentsSummary(components: LaboratoryResultComponent[]): string {
  if (components.length <= 1) {
    return components.map((component) => formatLaboratoryResultValue(component)).join("");
  }
  return components.map((component) => `${component.componentName} ${formatLaboratoryResultValue(component)}`).join(" · ");
}

// Um RESULT (versao/cabecalho) gera UM evento na timeline, nunca um evento
// por componente - um hemograma com 4 componentes continua sendo UM evento
// "Resultado final disponível".
function buildLaboratoryTimelineEvents(orders: LaboratoryOrder[]): ClinicalTimelineEvent[] {
  const events: ClinicalTimelineEvent[] = [];

  for (const order of orders) {
    events.push({
      id: `lab-order-${order.managementRef}`,
      kind: "lab",
      title: "Exame solicitado",
      meta: buildLaboratoryOrderPreview(order),
      occurredAt: order.requestedAt,
    });

    if (order.collectedAt !== null) {
      events.push({
        id: `lab-collected-${order.managementRef}`,
        kind: "lab",
        title: "Coleta registrada",
        meta: buildLaboratoryOrderPreview(order),
        occurredAt: order.collectedAt,
      });
    }

    for (const item of order.items) {
      for (const result of item.results) {
        const summary = formatComponentsSummary(result.components);

        if (result.supersessionReason === "correction") {
          // Evento DOCUMENTAL: usa createdAt (instante em que a correcao foi
          // registrada), nunca resultedAt como se fosse uma nova afericao no
          // instante errado.
          events.push({
            id: `lab-result-${result.managementRef}`,
            kind: "lab",
            title: "Correção de resultado",
            meta: `${item.examName}: ${summary}`,
            occurredAt: result.createdAt,
          });
        } else {
          events.push({
            id: `lab-result-${result.managementRef}`,
            kind: "lab",
            title: result.status === "final" ? "Resultado final disponível" : "Resultado preliminar disponível",
            meta: `${item.examName}: ${summary}`,
            occurredAt: result.resultedAt,
          });
        }
      }
    }
  }

  return events;
}

function renderLaboratoryResultsSummary(entries: LaboratoryResultSummaryEntry[], patientRef: string) {
  if (entries.length === 0) {
    return <EmptyState message="Nenhum exame recente." />;
  }

  return (
    <>
      <ul className="referral-list">
        {entries.map((entry) => (
          <li className="referral-item" key={`${entry.examName}-${entry.result.resultedAt}`}>
            <span className="referral-item__name">{entry.examName}</span>{" "}
            <span className="laboratory-result-value">
              {entry.result.components.length === 1
                ? formatLaboratoryResultValue(entry.result.components[0])
                : "Resultado disponível"}
            </span>
            <p>{formatDateTime(entry.result.resultedAt)}</p>
          </li>
        ))}
      </ul>
      <p>
        <Link href={`/painel/assistencia/pacientes/${patientRef}?tab=exames`}>Ver todos os exames</Link>
      </p>
    </>
  );
}

async function renderSummaryTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus; openedAt: string } | null,
  currentLocation: BedLocation | null,
) {
  const summaryResult = await resolvePatientClinicalSummary(patientRef);

  const timelineEvents: ClinicalTimelineEvent[] = [];
  let latestVitals: VitalSignRecord | null = null;
  let recentLabResults: LaboratoryResultSummaryEntry[] = [];

  if (currentEpisode !== null) {
    timelineEvents.push({
      id: `episode-open-${currentEpisode.managementRef}`,
      kind: "episode",
      title: "Episódio aberto",
      occurredAt: currentEpisode.openedAt,
    });

    const occupancyResult = await resolveEpisodeOccupancy(currentEpisode.managementRef);
    if (occupancyResult.status === "allowed") {
      timelineEvents.push(...buildOccupancyTimelineEvents(occupancyResult.history));
    }

    const notesResult = await resolveEpisodeClinicalNotes(currentEpisode.managementRef);
    if (notesResult.status === "allowed") {
      for (const note of notesResult.notes) {
        if (note.status === "finalized" && note.finalizedAt !== null) {
          timelineEvents.push({
            id: `note-${note.managementRef}`,
            kind: "note",
            title: `Evolução finalizada: ${NOTE_KIND_LABEL[note.noteKind]}`,
            meta: note.authorDisplayName ?? undefined,
            occurredAt: note.finalizedAt,
            href: `/painel/assistencia/pacientes/${patientRef}/evolucoes/${note.managementRef}`,
          });
        }
      }
    }

    const vitalsResult = await resolveEpisodeVitalSigns(currentEpisode.managementRef);
    if (vitalsResult.status === "allowed") {
      latestVitals = vitalsResult.latest;
      timelineEvents.push(...buildVitalSignTimelineEvents(vitalsResult.history));
    }

    const labOrdersResult = await resolveEpisodeLaboratoryOrders(currentEpisode.managementRef);
    if (labOrdersResult.status === "allowed") {
      timelineEvents.push(...buildLaboratoryTimelineEvents(labOrdersResult.orders));
    }

    const effectiveLabResult = await resolveEffectiveLaboratoryResults(currentEpisode.managementRef);
    if (effectiveLabResult.status === "allowed") {
      recentLabResults = effectiveLabResult.entries.slice(0, 5);
    }
  }

  if (summaryResult.status !== "allowed") {
    return (
      <>
        <div className="clinical-grid">
          {renderLocationCard(currentLocation)}
          <ClinicalCard title="Últimos sinais vitais">{renderVitalSignValues(latestVitals)}</ClinicalCard>
          <ClinicalCard title="Exames recentes">{renderLaboratoryResultsSummary(recentLabResults, patientRef)}</ClinicalCard>
        </div>
        <ClinicalSection title="Linha do tempo">
          <ClinicalTimeline events={timelineEvents} />
        </ClinicalSection>
      </>
    );
  }

  const { summary } = summaryResult;

  if (summary.currentEpisode === null) {
    return (
      <>
        <div className="clinical-grid">
          {renderLocationCard(currentLocation)}
          <ClinicalCard title="Últimos sinais vitais">{renderVitalSignValues(latestVitals)}</ClinicalCard>
          <ClinicalCard title="Exames recentes">{renderLaboratoryResultsSummary(recentLabResults, patientRef)}</ClinicalCard>
        </div>
        <ClinicalSection title="Linha do tempo">
          <ClinicalTimeline events={timelineEvents} />
        </ClinicalSection>
      </>
    );
  }

  const currentSummaryEpisode = summary.currentEpisode;

  return (
    <>
      <div className="clinical-grid">
        <ClinicalCard title="Episódio atual">
          <p>
            <StatusBadge tone={currentSummaryEpisode.status === "open" ? "success" : "neutral"}>
              {EPISODE_STATUS_LABEL[currentSummaryEpisode.status]}
            </StatusBadge>
          </p>
          <p>Aberto em {formatDateTime(currentSummaryEpisode.openedAt)}</p>
        </ClinicalCard>

        {renderLocationCard(currentLocation)}

        <ClinicalCard title="Últimos sinais vitais">{renderVitalSignValues(latestVitals)}</ClinicalCard>

        <ClinicalCard title="Exames recentes">{renderLaboratoryResultsSummary(recentLabResults, patientRef)}</ClinicalCard>

        <ClinicalCard title="Última evolução médica">
          {summary.lastMedicineNote === null ? (
            <EmptyState message="Nenhuma evolução médica finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastMedicineNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastMedicineNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastMedicineNote.noteKind]}
              <br />
              <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMedicineNote.managementRef}`}>
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Última evolução de enfermagem">
          {summary.lastNursingNote === null ? (
            <EmptyState message="Nenhuma evolução de enfermagem finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastNursingNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastNursingNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastNursingNote.noteKind]}
              <br />
              <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastNursingNote.managementRef}`}>
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Última multiprofissional">
          {summary.lastMultiprofessionalNote === null ? (
            <EmptyState message="Nenhuma evolução multiprofissional finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastMultiprofessionalNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastMultiprofessionalNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastMultiprofessionalNote.noteKind]}
              <br />
              <Link
                href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMultiprofessionalNote.managementRef}`}
              >
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Atividade">
          <p>Evoluções finalizadas: {summary.totalFinalized}</p>
          <p>
            Médicas: {summary.medicineFinalizedCount} · Enfermagem: {summary.nursingFinalizedCount} ·
            Multiprofissionais: {summary.multiprofessionalFinalizedCount}
          </p>
          <p>Rascunhos pendentes: {summary.draftCount}</p>
        </ClinicalCard>
      </div>

      <ClinicalSection title="Linha do tempo">
        <ClinicalTimeline events={timelineEvents} />
      </ClinicalSection>
    </>
  );
}

function groupNotesByDate(
  notes: ClinicalNoteListItem[],
): { dateLabel: string; notes: ClinicalNoteListItem[] }[] {
  const groups = new Map<string, ClinicalNoteListItem[]>();

  for (const note of notes) {
    const dateKey = note.createdAt.slice(0, 10);
    const list = groups.get(dateKey) ?? [];
    list.push(note);
    groups.set(dateKey, list);
  }

  const todayKey = new Date().toISOString().slice(0, 10);

  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([dateKey, notesForDate]) => ({
      dateLabel:
        dateKey === todayKey ? "Hoje" : new Date(`${dateKey}T00:00:00`).toLocaleDateString("pt-BR"),
      notes: notesForDate,
    }));
}

async function renderNotesTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus } | null,
  activeFilter: NoteFilter,
) {
  if (currentEpisode === null) {
    return <EmptyState message="Sem episódio assistencial para exibir evoluções." />;
  }

  const notesResult = await resolveEpisodeClinicalNotes(currentEpisode.managementRef);

  if (notesResult.status !== "allowed") {
    return <EmptyState message="Evoluções indisponíveis." />;
  }

  const filteredNotes = notesResult.notes.filter(
    (note) => activeFilter === "all" || classifyDiscipline(note.discipline) === activeFilter,
  );
  const groups = groupNotesByDate(filteredNotes);

  return (
    <>
      <nav aria-label="Filtrar evoluções" className="state-actions">
        {NOTE_FILTERS.map((option) => (
          <Link
            aria-current={activeFilter === option.key ? "page" : undefined}
            className={activeFilter === option.key ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=evolucoes&filter=${option.key}`}
            key={option.key}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {filteredNotes.length === 0 ? (
        <EmptyState message="Nenhuma evolução registrada com este filtro." />
      ) : (
        <div className="clinical-section">
          {groups.map((group) => (
            <div key={group.dateLabel}>
              <h3>{group.dateLabel}</h3>
              <ul className="referral-list">
                {group.notes.map((note) => (
                  <li className="referral-item" key={note.managementRef}>
                    <Link
                      className="referral-item__name"
                      href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${note.managementRef}`}
                    >
                      {NOTE_KIND_LABEL[note.noteKind]}
                    </Link>{" "}
                    <StatusBadge tone={note.status === "draft" ? "warning" : "success"}>
                      {note.status === "draft" ? "Rascunho" : "Finalizada"}
                    </StatusBadge>
                    <p>
                      {formatDateTime(note.createdAt)} · {note.authorDisplayName ?? "Autor não disponível"}
                    </p>
                    {note.preview !== null ? <p>{note.preview}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {notesResult.canManage && notesResult.episodeStatus === "open" ? (
        <>
          <h3>Nova evolução</h3>
          <CreateClinicalNoteForm episodeRef={currentEpisode.managementRef} patientRef={patientRef} />
        </>
      ) : null}
    </>
  );
}

function renderTrendChart(trendPoints: VitalSignTrendPoint[], activeTrend: TrendFilter) {
  const series: { label: string; values: (number | null)[] }[] =
    activeTrend === "pa"
      ? [
          { label: "PAS", values: trendPoints.map((point) => point.systolicBp) },
          { label: "PAD", values: trendPoints.map((point) => point.diastolicBp) },
        ]
      : activeTrend === "fc"
        ? [{ label: "FC", values: trendPoints.map((point) => point.heartRate) }]
        : activeTrend === "fr"
          ? [{ label: "FR", values: trendPoints.map((point) => point.respiratoryRate) }]
          : activeTrend === "spo2"
            ? [{ label: "SpO₂", values: trendPoints.map((point) => point.oxygenSaturation) }]
            : activeTrend === "temp"
              ? [{ label: "Temperatura", values: trendPoints.map((point) => point.temperature) }]
              : [{ label: "Glicemia", values: trendPoints.map((point) => point.capillaryGlucose) }];

  const validPointCount = trendPoints.filter((_, index) =>
    series.some((serie) => serie.values[index] !== null),
  ).length;

  if (validPointCount < 2) {
    return <EmptyState message="Dados insuficientes para exibir tendência (mínimo de dois registros)." />;
  }

  const allValues = series.flatMap((serie) => serie.values).filter((value): value is number => value !== null);
  const width = 480;
  const height = 140;
  const padding = 16;
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const range = max - min || 1;
  const stepX = trendPoints.length > 1 ? (width - padding * 2) / (trendPoints.length - 1) : 0;

  return (
    <>
      <svg
        aria-label={`Gráfico de tendência: ${series.map((serie) => serie.label).join(" / ")}`}
        className="vital-sign-trend-svg"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        {series.map((serie, seriesIndex) => {
          const points = serie.values
            .map((value, index) =>
              value === null
                ? null
                : `${(padding + index * stepX).toFixed(1)},${(height - padding - ((value - min) / range) * (height - padding * 2)).toFixed(1)}`,
            )
            .filter((point): point is string => point !== null)
            .join(" ");

          return (
            <polyline
              className={`vital-sign-trend-line vital-sign-trend-line--${seriesIndex}`}
              fill="none"
              key={serie.label}
              points={points}
            />
          );
        })}
      </svg>
      <p className="vital-sign-trend-legend">
        {series.map((serie) => serie.label).join(" · ")} — {trendPoints.length} registros
      </p>
    </>
  );
}

async function renderVitalSignsTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus } | null,
  activeTrend: TrendFilter,
) {
  if (currentEpisode === null) {
    return <EmptyState message="Sem episódio assistencial para exibir sinais vitais." />;
  }

  const vitalsResult = await resolveEpisodeVitalSigns(currentEpisode.managementRef);

  if (vitalsResult.status !== "allowed") {
    return <EmptyState message="Sinais vitais indisponíveis." />;
  }

  const trendsResult = await resolveVitalSignTrends(currentEpisode.managementRef);
  const trendPoints = trendsResult.status === "allowed" ? trendsResult.points : [];

  return (
    <>
      <ClinicalCard title="Última aferição">{renderVitalSignValues(vitalsResult.latest)}</ClinicalCard>

      {vitalsResult.canManage && vitalsResult.episodeStatus === "open" ? (
        <CreateVitalSignForm episodeRef={currentEpisode.managementRef} patientRef={patientRef} />
      ) : null}

      <ClinicalSection title="Tendências">
        <nav aria-label="Filtrar tendência" className="state-actions">
          {TREND_FILTERS.map((option) => (
            <Link
              aria-current={activeTrend === option.key ? "page" : undefined}
              className={activeTrend === option.key ? "button" : "button button--secondary"}
              href={`/painel/assistencia/pacientes/${patientRef}?tab=sinais-vitais&trend=${option.key}`}
              key={option.key}
            >
              {option.label}
            </Link>
          ))}
        </nav>
        {renderTrendChart(trendPoints, activeTrend)}
      </ClinicalSection>

      <ClinicalSection title="Histórico">
        {vitalsResult.history.length === 0 ? (
          <EmptyState message="Nenhum sinal vital registrado neste episódio." />
        ) : (
          <ul className="referral-list">
            {vitalsResult.history.map((record) => (
              <li className="referral-item" key={record.managementRef}>
                <span className="referral-item__name">{formatDateTime(record.recordedAt)}</span>{" "}
                {record.isCorrected ? <StatusBadge tone="warning">Corrigido</StatusBadge> : null}
                {record.correctsRecordRef !== null ? (
                  <StatusBadge tone="neutral">Correção</StatusBadge>
                ) : null}
                {record.isCorrected ? <p>Este registro foi posteriormente corrigido.</p> : null}
                {record.correctsRecordRef !== null ? (
                  <p>
                    Corrige aferição de{" "}
                    {record.correctsRecordRecordedAt !== null
                      ? formatDateTime(record.correctsRecordRecordedAt)
                      : ""}
                    .
                  </p>
                ) : null}
                {renderVitalSignValues(record)}
                {vitalsResult.canManage && vitalsResult.episodeStatus === "open" && !record.isCorrected ? (
                  <CorrectVitalSignControl
                    defaults={{
                      recordedAt: toDatetimeLocalValue(new Date(record.recordedAt)),
                      systolicBp: record.systolicBp,
                      diastolicBp: record.diastolicBp,
                      meanArterialPressure: record.meanArterialPressure,
                      heartRate: record.heartRate,
                      respiratoryRate: record.respiratoryRate,
                      oxygenSaturation: record.oxygenSaturation,
                      temperature: record.temperature,
                      capillaryGlucose: record.capillaryGlucose,
                      painScore: record.painScore,
                      glasgowTotal: record.glasgowTotal,
                    }}
                    episodeRef={currentEpisode.managementRef}
                    patientRef={patientRef}
                    recordRef={record.managementRef}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </ClinicalSection>
    </>
  );
}

async function renderExamsTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus } | null,
  activeExamFilter: ExamFilter,
) {
  if (currentEpisode === null) {
    return <EmptyState message="Sem episódio assistencial para exibir exames." />;
  }

  const ordersResult = await resolveEpisodeLaboratoryOrders(currentEpisode.managementRef);

  if (ordersResult.status !== "allowed") {
    return <EmptyState message="Exames laboratoriais indisponíveis." />;
  }

  const filteredOrders = ordersResult.orders.filter((order) => matchesExamFilter(order.status, activeExamFilter));
  const canWrite = ordersResult.canManage && ordersResult.episodeStatus === "open";

  return (
    <>
      {canWrite ? <CreateLaboratoryOrderForm episodeRef={currentEpisode.managementRef} patientRef={patientRef} /> : null}

      <nav aria-label="Filtrar exames" className="state-actions">
        {EXAM_FILTERS.map((option) => (
          <Link
            aria-current={activeExamFilter === option.key ? "page" : undefined}
            className={activeExamFilter === option.key ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=exames&examFilter=${option.key}`}
            key={option.key}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {filteredOrders.length === 0 ? (
        <EmptyState message="Nenhuma solicitação de exame com este filtro." />
      ) : (
        <ul className="referral-list">
          {filteredOrders.map((order) => (
            <li className="referral-item" key={order.managementRef}>
              <span className="referral-item__name">{formatDateTime(order.requestedAt)}</span>{" "}
              <StatusBadge tone={order.status === "cancelled" ? "neutral" : "success"}>
                {LABORATORY_ORDER_STATUS_LABEL[order.status]}
              </StatusBadge>
              <p>
                Solicitado{order.requestedByDisplayName !== null ? ` por ${order.requestedByDisplayName}` : ""}
                {order.collectedAt !== null
                  ? ` · Coletado em ${formatDateTime(order.collectedAt)}${order.collectedByDisplayName !== null ? ` por ${order.collectedByDisplayName}` : ""}`
                  : ""}
              </p>

              {canWrite && order.status === "requested" ? (
                <MarkOrderCollectedControl orderRef={order.managementRef} patientRef={patientRef} />
              ) : null}
              {canWrite && order.status !== "cancelled" && order.status !== "resulted" ? (
                <CancelOrderControl orderRef={order.managementRef} patientRef={patientRef} />
              ) : null}

              <ul className="referral-list">
                {order.items.map((item) => (
                  <li className="laboratory-order-item" key={item.managementRef}>
                    <span className="referral-item__name">{item.examName}</span>
                    {item.specimenType !== null ? <span> · {item.specimenType}</span> : null}

                    {item.latestResult === null ? (
                      <EmptyState message="Sem resultado." />
                    ) : (
                      <>
                        {renderLaboratoryResultComponents(item.latestResult.components)}
                        <p>{item.latestResult.status === "final" ? "Resultado final" : "Resultado preliminar"}</p>
                        {canWrite && order.status !== "cancelled" && item.latestResult.status === "preliminary" ? (
                          <FinalizeLaboratoryResultControl
                            defaults={item.latestResult.components.map(toComponentFormDefaults)}
                            itemRef={item.managementRef}
                            orderRef={order.managementRef}
                            patientRef={patientRef}
                            preliminaryResultRef={item.latestResult.managementRef}
                          />
                        ) : null}
                      </>
                    )}

                    {canWrite && order.status !== "cancelled" ? (
                      <CreateLaboratoryResultForm
                        examName={item.examName}
                        itemRef={item.managementRef}
                        orderRef={order.managementRef}
                        patientRef={patientRef}
                      />
                    ) : null}

                    {item.results.length > 0 ? (
                      <ul className="referral-list">
                        {item.results.map((result) => (
                          <li className="referral-item" key={result.managementRef}>
                            <span className="referral-item__name">{formatDateTime(result.resultedAt)}</span>{" "}
                            {result.supersededBy !== null && result.supersededBy.reason === "finalization" ? (
                              <StatusBadge tone="neutral">Substituído pelo resultado final</StatusBadge>
                            ) : null}
                            {result.supersededBy !== null && result.supersededBy.reason === "correction" ? (
                              <StatusBadge tone="warning">Corrigido</StatusBadge>
                            ) : null}
                            {result.supersessionReason === "correction" ? (
                              <StatusBadge tone="neutral">Correção</StatusBadge>
                            ) : null}
                            {result.supersededBy !== null && result.supersededBy.reason === "correction" ? (
                              <p>Este resultado foi posteriormente corrigido.</p>
                            ) : null}
                            {result.supersessionReason !== null && result.supersedesResultResultedAt !== null ? (
                              <p>
                                {result.supersessionReason === "finalization"
                                  ? "Substitui resultado preliminar de "
                                  : "Corrige resultado final de "}
                                {formatDateTime(result.supersedesResultResultedAt)}.
                              </p>
                            ) : null}
                            {renderLaboratoryResultComponents(result.components)}
                            <p>{result.status === "final" ? "Resultado final" : "Resultado preliminar"}</p>
                            {canWrite &&
                            order.status !== "cancelled" &&
                            result.supersededBy === null &&
                            result.status === "final" ? (
                              <CorrectLaboratoryResultControl
                                defaults={result.components.map(toComponentFormDefaults)}
                                itemRef={item.managementRef}
                                orderRef={order.managementRef}
                                patientRef={patientRef}
                                resultRef={result.managementRef}
                              />
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function renderMovementsTab(
  episodes: { managementRef: string; status: EpisodeStatus }[],
) {
  if (episodes.length === 0) {
    return <EmptyState message="Nenhum episódio assistencial registrado para este paciente." />;
  }

  const allEntries: (BedLocation & { episodeLabel: string })[] = [];

  await Promise.all(
    episodes.map(async (episode, index) => {
      const occupancyResult = await resolveEpisodeOccupancy(episode.managementRef);
      if (occupancyResult.status === "allowed") {
        for (const entry of occupancyResult.history) {
          allEntries.push({ ...entry, episodeLabel: `Episódio ${episodes.length - index}` });
        }
      }
    }),
  );

  if (allEntries.length === 0) {
    return <EmptyState message="Nenhuma movimentação de leito registrada para este paciente." />;
  }

  allEntries.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return (
    <ul className="referral-list">
      {allEntries.map((entry) => (
        <li className="referral-item" key={entry.managementRef}>
          <span className="referral-item__name">{entry.episodeLabel}</span>
          <p>
            {entry.unitDisplayName} · {entry.sectorDisplayName} · {entry.bedDisplayName}
          </p>
          <p>
            Início: {formatDateTime(entry.startedAt)} · Fim:{" "}
            {entry.endedAt !== null ? formatDateTime(entry.endedAt) : "em curso"}
          </p>
        </li>
      ))}
    </ul>
  );
}

function renderMovementHistory(history: BedLocation[]) {
  if (history.length === 0) {
    return null;
  }

  return (
    <div>
      <h4>Movimentações</h4>
      <ul className="referral-list">
        {history.map((entry) => (
          <li key={entry.managementRef}>
            {entry.unitDisplayName} · {entry.sectorDisplayName} · {entry.bedDisplayName} ·{" "}
            {formatDateTime(entry.startedAt)} até{" "}
            {entry.endedAt !== null ? formatDateTime(entry.endedAt) : "atual"}
          </li>
        ))}
      </ul>
    </div>
  );
}

async function renderEpisodesTab(
  episodes: { managementRef: string; status: EpisodeStatus; openedAt: string; closedAt: string | null; finalizedNoteCount: number; draftNoteCount: number }[],
  patientRef: string,
  canManageEpisodes: boolean,
) {
  if (episodes.length === 0) {
    return <EmptyState message="Nenhum episódio assistencial registrado para este paciente." />;
  }

  const occupancyByEpisodeRef = new Map<
    string,
    { current: BedLocation | null; history: BedLocation[] }
  >();

  await Promise.all(
    episodes.map(async (episode) => {
      const occupancyResult = await resolveEpisodeOccupancy(episode.managementRef);
      if (occupancyResult.status === "allowed") {
        occupancyByEpisodeRef.set(episode.managementRef, {
          current: occupancyResult.current,
          history: occupancyResult.history,
        });
      }
    }),
  );

  const hasOpenEpisodeWithoutBed = episodes.some(
    (episode) =>
      episode.status === "open" &&
      occupancyByEpisodeRef.get(episode.managementRef)?.current == null,
  );
  const hasOpenEpisodeWithBed = episodes.some(
    (episode) =>
      episode.status === "open" &&
      occupancyByEpisodeRef.get(episode.managementRef)?.current != null,
  );

  const availableBedsResult =
    canManageEpisodes && (hasOpenEpisodeWithoutBed || hasOpenEpisodeWithBed)
      ? await resolveHospitalAvailableBeds()
      : null;
  const availableBeds =
    availableBedsResult !== null && availableBedsResult.status === "allowed"
      ? availableBedsResult.beds
      : [];

  return (
    <ul className="referral-list">
      {episodes.map((episode, index) => {
        const occupancy = occupancyByEpisodeRef.get(episode.managementRef);

        return (
          <li className="referral-item" key={episode.managementRef}>
            <span className="referral-item__name">Episódio {episodes.length - index}</span>{" "}
            <StatusBadge tone={episode.status === "open" ? "success" : "neutral"}>
              {EPISODE_STATUS_LABEL[episode.status]}
            </StatusBadge>
            <p>
              {formatDateTime(episode.openedAt)}
              {episode.closedAt !== null ? ` → ${formatDateTime(episode.closedAt)}` : ""}
            </p>
            <p>
              Evoluções finalizadas: {episode.finalizedNoteCount} · rascunhos: {episode.draftNoteCount}
            </p>
            {canManageEpisodes && episode.status === "open" ? (
              <EpisodeCloseControl episodeRef={episode.managementRef} patientRef={patientRef} />
            ) : null}

            {occupancy !== undefined ? (
              <>
                {renderLocationCard(occupancy.current)}
                {episode.status === "open" && canManageEpisodes ? (
                  occupancy.current === null ? (
                    <AssignBedForm
                      availableBeds={availableBeds}
                      episodeRef={episode.managementRef}
                      patientRef={patientRef}
                    />
                  ) : (
                    <>
                      <TransferBedForm
                        availableBeds={availableBeds}
                        episodeRef={episode.managementRef}
                        patientRef={patientRef}
                      />
                      <ReleaseBedControl episodeRef={episode.managementRef} patientRef={patientRef} />
                    </>
                  )
                ) : null}
                {renderMovementHistory(occupancy.history)}
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function renderDataTab(patient: {
  fullName: string;
  preferredName: string | null;
  birthDate: string | null;
  localRecordNumber: string | null;
}) {
  return (
    <ul className="referral-list">
      <li>Nome completo: {patient.fullName}</li>
      {patient.preferredName !== null ? <li>Nome preferido: {patient.preferredName}</li> : null}
      {formatBirthDate(patient.birthDate) !== null ? (
        <li>Data de nascimento: {formatBirthDate(patient.birthDate)}</li>
      ) : null}
      {patient.localRecordNumber !== null ? (
        <li>Prontuário local: {patient.localRecordNumber}</li>
      ) : null}
    </ul>
  );
}
