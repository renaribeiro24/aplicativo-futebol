import Link from "next/link";
import { loadGroup } from "@/features/groups/server";
import { loadFinance, loadRevenues } from "@/features/finance/server";
import { FinancePanel } from "@/features/finance/panel";
export default async function FinancePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { group } = await loadGroup(slug);
  const data = await loadFinance(group.id);
  if (!data)
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Financeiro em preparação</h1>
        <p>
          O esquema deste ambiente ainda não disponibiliza estas operações.
          Nenhuma alteração foi salva.
        </p>
        <Link className="text-primary underline" href={"/groups/" + slug}>
          Voltar ao grupo
        </Link>
      </div>
    );
  const raw = await searchParams;
  const filters: Record<string, string | undefined> = {};
  for (const key of [
    "income_from",
    "income_until",
    "income_category",
    "income_offset",
  ]) {
    const value = raw?.[key];
    if (Array.isArray(value)) throw Error("Filtro duplicado.");
    filters[key] = value;
  }
  const revenues =
    data.manager === true && data.revenuesReady === true
      ? await loadRevenues(group.id, String(data.today), filters)
      : undefined;
  return <FinancePanel data={data} slug={slug} revenues={revenues} />;
}
