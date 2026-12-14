import { createContext, useContext, type ReactNode } from "react";
import type { WorkspaceMeResponse } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDashboardQueryKey,
  getListApplicationsQueryKey,
  getGetApplicationQueryKey,
  getListReviewsQueryKey,
  getListLibraryItemsQueryKey,
  getListNotificationsQueryKey,
} from "@workspace/api-client-react";

const Ctx = createContext<WorkspaceMeResponse | null>(null);

export function WorkspaceProvider({ me, children }: { me: WorkspaceMeResponse; children: ReactNode }) {
  return <Ctx.Provider value={me}>{children}</Ctx.Provider>;
}

export function useMe() {
  const me = useContext(Ctx);
  if (!me) throw new Error("useMe outside workspace");
  const isOwner = me.member?.role === "owner";
  return { me, isOwner, member: me.member ?? null };
}

/** Invalidate everything an application change could touch. */
export function useRefreshApp() {
  const qc = useQueryClient();
  return (id?: number) => {
    if (id) qc.invalidateQueries({ queryKey: getGetApplicationQueryKey(id) });
    qc.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
    qc.invalidateQueries({ queryKey: [getListApplicationsQueryKey()[0]] });
    qc.invalidateQueries({ queryKey: [getListReviewsQueryKey()[0]] });
    qc.invalidateQueries({ queryKey: [getListLibraryItemsQueryKey()[0]] });
    qc.invalidateQueries({ queryKey: getListNotificationsQueryKey() });
  };
}
