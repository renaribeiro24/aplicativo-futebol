import { randomUUID } from "node:crypto";
import Link from "next/link";
import { SportForm } from "./form";
import { rows, field, instant, type SportRow } from "./view";
export function SportInboxPanel({
  inbox,
  code,
  demo = false,
}: {
  inbox: SportRow;
  code: SportRow;
  demo?: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {demo && (
        <p role="status" className="feedback-error">
          Demonstração sintética isolada. Gravações desativadas.
        </p>
      )}
      <Link href="/dashboard" className="text-primary underline">
        ← Dashboard
      </Link>
      <h1 className="text-3xl font-semibold">
        Minhas participações ocasionais
      </h1>
      <p>
        Um convite de partida não concede vínculo permanente, acesso ao elenco
        ou às configurações do grupo.
      </p>
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <h2 className="text-xl font-semibold">
          Meu código para receber convites
        </h2>
        {code.code ? (
          <label className="grid gap-2 text-sm">
            Código para compartilhar
            <input
              readOnly
              className="form-control min-w-0"
              value={field(code, "code")}
            />
          </label>
        ) : (
          <SportForm
            op="create_code"
            request={randomUUID()}
            label="Gerar meu código de convite"
            disabled={demo}
          />
        )}
        <p className="text-sm text-muted-foreground">
          Compartilhe voluntariamente com o gestor que poderá convidar você.
          Este código não é senha e não concede acesso a dados privados.
        </p>
      </section>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Convites recebidos</h2>
        {rows(inbox.invitations).length ? (
          rows(inbox.invitations).map((i) => (
            <article
              key={field(i, "id")}
              className="space-y-3 rounded-xl border border-border bg-card p-5"
            >
              <h3 className="text-lg font-semibold [overflow-wrap:anywhere]">
                {field(i, "title")}
              </h3>
              <p>{field(i, "group")}</p>
              <p className="text-sm">
                Início:{" "}
                {instant(field(i, "starts"), field(i, "timezone") || "UTC")} ·
                Fim: {instant(field(i, "ends"), field(i, "timezone") || "UTC")}
              </p>
              <p>
                {(
                  {
                    pending: "Pendente",
                    accepted: "Aceito",
                    declined: "Recusado",
                    revoked: "Revogado",
                  } as Record<string, string>
                )[field(i, "state")] ?? "Indisponível"}
              </p>
              {i.state === "accepted" && (
                <p>
                  Local: {field(i, "venue") || "Não informado"}
                  {i.address ? " · " + field(i, "address") : ""} · participação{" "}
                  {field(i, "participation") === "confirmed"
                    ? "confirmada"
                    : "cancelada"}
                </p>
              )}
              {i.state === "pending" && i.status === "scheduled" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {(["accept", "decline"] as const).map((op) => (
                    <SportForm
                      key={op}
                      op={op}
                      request={randomUUID()}
                      label={
                        op === "accept"
                          ? "Aceitar participação nesta partida"
                          : "Recusar convite"
                      }
                      disabled={demo}
                    >
                      <input type="hidden" name="id" value={field(i, "id")} />
                    </SportForm>
                  ))}
                </div>
              )}
            </article>
          ))
        ) : (
          <p>Nenhum convite recebido.</p>
        )}
      </section>
    </div>
  );
}
