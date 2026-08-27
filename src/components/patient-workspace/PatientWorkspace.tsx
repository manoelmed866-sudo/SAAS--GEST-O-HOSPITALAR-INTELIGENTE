// Sprint 09 - Casca do workspace do paciente (cabecalho + sidebar + conteudo)
//
// Puramente estrutural: PatientHeader fica acima, PatientSidebar e o
// conteudo da aba ativa ficam lado a lado abaixo. Nenhuma logica de dado
// aqui - a pagina decide o que passar.

export function PatientWorkspace({
  header,
  sidebar,
  children,
}: {
  header: React.ReactNode;
  sidebar: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="patient-workspace">
      {header}
      <div className="patient-workspace__body">
        {sidebar}
        <div className="patient-workspace__content">{children}</div>
      </div>
    </div>
  );
}
