// Sprint 09 - Selo de status semantico
//
// Cores com significado real (draft/finalized, aberto/fechado, livre/
// ocupado), nunca decorativas. `tone="soon"` e reservado exclusivamente para
// modulos ainda nao implementados ("Em breve"), nunca para dado clinico real.

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "soon";

export function StatusBadge({
  tone,
  children,
}: {
  tone: StatusTone;
  children: React.ReactNode;
}) {
  return (
    <span className="clinical-status-badge" data-tone={tone}>
      {children}
    </span>
  );
}
