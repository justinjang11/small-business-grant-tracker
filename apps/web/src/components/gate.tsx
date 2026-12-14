import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetWorkspaceMe, getGetWorkspaceMeQueryKey, useClaimWorkspace } from "@workspace/api-client-react";
import { IvoryStage } from "@/pages/public";
import { Wordmark, ProductLabel } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/bits";
import { AppShell } from "@/components/app-shell";
import { WorkspaceProvider } from "@/lib/workspace";
import { isDemoAuth } from "@/lib/demo-auth";
import { basePath, errMsg } from "@/lib/format";

function ClerkSignOutLink() {
  const { signOut } = useClerk();
  return (
    <button className="mt-4 text-xs text-teal underline" onClick={() => signOut({ redirectUrl: basePath || "/" })} data-testid="button-sign-out">
      Sign out
    </button>
  );
}

export function WorkspaceGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const { data: me, isLoading, isError, error, refetch } = useGetWorkspaceMe({ query: { queryKey: getGetWorkspaceMeQueryKey() } });
  const claim = useClaimWorkspace();
  const [token, setToken] = useState("");
  const [claimErr, setClaimErr] = useState<string | null>(null);

  if (isLoading)
    return (
      <div className="min-h-[100dvh] bg-background p-8">
        <Skeleton className="mb-6 h-8 w-48 bg-muted" />
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 bg-muted" />)}
        </div>
      </div>
    );

  if (isError || !me)
    return (
      <IvoryStage>
        <ErrorState message={errMsg(error)} onRetry={() => refetch()} />
      </IvoryStage>
    );

  const signOutBtn = isDemoAuth ? null : <ClerkSignOutLink />;

  if (me.needsOwnerClaim)
    return (
      <IvoryStage>
        <div className="text-center">
          <Wordmark className="mx-auto justify-center" />
          <ProductLabel className="mt-2 block" />
          <h1 className="mt-5 text-[28px]">
            {me.claimClosed ? "Workspace setup is closed" : <>Set up your <em>grant</em> workspace</>}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {me.claimClosed
              ? (me.claimClosedReason ?? "Initial owner setup is closed until the owner's verified email is configured.")
              : "No one owns this workspace yet. The first owner controls invitations, final versions, submissions, and financial records."}
          </p>
          <div className="mt-4 rounded-lg bg-muted px-3 py-2 text-left text-[13px]">
            Signed in as <strong>{me.userEmail ?? me.userName}</strong>
            {me.settings.configuredOwnerEmailHint && <div className="mt-1 text-xs text-muted-foreground">Expected owner: {me.settings.configuredOwnerEmailHint}</div>}
          </div>
          {!me.claimClosed && me.canClaimOwner === false && (
            <p className="mt-3 text-sm text-danger">
              {me.claimClosedReason ?? "This account isn't the configured, verified owner email, so it can't claim the workspace."}
            </p>
          )}
          {claimErr && <p role="alert" className="mt-3 text-sm text-danger">{claimErr}</p>}
          {!me.claimClosed && (
            <Button
              className="mt-5 w-full"
              disabled={claim.isPending || me.canClaimOwner === false}
              onClick={() =>
                claim.mutate(undefined, {
                  onSuccess: (r) => qc.setQueryData(getGetWorkspaceMeQueryKey(), r),
                  onError: (e) => setClaimErr(errMsg(e)),
                })
              }
              data-testid="button-claim-workspace"
            >
              {claim.isPending ? "Claiming…" : "Claim workspace as owner"}
            </Button>
          )}
          {signOutBtn}
        </div>
      </IvoryStage>
    );

  if (!me.hasAccess) {
    const revoked = me.member?.status === "revoked";
    return (
      <IvoryStage>
        <div className="text-center">
          <Wordmark className="mx-auto justify-center" />
          <h1 className="mt-6 text-[26px]">{revoked ? "Your access was removed" : "You don't have access yet"}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {me.accessDeniedReason ??
              (revoked
                ? "The workspace owner revoked this account. Contact the workspace owner to reactivate your access from Team & Settings."
                : "This workspace is invitation-only. Ask the workspace owner for a single-use invitation link sent to your email.")}
          </p>
          <div className="mt-3 rounded-lg bg-muted px-3 py-2 text-[13px]">Signed in as <strong>{me.userEmail}</strong></div>
          {me.settings.supportContact && <p className="mt-2 text-xs text-muted-foreground">Contact: {me.settings.supportContact}</p>}
          {me.pendingInvitationToken && (
            <Button className="mt-5 w-full" onClick={() => setLocation(`/invite?token=${me.pendingInvitationToken}`)} data-testid="button-open-pending-invite">
              Open your pending invitation
            </Button>
          )}
          <div className="mt-6 border-t border-border pt-5 text-left">
            <label className="text-[12px] font-medium" htmlFor="invite-token">Have an invite link? Paste it or its token</label>
            <div className="mt-1.5 flex gap-2">
              <Input id="invite-token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="https://…/invite?token=…" data-testid="input-invite-token" />
              <Button
                variant="outline"
                disabled={!token.trim()}
                onClick={() => {
                  const m = token.match(/token=([^&\s]+)/);
                  setLocation(`/invite?token=${encodeURIComponent(m ? m[1]! : token.trim())}`);
                }}
                data-testid="button-use-invite"
              >
                Continue
              </Button>
            </div>
          </div>
          {signOutBtn}
        </div>
      </IvoryStage>
    );
  }

  return (
    <WorkspaceProvider me={me}>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
