import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cents,
  money,
  record,
  items,
  text,
  financialError,
  revenueMoney,
} from "@/features/finance/view";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  managed: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/features/finance/server", () => ({
  financeClient: async () => ({ rpc: m.rpc }),
}));
vi.mock("@/features/groups/server", () => ({ loadManagedGroup: m.managed }));
vi.mock("next/cache", () => ({ revalidatePath: m.refresh }));
import { financeAction } from "@/features/finance/actions";
const id = "11111111-1111-4111-8111-111111111111";
function form(p: Record<string, string>) {
  const f = new FormData();
  Object.entries({ request_id: id, ...p }).forEach(([k, v]) => f.set(k, v));
  return f;
}
beforeEach(() => {
  vi.clearAllMocks();
  m.managed.mockResolvedValue({ group: { id }, role: "owner" });
  m.rpc.mockResolvedValue({ data: { id }, error: null });
});
describe("financial boundaries: isolated unit mocks, not JWT", () => {
  it.each([
    ["0", 0],
    ["25", 2500],
    ["25,01", 2501],
    ["0.1", 10],
    ["21474836.47", 2147483647],
  ])("parses %s as precise integer cents", (v, n) =>
    expect(cents(v as string)).toBe(n),
  );
  it.each([
    "-1",
    "1e2",
    "NaN",
    "1.001",
    "01",
    "2.147.483,00",
    "21474836.48",
    "Infinity",
    "",
  ])("rejects invalid money %s", (v) => expect(cents(v)).toBeNull());
  it("formats integer cent values without floating financial arithmetic", () => {
    expect(money(2501)).toBe("R$ 25,01");
    expect(() => money(0.1)).toThrow();
  });
  it("rejects malformed upstream shapes", () => {
    expect(() => record(null)).toThrow();
    expect(() => items({})).toThrow();
    expect(() => text({ a: { secret: 1 } }, "a")).toThrow();
  });
  it("binds tenant on server", async () => {
    await financeAction(
      "synthetic",
      {},
      form({
        op: "guest_price",
        from: "2027-01-01",
        amount: "35,20",
        group_id: "foreign",
        actor: "foreign",
      }),
    );
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_group_id: id,
        p_payload: { from: "2027-01-01", amount: 3520 },
      }),
    );
  });
  it("enforces management before database mutation", async () => {
    m.managed.mockRejectedValue(Error("NEXT_NOT_FOUND"));
    await expect(
      financeAction("foreign", {}, form({ op: "waive", id })),
    ).rejects.toThrow();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each(["pay", "discount", "delete", "send_invoice"])(
    "rejects unsupported operation %s",
    async (op) => {
      expect(await financeAction("synthetic", {}, form({ op }))).toHaveProperty(
        "error",
      );
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
  it("requires explicit attendance due date", async () => {
    expect(
      await financeAction(
        "synthetic",
        {},
        form({ op: "issue_match", match: id, attendance: id, kind: "guest" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects normalized invalid dates", async () => {
    expect(
      await financeAction(
        "synthetic",
        {},
        form({ op: "guest_price", from: "2027-02-30", amount: "1" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("requires explicit request id", async () => {
    expect(
      await financeAction(
        "synthetic",
        {},
        form({ op: "waive", id, request_id: "" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("requires offset on exemption timestamp", async () => {
    expect(
      await financeAction(
        "synthetic",
        {},
        form({
          op: "exempt_period",
          player: id,
          kind: "monthly",
          starts: "2027-01-01T12:00",
        }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("missing schema never claims persistence", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "PRIVATE" },
    });
    const r = await financeAction("synthetic", {}, form({ op: "waive", id }));
    expect(r.message).toBeUndefined();
    expect(r.error).toContain("Nenhuma alteração");
    expect(r.error).not.toContain("PRIVATE");
    expect(m.refresh).not.toHaveBeenCalled();
  });
  it("null response is not success", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(
      await financeAction("synthetic", {}, form({ op: "waive", id })),
    ).toHaveProperty("error");
  });
  it("object without persisted id is not success", async () => {
    m.rpc.mockResolvedValue({ data: {}, error: null });
    expect(
      await financeAction("synthetic", {}, form({ op: "waive", id })),
    ).toHaveProperty("error");
  });
  it("sanitizes authorization and unexpected errors", () => {
    expect(financialError("42501")).not.toContain("SQL");
    expect(financialError("XX000")).toContain("Não foi possível");
  });
  it("valid submission revalidates financial route", async () => {
    const r = await financeAction("synthetic", {}, form({ op: "waive", id }));
    expect(r.message).toContain("confirmada");
    expect(m.refresh).toHaveBeenCalledWith("/groups/synthetic/finance");
  });
});

describe("D5/D6 server validation", () => {
  it("formats bigint aggregates without loss", () => {
    expect(revenueMoney("900719925474099301")).toBe(
      "R$ 9.007.199.254.740.993,01",
    );
    expect(() => revenueMoney("1.5")).toThrow();
  });
  it("accepts modality from registration day without retroactive client clock", async () => {
    const r = await financeAction(
      "synthetic",
      {},
      form({ op: "mode_set", id, type: "monthly", from: "2026-12-01" }),
    );
    expect(r.message).toBeTruthy();
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_payload: { id, type: "monthly", from: "2026-12-01" },
      }),
    );
  });
  it("cycle dates never forward price fields", async () => {
    await financeAction(
      "synthetic",
      {},
      form({
        op: "cycle_set",
        competence: "2027-01-01",
        cut_day: "10",
        due_day: "15",
        monthly_amount_cents: "1",
        monthly_enabled: "on",
      }),
    );
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_payload: { competence: "2027-01-01", cut_day: 10, due_day: 15 },
      }),
    );
  });
  it.each(["0", "32", "NaN", "1.5"])("rejects invalid cutoff %s", async (v) => {
    expect(
      await financeAction(
        "synthetic",
        {},
        form({
          op: "cycle_set",
          competence: "2027-01-01",
          cut_day: v,
          due_day: "15",
        }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each(["-1", "0", "1.001", "Infinity"])(
    "rejects nonpositive or malformed revenue %s",
    async (amount) => {
      expect(
        await financeAction(
          "synthetic",
          {},
          form({
            op: "revenue_create",
            description: "Synthetic",
            category: "donation",
            received: "2026-12-01",
            amount,
          }),
        ),
      ).toHaveProperty("error");
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
  it("sends independent revenue without player or payment", async () => {
    await financeAction(
      "synthetic",
      {},
      form({
        op: "revenue_create",
        description: "Synthetic contribution",
        category: "contribution",
        received: "2026-12-01",
        amount: "40",
        paid: "true",
      }),
    );
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_payload: {
          description: "Synthetic contribution",
          category: "contribution",
          received: "2026-12-01",
          amount: 4000,
        },
      }),
    );
  });
  it.each(["close_price", "close_guest_price"])(
    "requires explicit closure %s",
    async (op) => {
      expect(
        await financeAction("synthetic", {}, form({ op, id })),
      ).toHaveProperty("error");
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
});

describe("price authorization before RPC", () => {
  it.each(["price", "close_price", "guest_price", "close_guest_price"])(
    "rejects an admin pretending to be owner for %s",
    async (op) => {
      m.managed.mockResolvedValue({ group: { id }, role: "admin" });
      const result = await financeAction(
        "synthetic",
        {},
        form({ op, role: "owner" }),
      );
      expect(result.error).toContain("Proprietário");
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
  it("keeps admin cycle dates available", async () => {
    m.managed.mockResolvedValue({ group: { id }, role: "admin" });
    const result = await financeAction(
      "synthetic",
      {},
      form({
        op: "cycle_set",
        competence: "2027-01-01",
        cut_day: "10",
        due_day: "15",
      }),
    );
    expect(result.message).toBeTruthy();
    expect(m.rpc).toHaveBeenCalled();
  });
});

describe("D8-D10 competence input", () => {
  it.each(["issue_monthly", "cycle_close", "cycle_set"])(
    "rejects non-month boundary for %s",
    async (op) => {
      const r = await financeAction(
        "synthetic",
        {},
        form({
          op,
          player: id,
          competence: "2026-12-10",
          cut_day: "10",
          due_day: "10",
        }),
      );
      expect(r).toHaveProperty("error");
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
  it("forwards original earlier competence without using the browser month", async () => {
    const r = await financeAction(
      "synthetic",
      {},
      form({ op: "issue_monthly", player: id, competence: "2026-11-01" }),
    );
    expect(r.message).toBeTruthy();
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_payload: { player: id, competence: "2026-11-01" },
      }),
    );
  });
  it("allows equal cutoff and due days, with final calendar resolution in the database", async () => {
    const r = await financeAction(
      "synthetic",
      {},
      form({
        op: "cycle_set",
        competence: "2027-01-01",
        cut_day: "31",
        due_day: "31",
      }),
    );
    expect(r.message).toBeTruthy();
    expect(m.rpc).toHaveBeenCalledWith(
      "finance_command",
      expect.objectContaining({
        p_payload: { competence: "2027-01-01", cut_day: 31, due_day: 31 },
      }),
    );
  });
});
