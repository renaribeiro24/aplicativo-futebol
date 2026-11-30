"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AuthState } from "@/types/auth";
import { sportAction } from "./actions";
export function SportForm({
  slug = null,
  match = null,
  op,
  request,
  label,
  children,
  disabled = false,
}: {
  slug?: string | null;
  match?: string | null;
  op: string;
  request: string;
  label: string;
  children?: React.ReactNode;
  disabled?: boolean;
}) {
  const [stable, setStable] = useState(request);
  const [state, action, pending] = useActionState(
    async (previous: AuthState, data: FormData) => {
      const result = await sportAction(slug, match, previous, data);
      if (result.message) setStable(crypto.randomUUID());
      return result;
    },
    {} as AuthState,
  );
  return (
    <form action={action} aria-busy={pending} className="min-w-0 space-y-3">
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="request_id" value={stable} />
      <fieldset disabled={disabled || pending} className="min-w-0 space-y-3">
        {children}
        <Button type="submit">{pending ? "Confirmando…" : label}</Button>
      </fieldset>
      {state.error && (
        <p role="alert" className="feedback-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="feedback-success">
          {state.message}
        </p>
      )}
    </form>
  );
}
