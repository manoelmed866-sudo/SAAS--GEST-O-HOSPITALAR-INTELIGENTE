// Sprint 09 - Bloco visual padrao para os estados de acesso (negado,
// hospital ausente, contexto invalido, falha tecnica) dentro de uma aba do
// workspace do paciente. Nao decide autorizacao: apenas exibe o resultado ja
// decidido pelo resolver server-side.

export function AccessState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="access-state" role="status">
      <h3>{title}</h3>
      <p>{message}</p>
      {action}
    </div>
  );
}
