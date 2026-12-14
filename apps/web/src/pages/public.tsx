import { useState, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Show, useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useAcceptInvitation, getGetWorkspaceMeQueryKey } from "@workspace/api-client-react";
import { Wordmark, ProductLabel, VesselField } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { basePath, errMsg } from "@/lib/format";

export function IvoryStage({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="vessel-field relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
      <VesselField />
      <div className={`rise relative w-full ${wide ? "max-w-[560px]" : "max-w-[480px]"} rounded-2xl bg-ivory px-6 py-9 shadow-[0_30px_60px_-20px_rgba(20,45,48,0.45)] sm:px-10`}>
        {children}
      </div>
    </div>
  );
}

export function Landing() {
  return (
    <IvoryStage wide>
      <div className="flex flex-col items-center text-center">
        <Wordmark className="w-[260px] max-w-full" />
        <ProductLabel className="mt-3" />
        <h1 className="mt-6 text-[34px] leading-tight sm:text-[40px]">
          Lease funding, <em>kept in one place.</em>
        </h1>
        <p className="mt-4 max-w-md font-serif text-[15.5px] leading-relaxed text-foreground/80">
          A private workspace for small-business owners and rotating consulting teams to track grant applications, drafts, review rounds, and funding milestones.
        </p>
        <div className="mt-8 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
          <Link href="/sign-in" className="inline-flex h-10 items-center justify-center rounded-md bg-rose px-7 text-sm font-medium text-ivory hover:bg-rose-deep" data-testid="link-sign-in">
            Sign in
          </Link>
          <Link href="/sign-up" className="inline-flex h-10 items-center justify-center rounded-md border border-teal/40 px-7 text-sm font-medium text-teal hover:bg-teal/5" data-testid="link-sign-up">
            Create account
          </Link>
        </div>
        <div className="mt-9 w-full border-t border-border pt-5 text-[12.5px] text-muted-foreground">
          Invitation only. Teammates join through a private link from the workspace owner.
        </div>
      </div>
    </IvoryStage>
  );
}

export function InvitePage() {
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") ?? "";
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const accept = useAcceptInvitation();
  const { signOut } = useClerk();
  const [err, setErr] = useState<string | null>(null);
  const redirect = encodeURIComponent(`${basePath}/invite?token=${token}`);

  return (
    <IvoryStage>
      <div className="text-center">
        <Wordmark className="mx-auto w-[220px]" />
        <ProductLabel className="mt-2 block" />
        <h1 className="mt-6 text-[28px]">You're <em>invited.</em></h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You have been invited to collaborate on grant applications in this workspace as a consultant reviewer.
        </p>
        {!token && <p className="mt-4 rounded-md bg-[#F6E1DF] px-3 py-2 text-sm text-danger">This link is missing its invitation token. Ask the owner to copy the full link again.</p>}
        <Show when="signed-out">
          <p className="mt-5 text-sm">Sign in or create an account with the email the invite was sent to.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <a href={`${basePath}/sign-in?redirect_url=${redirect}`} className="inline-flex h-10 items-center justify-center rounded-md bg-rose px-6 text-sm font-medium text-ivory hover:bg-rose-deep" data-testid="link-invite-sign-in">Sign in</a>
            <a href={`${basePath}/sign-up?redirect_url=${redirect}`} className="inline-flex h-10 items-center justify-center rounded-md border border-teal/40 px-6 text-sm font-medium text-teal" data-testid="link-invite-sign-up">Create account</a>
          </div>
        </Show>
        <Show when="signed-in">
          {err && <p role="alert" className="mt-4 rounded-md border border-[#E7BDB9] bg-[#F6E1DF] px-3 py-2 text-left text-sm text-danger">{err}</p>}
          <Button
            className="mt-6 w-full"
            disabled={!token || accept.isPending}
            onClick={() =>
              accept.mutate(
                { data: { token } },
                {
                  onSuccess: () => {
                    qc.invalidateQueries({ queryKey: getGetWorkspaceMeQueryKey() });
                    setLocation("/home");
                  },
                  onError: (e) => setErr(errMsg(e)),
                },
              )
            }
            data-testid="button-accept-invite"
          >
            {accept.isPending ? "Joining…" : "Accept invitation"}
          </Button>
          <button className="mt-3 text-xs text-teal underline" onClick={() => signOut({ redirectUrl: `${basePath}/invite?token=${token}` })}>
            Wrong account? Sign out
          </button>
        </Show>
      </div>
    </IvoryStage>
  );
}
