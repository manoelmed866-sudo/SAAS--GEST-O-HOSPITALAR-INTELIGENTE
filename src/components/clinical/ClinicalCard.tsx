// Sprint 09 - Bloco visual padrao para informacao clinica derivada
//
// Puramente apresentacional (sem estado, sem dado). Usado para agrupar cada
// bloco do resumo clinico (episodio atual, localizacao, ultima evolucao por
// disciplina, atividade) com o mesmo tratamento visual.

export function ClinicalCard({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="clinical-card">
      {title ? <h3>{title}</h3> : null}
      {children}
    </div>
  );
}
