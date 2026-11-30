import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cents,
  money,
  record,
  items,
  text,
  financialError,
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
  m.managed.mockResolvedValue({ group: { id } });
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
