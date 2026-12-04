import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactNode } from "react";
const m = vi.hoisted(() => ({
  load: vi.fn(),
  finance: vi.fn(async () => null),
  rows: vi.fn(),
  head: vi.fn(),
  panel: vi.fn(() => null),
  filters: vi.fn(),
  select: vi.fn(),
  tables: vi.fn(),
  members: vi.fn(),
}));
vi.mock("@/app/(protected)/groups/[slug]/members/page", () => ({
  default: async ({ params }: { params: Promise<{ slug: string }> }) =>
    m.members(await params),
}));
vi.mock("@/features/groups/server", () => ({ loadManagedGroup: m.load }));
vi.mock("@/features/groups/actions", () => ({ updateGroupDetails: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw Error("NEXT_REDIRECT:" + path);
  },
  notFound: () => {
    throw Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children }: { children: ReactNode }) =>
    createElement("form", null, children),
}));
vi.mock("@/features/groups/operations/panel", () => ({
  OperationsPanel: m.panel,
  SettingsPager: () => null,
}));
vi.mock("@/features/groups/operations/forms", () => ({
  VenueForm: () => null,
}));
vi.mock("@/features/groups/location/server", () => ({
  readLocationState: vi.fn(async () => ({
    ready: false,
    primaryId: null,
    venues: [],
  })),
}));
vi.mock("@/features/groups/location/provider", () => ({
  searchConfigured: () => false,
}));
vi.mock("@/features/groups/location/form", () => ({
  PrimaryLocationForm: () =>
    createElement(
      "fieldset",
      { disabled: true },
      "Banco de localização pendente",
    ),
}));
vi.mock("@/features/finance/server", () => ({ loadFinance: m.finance }));
vi.mock("@/features/finance/panel", () => ({
  FinancePanel: () => createElement("section", null, "Gestão financeira D"),
}));
import Settings from "@/app/(protected)/groups/[slug]/settings/page";
import Section from "@/app/(protected)/groups/[slug]/settings/[section]/page";
import { ParticipationPreparation } from "@/features/groups/operations/participation";
const section = (name: string) =>
  Section({ params: Promise.resolve({ slug: "alpha", section: name }) });
