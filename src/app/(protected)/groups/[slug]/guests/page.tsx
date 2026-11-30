import { loadManagedGroup } from "@/features/groups/server";
import { readSport } from "@/features/sports/server";
import { SportHistoryPanel } from "@/features/sports/panel";
export const metadata = { title: "Histórico de convidados" };
export default async function GuestsHistory({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { group } = await loadManagedGroup(slug);
  const data = await readSport("history", group.id);
  return (
    <div className="mx-auto max-w-5xl">
      {data ? (
        <SportHistoryPanel data={data} slug={slug} />
      ) : (
        <p role="status">
          Histórico esportivo em preparação neste ambiente. Nenhuma associação
          foi realizada.
        </p>
      )}
    </div>
  );
}
