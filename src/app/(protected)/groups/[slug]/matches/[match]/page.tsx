import { notFound } from "next/navigation";
import { loadGroup } from "@/features/groups/server";
import { readSport } from "@/features/sports/server";
import { uuid } from "@/features/sports/view";
import { SportMatchPanel } from "@/features/sports/panel";
export const metadata = { title: "Participantes e histórico esportivo" };
export default async function MatchPage({
  params,
}: {
  params: Promise<{ slug: string; match: string }>;
}) {
  const { slug, match } = await params;
  if (!uuid(match)) notFound();
  const { group, role } = await loadGroup(slug);
  const manager = role === "owner" || role === "admin";
  const [data, history] = await Promise.all([
    readSport("data", group.id, match),
    manager ? readSport("history", group.id) : Promise.resolve(null),
  ]);
  if (!data)
    return (
      <p role="status">
        Participações ocasionais em preparação neste ambiente. Nenhuma alteração
        foi salva.
      </p>
    );
  return (
    <div className="mx-auto max-w-5xl">
      <SportMatchPanel
        data={data}
        history={history}
        slug={slug}
        match={match}
        timezone={group.timezone}
      />
    </div>
  );
}