describe("settings hub and subpages — synthetic local fixtures only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.members.mockResolvedValue(
      createElement("section", null, "Gestão de integrantes"),
    );
    m.head.mockResolvedValue({ data: null, error: null, count: 2 });
    m.rows.mockResolvedValue({ data: [], error: null, count: 0 });
    const from = (table: string) => {
      m.tables(table);
      const chain = {
        select: m.select,
        eq: m.filters,
        is: vi.fn(),
        order: vi.fn(),
        limit: m.rows,
        range: m.rows,
        then: (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown,
        ) => m.head().then(resolve, reject),
      };
      for (const fn of [chain.select, chain.eq, chain.is, chain.order])
        fn.mockReturnValue(chain);
      return chain;
    };
    m.load.mockResolvedValue({
      db: { from },
      role: "owner",
      group: {
        id: "fixture-a",
        name: "Turma sintética",
        description: "",
        timezone: "America/Sao_Paulo",
      },
    });
  });
  it("renders four distinct cards, real counts and responsive grid without forms", async () => {
    const html = renderToStaticMarkup(
      await Settings({ params: Promise.resolve({ slug: "alpha" }) }),
    );
    for (const path of ["general", "members", "schedule", "finance"])
      expect(html).toContain(`/groups/alpha/settings/${path}`);
    expect(html.match(/<h2/g) ?? []).toHaveLength(4);
    expect(html).toContain("md:grid-cols-2 lg:grid-cols-3");
    expect(html).toContain("2 integrante(s) ativo(s)");
    expect(html).not.toContain("<form");
    expect(m.select.mock.calls.every((c) => c[1].head === true)).toBe(true);
    expect(m.filters).toHaveBeenCalledWith("group_id", "fixture-a");
  });
  it("never shows a failed counter as zero or leaks upstream errors", async () => {
    m.head.mockResolvedValue({
      data: null,
      count: null,
      error: { message: "private detail" },
    });
    const html = renderToStaticMarkup(
      await Settings({ params: Promise.resolve({ slug: "alpha" }) }),
    );
    expect(html).toContain("Indicador indisponível");
    expect(html).not.toContain("private detail");
  });
  it("keeps general data fields on their own page without financial or membership queries", async () => {
    const html = renderToStaticMarkup(await section("general"));
    for (const field of ["name", "description"])
      expect(html).toContain(`name="${field}"`);
    expect(html).toContain("Voltar à administração");
    expect(m.tables).toHaveBeenCalledWith("venues");
    expect(html).not.toContain('name="timezone"');
    expect(html).toContain("Identificação do grupo");
    expect(html).not.toContain('href="/groups/alpha/settings/venues"');
    expect(html).toContain("fieldset disabled");
  });
  it.each(["members", "schedule", "finance"])(
    "renders the %s subpage with a return link",
    async (name) => {
      const html = renderToStaticMarkup(await section(name));
      expect(html).toContain('href="/groups/alpha/settings"');
      expect(m.load).toHaveBeenCalledWith("alpha");
      if (name === "members") {
        expect(html).toContain("Gestão de integrantes");
        expect(m.members).toHaveBeenCalledWith({ slug: "alpha" });
        expect(m.panel).not.toHaveBeenCalled();
      }
      if (name === "schedule" || name === "finance")
        expect(m.panel).toHaveBeenCalledWith(
          expect.objectContaining({
            section:
              name === "schedule"
                ? "schedule"
                : name === "finance"
                  ? "pricing"
                  : "billing",
          }),
          undefined,
        );
    },
  );
  it("delegates members to its guarded page without legacy member queries", async () => {
    const html = renderToStaticMarkup(await section("members"));
    expect(html).toContain("Gestão de integrantes");
    expect(m.members).toHaveBeenCalledWith({ slug: "alpha" });
    expect(m.tables).not.toHaveBeenCalled();
  });
  it("rejects an unknown area before querying", async () => {
    await expect(section("other")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.tables).not.toHaveBeenCalled();
  });
  it.each(["general", "members", "schedule", "finance"])(
    "preserves the manager guard for %s",
    async (name) => {
      m.load.mockRejectedValue(Error("NEXT_NOT_FOUND"));
      await expect(section(name)).rejects.toThrow("NEXT_NOT_FOUND");
      expect(m.tables).not.toHaveBeenCalled();
    },
  );
  it("propagates sanitized member page errors", async () => {
    m.members.mockRejectedValue(
      Error("Não foi possível carregar os integrantes."),
    );
    await expect(section("members")).rejects.toThrow(
      "Não foi possível carregar os integrantes.",
    );
  });
  it("retains the disabled participation component without an invented persistence contract", () => {
    const html = renderToStaticMarkup(createElement(ParticipationPreparation));
    expect(html).not.toContain("<form");
    expect(html).toContain("Nenhuma alteração pode ser salva");
  });
  it("redirects the old venues URL to general without recreating a navigation entry", async () => {
    await expect(section("venues")).rejects.toThrow(
      "NEXT_REDIRECT:/groups/alpha/settings/general",
    );
    expect(m.tables).not.toHaveBeenCalled();
  });
  it("preserves legacy address text without inferring a primary venue or filling structured fields", async () => {
    m.rows.mockResolvedValue({
      data: [
        {
          id: "legacy",
          name: "Local sintético",
          address: "Endereço legado sem estrutura",
        },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(await section("general"));
    expect(html).toContain("Endereço legado sem estrutura");
    expect(html).toContain("Banco de localização pendente");
    expect(html).not.toContain('value="Endereço legado sem estrutura"');
  });
});
