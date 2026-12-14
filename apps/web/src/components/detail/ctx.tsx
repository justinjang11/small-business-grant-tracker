import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateApplication, getGetApplicationQueryKey } from "@workspace/api-client-react";
import type { ApplicationDetail, ApplicationUpdateInput, ConflictEnvelope } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useRefreshApp } from "@/lib/workspace";
import { errMsg } from "@/lib/format";

interface Conflict { latest: ApplicationDetail; pending: ApplicationUpdateInput }
interface Ctx {
  app: ApplicationDetail;
  save: (patch: ApplicationUpdateInput, msg?: string) => Promise<boolean>;
  saving: boolean;
  conflict: Conflict | null;
  resolveConflict: (mode: "discard" | "overwrite") => void;
}
const C = createContext<Ctx | null>(null);

export function DetailProvider({ app, children }: { app: ApplicationDetail; children: ReactNode }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const update = useUpdateApplication();
  const mutateRef = useRef(update.mutateAsync);
  mutateRef.current = update.mutateAsync;
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const run = async (patch: ApplicationUpdateInput, version: number, msg?: string) => {
    try {
      const updated = await mutateRef.current({ id: app.id, data: { ...patch, expectedVersion: version } });
      qc.setQueryData(getGetApplicationQueryKey(app.id), updated);
      refresh();
      if (msg) toast({ title: msg });
      return true;
    } catch (e) {
      const err = e as { status?: number; data?: ConflictEnvelope };
      if (err.status === 409 && err.data?.latest) {
        setConflict({ latest: err.data.latest, pending: patch });
        return false;
      }
      toast({ title: "Couldn't save", description: errMsg(e), variant: "destructive" });
      return false;
    }
  };

  const value: Ctx = {
    app,
    saving: update.isPending,
    conflict,
    save: (patch, msg) => run(patch, app.version, msg),
    resolveConflict: (mode) => {
      if (!conflict) return;
      const c = conflict;
      setConflict(null);
      if (mode === "discard") {
        qc.setQueryData(getGetApplicationQueryKey(app.id), c.latest);
        toast({ title: "Loaded the latest version" });
      } else {
        void run(c.pending, c.latest.version, "Your changes were saved over the newer version");
      }
    },
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useDetail() {
  const v = useContext(C);
  if (!v) throw new Error("useDetail outside provider");
  return v;
}
