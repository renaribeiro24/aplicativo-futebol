import { readSport } from "@/features/sports/server";
import { SportInboxPanel } from "@/features/sports/inbox";
export const metadata = { title: "Minhas participações ocasionais" };
export default async function Participations() {
  const [inbox, code] = await Promise.all([
    readSport("inbox"),
    readSport("code"),
  ]);
  return inbox && code ? (
    <SportInboxPanel inbox={inbox} code={code} />
  ) : (
    <p role="status">
      Convites de partida em preparação neste ambiente. Nenhuma participação foi
      confirmada.
    </p>
  );
}
