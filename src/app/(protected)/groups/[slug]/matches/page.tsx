import Link from "next/link";
import { loadGroup } from "@/features/groups/server";
import { readSport } from "@/features/sports/server";
import { rows, field, instant } from "@/features/sports/view";
export const metadata = { title: "Partidas e convidados" };
export default async function MatchesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { group } = await loadGroup(slug);
  const data = await readSport("matches", group.id);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link className="text-primary underline" href={"/groups/" + slug}>
        ← Voltar ao grupo
      </Link>
      <h1 className="text-3xl font-semibold">
        Partidas e convidados · {group.name}
      </h1>
      {data ? (
        <>
          <p>
            Abra uma partida existente para consultar participantes e, quando
            autorizado, administrar convidados e registros esportivos.
          </p>
          {rows(data.matches).length ? (
            <ul className="grid gap-4 sm:grid-cols-2">
              {rows(data.matches).map((m) => (
                <li
                  key={field(m, "id")}
                  className="rounded-xl border border-border bg-card p-5"
                >
                  <Link
                    className="text-primary underline [overflow-wrap:anywhere]"
                    href={"/groups/" + slug + "/matches/" + field(m, "id")}
                  >
                    {field(m, "title")}
                  </Link>
                  <p className="text-sm">
                    {field(m, "status") === "completed"
                      ? "Concluída"
                      : "Agendada"}{" "}
                    · {instant(field(m, "starts"), group.timezone)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              Nenhuma partida cadastrada. A criação de agendas/partidas
              permanece nos fluxos próprios; esta área não gera jogos
              automaticamente.
            </p>
          )}
          {data.manager === true && (
            <Link
              href={"/groups/" + slug + "/guests"}
              className="block text-primary underline"
            >
              Histórico e vinculação de convidados
            </Link>
          )}
        </>
      ) : (
        <p role="status">
          Convidados por partida em preparação. A migration C ainda precisa de
          homologação e autorização de aplicação neste ambiente.
        </p>
      )}
    </div>
  );
}
