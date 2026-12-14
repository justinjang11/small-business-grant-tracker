import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListMembers, getListMembersQueryKey, useUpdateMember,
  useListInvitations, getListInvitationsQueryKey, useCreateInvitation, useResendInvitation, useRevokeInvitation,
  useUpdateWorkspaceSettings, getGetWorkspaceMeQueryKey, getGetDashboardQueryKey,
  useGetCloudIntegrationStatus, getGetCloudIntegrationStatusQueryKey, useDisconnectCloudProvider,
} from "@workspace/api-client-react";
import type { CloudProviderState, WorkspaceInvitation } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Section, ErrorState, RowsSkeleton, Field, EmptyState, selectCls } from "@/components/bits";
import { Pill } from "@/components/status";
import { useToast } from "@/hooks/use-toast";
import { useMe } from "@/lib/workspace";
import { basePath, CURRENCIES, errMsg, fmtDate, fmtAgo, initials, numOrNull, strOrNull } from "@/lib/format";
import { Copy, Mail } from "lucide-react";

function inviteLink(inv: WorkspaceInvitation) {
  return inv.inviteUrl ?? (inv.inviteToken ? `${window.location.origin}${basePath}/invite?token=${inv.inviteToken}` : null);
}

function Members() {
  const { isOwner, member: me } = useMe();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError, refetch } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const update = useUpdateMember();
  const set = (id: number, status: "active" | "revoked") =>
    update.mutate({ id, data: { status } }, {
      onSuccess: () => { qc.invalidateQueries({ queryKey: getListMembersQueryKey() }); toast({ title: status === "revoked" ? "Access revoked immediately" : "Member reactivated" }); },
      onError: (e) => toast({ title: "Couldn't update member", description: errMsg(e), variant: "destructive" }),
    });
  return (
    <Section title="Members" description="Revoking takes effect on the member's next request.">
      {isLoading && <RowsSkeleton rows={3} />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      <ul className="divide-y divide-border/50">
        {data?.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5" data-testid={`row-member-${m.id}`}>
            <div className="flex min-w-0 items-center gap-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${m.status === "revoked" ? "bg-muted text-muted-foreground" : "bg-teal text-ivory"}`}>{initials(m.name)}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">{m.name}
                  <Pill tone={m.role === "owner" ? "rose" : "teal"}>{m.role === "owner" ? "Workspace Owner" : "Consultant"}</Pill>
                  {m.status === "revoked" && <Pill tone="danger">Revoked</Pill>}
                </div>
                <div className="truncate text-xs text-muted-foreground">{m.email} · joined {fmtDate(m.joinedAt)}{m.revokedAt && ` · revoked ${fmtDate(m.revokedAt)}`}</div>
              </div>
            </div>
            {isOwner && m.id !== me?.id && m.role !== "owner" && (
              m.status === "active"
                ? <Button size="sm" variant="outline" className="text-danger" onClick={() => set(m.id, "revoked")} data-testid={`button-revoke-${m.id}`}>Revoke access</Button>
                : <Button size="sm" variant="outline" onClick={() => set(m.id, "active")} data-testid={`button-reactivate-${m.id}`}>Reactivate</Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Invitations() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError, refetch } = useListInvitations({ query: { queryKey: getListInvitationsQueryKey() } });
  const create = useCreateInvitation();
  const resend = useResendInvitation();
  const revoke = useRevokeInvitation();
  const [email, setEmail] = useState("");
  const [days, setDays] = useState("7");
  const inval = () => qc.invalidateQueries({ queryKey: getListInvitationsQueryKey() });
  const copy = async (inv: WorkspaceInvitation) => {
    const link = inviteLink(inv);
    if (!link) { toast({ title: "No link available", description: "Reissue the invite to get a fresh link." }); return; }
    await navigator.clipboard.writeText(link);
    toast({ title: "Invite link copied", description: `Send it privately to ${inv.email}.` });
  };
  return (
    <Section title="Invitations" description="Single-use, bound to one email, and they expire.">
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ data: { email: email.trim(), expiresInDays: Number(days) } }, {
            onSuccess: (inv) => { inval(); setEmail(""); copy(inv); },
            onError: (er) => toast({ title: "Couldn't invite", description: errMsg(er), variant: "destructive" }),
          });
        }}
      >
        <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="consultant@consulting.example.com" className="min-w-[220px] flex-1" data-testid="input-invite-email" />
        <select aria-label="Expires in" className={`${selectCls} w-[130px]`} value={days} onChange={(e) => setDays(e.target.value)}>
          {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        <Button type="submit" disabled={create.isPending} data-testid="button-create-invite"><Mail className="mr-1 h-4 w-4" /> Create invite</Button>
      </form>
      {isLoading && <RowsSkeleton rows={2} />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && !data.length && <EmptyState compact title="No invitations yet" />}
      <ul className="divide-y divide-border/50">
        {data?.map((inv) => (
          <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-medium"><span className="break-all">{inv.email}</span>
                <Pill tone={inv.status === "pending" ? "teal" : inv.status === "accepted" ? "ok" : "neutral"}>{inv.status[0]!.toUpperCase() + inv.status.slice(1)}</Pill>
              </div>
              <div className="text-xs text-muted-foreground">Expires {fmtDate(inv.expiresAt)} · sent {fmtAgo(inv.createdAt)}{inv.invitedByName && ` by ${inv.invitedByName}`}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inv.status === "pending" && <Button size="sm" variant="outline" onClick={() => copy(inv)}><Copy className="mr-1 h-3.5 w-3.5" /> Copy link</Button>}
              {inv.status !== "accepted" && <Button size="sm" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate({ id: inv.id }, { onSuccess: (n) => { inval(); copy(n); } })}>{inv.status === "pending" ? "Resend" : "Reissue"}</Button>}
              {inv.status === "pending" && <Button size="sm" variant="ghost" className="text-danger" onClick={() => revoke.mutate({ id: inv.id }, { onSuccess: () => { inval(); toast({ title: "Invite revoked" }); } })}>Revoke</Button>}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Settings() {
  const { me, isOwner } = useMe();
  const qc = useQueryClient();
  const { toast } = useToast();
  const save = useUpdateWorkspaceSettings();
  const s = me.settings;
  const [goal, setGoal] = useState(s.leaseFundingGoal?.toString() ?? "");
  const [cur, setCur] = useState(s.leaseFundingCurrency);
  const [support, setSupport] = useState(s.supportContact ?? "");
  const [host, setHost] = useState(s.hostMaintainer ?? "");
  useEffect(() => { setGoal(s.leaseFundingGoal?.toString() ?? ""); setCur(s.leaseFundingCurrency); }, [s.leaseFundingGoal, s.leaseFundingCurrency]);
  return (
    <Section title="Workspace" italic="settings">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lease-funding goal"><Input inputMode="decimal" disabled={!isOwner} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. 48500" className="text-right tabular" data-testid="input-lease-goal" /></Field>
        <Field label="Goal currency"><select disabled={!isOwner} className={selectCls} value={cur} onChange={(e) => setCur(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Support contact"><Input disabled={!isOwner} value={support} onChange={(e) => setSupport(e.target.value)} placeholder="owner@junipergoods.example.com" /></Field>
        <Field label="Host maintainer"><Input disabled={!isOwner} value={host} onChange={(e) => setHost(e.target.value)} placeholder="Who keeps the app running" /></Field>
      </div>
      {isOwner && (
        <Button
          className="mt-4"
          disabled={save.isPending}
          onClick={() => save.mutate({ data: { leaseFundingGoal: numOrNull(goal), leaseFundingCurrency: cur, supportContact: strOrNull(support), hostMaintainer: strOrNull(host) } }, {
            onSuccess: () => { qc.invalidateQueries({ queryKey: getGetWorkspaceMeQueryKey() }); qc.invalidateQueries({ queryKey: getGetDashboardQueryKey() }); toast({ title: "Settings saved" }); },
            onError: (e) => toast({ title: "Couldn't save", description: errMsg(e), variant: "destructive" }),
          })}
          data-testid="button-save-settings"
        >Save settings</Button>
      )}
    </Section>
  );
}

function ProviderRow({ name, state, provider }: { name: string; state: CloudProviderState; provider: "google_drive" | "microsoft_365" }) {
  const qc = useQueryClient();
  const disconnect = useDisconnectCloudProvider();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div>
        <div className="flex items-center gap-1.5 text-sm font-medium">{name}
          {!state.configured ? <Pill>Not configured</Pill> : state.connected ? <Pill tone="ok">Connected</Pill> : <Pill tone="warn">Not connected</Pill>}
        </div>
        <div className="text-xs text-muted-foreground">{state.accountEmail ?? ""}{state.lastSyncedAt && ` · synced ${fmtAgo(state.lastSyncedAt)}`}</div>
      </div>
      {state.configured && (state.connected
        ? <Button size="sm" variant="outline" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ provider }, { onSuccess: () => qc.invalidateQueries({ queryKey: getGetCloudIntegrationStatusQueryKey() }) })}>Disconnect</Button>
        : state.authUrl && <a href={state.authUrl} className="inline-flex h-8 items-center rounded-md bg-rose px-3 text-xs font-medium text-ivory hover:bg-rose-deep">Connect</a>)}
    </li>
  );
}

function Cloud() {
  const { data, isLoading, isError, refetch } = useGetCloudIntegrationStatus({ query: { queryKey: getGetCloudIntegrationStatusQueryKey() } });
  return (
    <Section title="Cloud document" italic="connections" description="Lets drafts in Google Docs or Word preview live inside each application.">
      {isLoading && <RowsSkeleton rows={2} />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && <ul className="divide-y divide-border/50"><ProviderRow name="Google Drive" provider="google_drive" state={data.googleDrive} /><ProviderRow name="Microsoft 365" provider="microsoft_365" state={data.microsoft365} /></ul>}
    </Section>
  );
}

const GUIDE: [string, string][] = [
  ["First login", "The business owner signs in first and claims the workspace. Then set the lease-funding goal here, and connect Google Drive or Microsoft 365 if drafts live there."],
  ["Bring over the spreadsheet", "Import & export → upload the old .xlsx. Check the header row, map columns, review warnings and duplicates (they default to skip), then commit. Unmapped columns stay on each record as Imported details."],
  ["Invite consultants", "Create an invite bound to their email, copy the private link and send it directly. Links are single-use and expire."],
  ["Sharing documents", "On an application, upload a file, pick one from the cloud, or paste a link. Mark one as the Working draft. Financial models in the library stay owner-only unless you switch on Share with team."],
  ["Requesting reviews", "Request a review on the application: pick a reviewer, say what feedback you need, set a return date. Reviewers mark In progress, then Changes suggested or Ready from my side. You resolve or open a new round."],
  ["Recording submissions", "Designate the Final version, then Record submission with the date, confirmation number and receipt link. If the draft changes after review, reconfirm the final."],
  ["Exporting", "Owner-only Export all data (.xlsx) on the Import & export page gives a full backup."],
  ["When a student leaves", "Revoke their access under Members. It applies right away, and their history stays on the records. Reassign their open reviews and checkpoints."],
];

export default function TeamPage() {
  const { isOwner } = useMe();
  return (
    <div>
      <PageHeader eyebrow="Juniper Goods" title="Team, settings &" italic="guide" />
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <Members />
          {isOwner && <Invitations />}
          <Settings />
          <Cloud />
        </div>
        <Section title="How this" italic="works" className="h-fit lg:sticky lg:top-24">
          <ol className="space-y-4">
            {GUIDE.map(([t, b], i) => (
              <li key={t} className="grid grid-cols-[28px_1fr] gap-2">
                <span className="font-serif text-lg italic text-rose">{i + 1}</span>
                <div><div className="text-sm font-medium text-teal">{t}</div><p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{b}</p></div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </div>
  );
}
