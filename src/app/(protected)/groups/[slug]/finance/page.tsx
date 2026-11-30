import Link from "next/link";
import { loadGroup } from "@/features/groups/server";
import { loadFinance } from "@/features/finance/server";
import { FinancePanel } from "@/features/finance/panel";
export default async function FinancePage({
  params,
}: {
  params: Promise<{ slug: string }>;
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
  return <FinancePanel data={data} slug={slug} />;
}
