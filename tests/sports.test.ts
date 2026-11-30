import { beforeEach, describe, it, expect, vi } from "vitest";
import { row, rows, field, uuid, sportError } from "@/features/sports/view";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  managed: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/features/sports/server", () => ({
  sportClient: async () => ({ rpc: m.rpc }),
}));
vi.mock("@/features/groups/server", () => ({ loadManagedGroup: m.managed }));
vi.mock("next/cache", () => ({ revalidatePath: m.refresh }));
import { sportAction } from "@/features/sports/actions";
const id = "11111111-1111-4111-8111-111111111111";
const form = (p: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(p)) f.set(k, v);
  return f;
};
beforeEach(() => {
  vi.clearAllMocks();
  m.managed.mockResolvedValue({ group: { id } });
  m.rpc.mockResolvedValue({ data: { id }, error: null });
});
describe("sports boundaries — mocks, not real JWT", () => {
  it("rejects malformed response objects", () => {
    for (const v of [null, [], 3, "x"]) expect(() => row(v)).toThrow();
    expect(() => rows({})).toThrow();
    expect(() => field({ x: { private: "x" } }, "x")).toThrow();
  });
  it("accepts only UUID identifiers", () => {
    expect(uuid(id)).toBe(true);
    expect(uuid("foreign")).toBe(false);
  });
  it("binds group from server context, never submitted group", async () => {
    await sportAction(
      "synthetic",
      id,
      {},
      form({
        op: "quick",
        request_id: id,
        name: "Synthetic",
        group_id: "foreign",
      }),
    );
    expect(m.rpc).toHaveBeenCalledWith(
      "sport_command",
      expect.objectContaining({ p_group_id: id }),
    );
  });
  it("rejects missing stable request", async () => {
    expect(
      await sportAction(
        "synthetic",
        id,
        {},
        form({ op: "quick", name: "Synthetic" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("checks manager before mutations", async () => {
    m.managed.mockRejectedValue(Error("NEXT_NOT_FOUND"));
    await expect(
      sportAction(
        "foreign",
        id,
        {},
        form({ op: "quick", request_id: id, name: "Synthetic" }),
      ),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects malformed destination code", async () => {
    expect(
      await sportAction(
        "synthetic",
        id,
        {},
        form({ op: "invite", request_id: id, code: "bad" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("recipient acceptance never sends user id or membership role", async () => {
    await sportAction(
      null,
      null,
      {},
      form({
        op: "accept",
        request_id: id,
        id,
        user_id: "foreign",
        role: "owner",
      }),
    );
    expect(m.managed).not.toHaveBeenCalled();
    expect(m.rpc.mock.calls[0][1].p_payload).toEqual({ id });
  });
  it("rejects events without justification", async () => {
    expect(
      await sportAction(
        "synthetic",
        id,
        {},
        form({ op: "event", request_id: id, player: id, kind: "goal" }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("bounds optimistic revision", async () => {
    expect(
      await sportAction(
        "synthetic",
        id,
        {},
        form({
          op: "correct",
          request_id: id,
          player: id,
          id,
          kind: "goal",
          note: "Synthetic",
          version: "0",
          valid: "false",
        }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("does not expose upstream errors or false success", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "PRIVATE" },
    });
    const state = await sportAction(
      "synthetic",
      id,
      {},
      form({ op: "quick", request_id: id, name: "Synthetic" }),
    );
    expect(state.message).toBeUndefined();
    expect(state.error).not.toContain("PRIVATE");
    expect(m.refresh).not.toHaveBeenCalled();
  });
  it("empty RPC cannot report persistence", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    const state = await sportAction(
      "synthetic",
      id,
      {},
      form({ op: "quick", request_id: id, name: "Synthetic" }),
    );
    expect(state.message).toBeUndefined();
    expect(state.error).toBeDefined();
  });
  it("missing schema is preparation", () =>
    expect(sportError("PGRST202")).toContain("Nenhuma alteração foi salva"));
  it("invitation message explicitly says no email sent", async () => {
    expect(
      (
        await sportAction(
          "synthetic",
          id,
          {},
          form({ op: "invite", request_id: id, code: id }),
        )
      ).message,
    ).toContain("Nenhum e-mail foi enviado");
  });
  it("identity correction requires audit note", async () => {
    expect(
      await sportAction(
        "synthetic",
        null,
        {},
        form({ op: "unlink", request_id: id, player: id, expected: id }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects operations outside C", async () => {
    expect(
      await sportAction(
        "synthetic",
        id,
        {},
        form({ op: "charge", request_id: id }),
      ),
    ).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
