// Sprint 09 - Secao com titulo para agrupar blocos clinicos (grid de cards,
// listas, etc.) dentro de uma aba do workspace do paciente.

export function ClinicalSection({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="clinical-section">
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}
