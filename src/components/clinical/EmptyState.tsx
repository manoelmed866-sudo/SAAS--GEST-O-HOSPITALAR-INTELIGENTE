// Sprint 09 - Estado vazio padrao ("nenhum episodio", "nenhuma evolucao"
// etc.). Nunca inventa dado: apenas comunica a ausencia.

export function EmptyState({ message }: { message: string }) {
  return <p className="empty-state">{message}</p>;
}
