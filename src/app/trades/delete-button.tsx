"use client";

import { useState, useTransition } from "react";
import { deleteTrade } from "./actions";

export function DeleteTradeButton({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="rounded-md border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950">
        Delete trade
      </button>
    );
  }
  return (
    <div className="flex items-center gap-3 text-sm">
      <span>Delete this trade for good?</span>
      <button type="button" disabled={pending} onClick={() => startTransition(() => deleteTrade(id))} className="rounded-md bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50">
        {pending ? "Deleting…" : "Yes, delete"}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-zinc-600 hover:underline dark:text-zinc-400">Keep it</button>
    </div>
  );
}
