"use client";
import { useActionState, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { AuthState } from "@/types/auth";
import { financeAction } from "./actions";
export function FinanceForm({
  slug,
  op,
  label,
  children,
  demo = false,
}: {
  slug: string;
  op: string;
  label: string;
  children?: ReactNode;
  demo?: boolean;
}) {
  const [request, setRequest] = useState("");
  useEffect(() => {
    queueMicrotask(() => setRequest(crypto.randomUUID()));
  }, []);
  const [state, action, pending] = useActionState(
    async (prev: AuthState, data: FormData) => {
      for (const key of ["starts", "ends"]) {
        const v = data.get(key);
        if (typeof v === "string" && v) {
          const parsed = new Date(v);
          if (Number.isFinite(parsed.getTime()))
            data.set(key, parsed.toISOString());
        }
      }
      const competence = data.get("competence");
      if (typeof competence === "string" && /^\d{4}-\d{2}$/.test(competence))
        data.set("competence", competence + "-01");
      const result = await financeAction(slug, prev, data);
      if (result.message) setRequest(crypto.randomUUID());
      return result;
    },
    {},
  );
  return (
    <form
      action={action}
      className="space-y-3 rounded-xl border p-4"
      aria-busy={pending}
    >
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="request_id" value={request} />
      <fieldset
        disabled={pending || demo || !request}
        className="min-w-0 space-y-3"
      >
        {children}
        <button
          type="submit"
          className="rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Confirmando…" : label}
        </button>
      </fieldset>
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
      {state.message && <p role="status">{state.message}</p>}
    </form>
  );
}
