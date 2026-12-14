import { useState } from "react";
import type { ApplicationUpdateInput } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Section, Fact, Field, selectCls } from "@/components/bits";
import { EligibilityPill, Pill } from "@/components/status";
import { useDetail } from "@/components/detail/ctx";
import { useMe } from "@/lib/workspace";
import { CURRENCIES, fmtDate, fmtMoney, numOrNull, strOrNull } from "@/lib/format";
import { AlertTriangle, Check, ExternalLink, Minus, Pencil } from "lucide-react";

function EditBtn({ onClick, label = "Edit" }: { onClick: () => void; label?: string }) {
  return <Button size="sm" variant="ghost" onClick={onClick} className="text-teal"><Pencil className="mr-1 h-3.5 w-3.5" /> {label}</Button>;
}
function SaveBar({ onCancel, onSave, saving }: { onCancel: () => void; onSave: () => void; saving: boolean }) {
  return (
    <div className="mt-4 flex justify-end gap-2 border-t border-border pt-3">
      <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
      <Button size="sm" onClick={onSave} disabled={saving} data-testid="button-save-section">{saving ? "Saving…" : "Save"}</Button>
    </div>
  );
}
function UrlVal({ v }: { v?: string | null }) {
  return v ? <a href={v} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all text-teal underline">{v.replace(/^https?:\/\//, "")} <ExternalLink className="h-3 w-3 shrink-0" /></a> : <span className="text-muted-foreground">—</span>;
}

export function GrantFacts() {
  const { app, save, saving } = useDetail();
  const [edit, setEdit] = useState(false);
  const init = () => ({
    officialUrl: app.officialUrl ?? "", portalUrl: app.portalUrl ?? "", funderContact: app.funderContact ?? "",
    eligibilityCriteria: app.eligibilityCriteria ?? "", geographicRestrictions: app.geographicRestrictions ?? "",
    eligibleUses: app.eligibleUses ?? "", matchingRequirements: app.matchingRequirements ?? "",
    awardMin: app.awardMin?.toString() ?? "", awardMax: app.awardMax?.toString() ?? "", currency: app.currency,
    programName: app.programName ?? "", cycleYear: app.cycleYear ?? "",
  });
  const [f, setF] = useState(init);
  const set = (k: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const onSave = async () => {
    const ok = await save({
      officialUrl: strOrNull(f.officialUrl), portalUrl: strOrNull(f.portalUrl), funderContact: strOrNull(f.funderContact),
      eligibilityCriteria: strOrNull(f.eligibilityCriteria), geographicRestrictions: strOrNull(f.geographicRestrictions),
      eligibleUses: strOrNull(f.eligibleUses), matchingRequirements: strOrNull(f.matchingRequirements),
      awardMin: numOrNull(f.awardMin), awardMax: numOrNull(f.awardMax), currency: f.currency,
      programName: strOrNull(f.programName), cycleYear: strOrNull(f.cycleYear),
    }, "Grant facts saved");
    if (ok) setEdit(false);
  };
  const range = app.awardMin == null && app.awardMax == null ? "Unknown" : `${fmtMoney(app.awardMin, app.currency)} – ${fmtMoney(app.awardMax, app.currency)}`;

  return (
    <Section title="Grant facts" description="What the funder says. Kept separate from our read on fit." action={!edit && <EditBtn onClick={() => { setF(init()); setEdit(true); }} />}>
      {!edit ? (
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Fact label="Program" value={[app.programName, app.cycleYear].filter(Boolean).join(" · ") || "—"} />
          <Fact label="Award range" value={<span className="tabular">{range} <span className="text-xs text-muted-foreground">{app.currency}</span></span>} />
          <Fact label="Official URL" value={<UrlVal v={app.officialUrl} />} />
          <Fact label="Portal URL" value={<UrlVal v={app.portalUrl} />} />
          <Fact label="Funder contact" value={app.funderContact} />
          <Fact label="Geographic restrictions" value={app.geographicRestrictions} />
          <Fact label="Eligibility criteria" value={<span className="whitespace-pre-wrap">{app.eligibilityCriteria ?? "—"}</span>} />
          <Fact label="Eligible uses" value={<span className="whitespace-pre-wrap">{app.eligibleUses ?? "—"}</span>} />
          <Fact label="Matching requirements" value={app.matchingRequirements} />
        </dl>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Program name"><Input value={f.programName} onChange={set("programName")} /></Field>
            <Field label="Cycle / year"><Input value={f.cycleYear} onChange={set("cycleYear")} /></Field>
            <Field label="Official URL"><Input value={f.officialUrl} onChange={set("officialUrl")} /></Field>
            <Field label="Portal URL"><Input value={f.portalUrl} onChange={set("portalUrl")} /></Field>
            <Field label="Funder contact" className="sm:col-span-2"><Input value={f.funderContact} onChange={set("funderContact")} /></Field>
            <Field label="Award minimum"><Input inputMode="decimal" className="text-right tabular" value={f.awardMin} onChange={set("awardMin")} placeholder="Unknown" /></Field>
            <Field label="Award maximum"><Input inputMode="decimal" className="text-right tabular" value={f.awardMax} onChange={set("awardMax")} placeholder="Unknown" /></Field>
            <Field label="Currency"><select className={selectCls} value={f.currency} onChange={set("currency")}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Geographic restrictions"><Input value={f.geographicRestrictions} onChange={set("geographicRestrictions")} /></Field>
            <Field label="Eligibility criteria" className="sm:col-span-2"><Textarea rows={3} value={f.eligibilityCriteria} onChange={set("eligibilityCriteria")} /></Field>
            <Field label="Eligible uses" className="sm:col-span-2"><Textarea rows={2} value={f.eligibleUses} onChange={set("eligibleUses")} /></Field>
            <Field label="Matching requirements" className="sm:col-span-2"><Input value={f.matchingRequirements} onChange={set("matchingRequirements")} /></Field>
          </div>
          <SaveBar onCancel={() => setEdit(false)} onSave={onSave} saving={saving} />
        </>
      )}
    </Section>
  );
}

type Tri = boolean | null | undefined;
function TriMark({ v, label }: { v: Tri; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {v === true ? <Check className="h-4 w-4 text-ok" /> : v === false ? <Minus className="h-4 w-4 text-danger" /> : <span className="h-4 w-4 rounded-full border border-dashed border-muted-foreground" />}
      <span>{label}</span>
      <span className="text-xs text-muted-foreground">{v === true ? "Covered" : v === false ? "Not covered" : "Unknown"}</span>
    </div>
  );
}
const USES: [keyof ApplicationUpdateInput & ("eligibleLeaseDeposits" | "eligibleRent" | "eligibleBuildout" | "eligibleEquipment"), string][] = [
  ["eligibleLeaseDeposits", "Lease deposits"], ["eligibleRent", "Rent"], ["eligibleBuildout", "Buildout"], ["eligibleEquipment", "Equipment & fixtures"],
];

export function FitSection() {
  const { app, save, saving } = useDetail();
  const [edit, setEdit] = useState(false);
  const init = () => ({
    eligibilityStatus: app.eligibilityStatus, eligibilityReason: app.eligibilityReason ?? "", eligibilitySource: app.eligibilitySource ?? "",
    eligibleLeaseDeposits: app.eligibleLeaseDeposits ?? null, eligibleRent: app.eligibleRent ?? null, eligibleBuildout: app.eligibleBuildout ?? null, eligibleEquipment: app.eligibleEquipment ?? null,
  });
  const [f, setF] = useState(init);
  const onSave = async () => {
    const ok = await save({ ...f, eligibilityReason: strOrNull(f.eligibilityReason), eligibilitySource: strOrNull(f.eligibilitySource) }, "Fit updated");
    if (ok) setEdit(false);
  };
  return (
    <Section title="Fit for" italic="Juniper Goods" action={!edit && <EditBtn onClick={() => { setF(init()); setEdit(true); }} />}>
      {!edit ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2"><EligibilityPill status={app.eligibilityStatus} />{app.eligibilitySource && <span className="text-xs text-muted-foreground">Source: {app.eligibilitySource}</span>}</div>
          {app.eligibilityReason && <p className="whitespace-pre-wrap text-sm">{app.eligibilityReason}</p>}
          <div className="grid gap-1.5 sm:grid-cols-2">{USES.map(([k, l]) => <TriMark key={k} v={app[k]} label={l} />)}</div>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Eligibility status">
              <select className={selectCls} value={f.eligibilityStatus} onChange={(e) => setF((p) => ({ ...p, eligibilityStatus: e.target.value as typeof f.eligibilityStatus }))}>
                <option value="unchecked">Not yet checked</option><option value="likely_eligible">Likely eligible</option><option value="confirmed">Confirmed</option><option value="ineligible">Ineligible</option>
              </select>
            </Field>
            <Field label="Source"><Input value={f.eligibilitySource} onChange={(e) => setF((p) => ({ ...p, eligibilitySource: e.target.value }))} placeholder="Call with program officer, 3/14" /></Field>
            <Field label="Reason" className="sm:col-span-2"><Textarea rows={2} value={f.eligibilityReason} onChange={(e) => setF((p) => ({ ...p, eligibilityReason: e.target.value }))} /></Field>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {USES.map(([k, l]) => (
              <label key={k} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                {l}
                <select aria-label={l} className={`${selectCls} h-8 w-[130px]`} value={f[k] === true ? "yes" : f[k] === false ? "no" : ""} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value === "yes" ? true : e.target.value === "no" ? false : null }))}>
                  <option value="">Unknown</option><option value="yes">Covered</option><option value="no">Not covered</option>
                </select>
              </label>
            ))}
          </div>
          <SaveBar onCancel={() => setEdit(false)} onSave={onSave} saving={saving} />
        </>
      )}
    </Section>
  );
}

export function TeamNotes() {
  const { app, save, saving } = useDetail();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(app.teamNotes ?? "");
  return (
    <Section title="Team notes" action={!edit && <EditBtn onClick={() => { setV(app.teamNotes ?? ""); setEdit(true); }} />}>
      {!edit ? <p className="whitespace-pre-wrap text-sm">{app.teamNotes || <span className="text-muted-foreground">No notes yet.</span>}</p> : (
        <>
          <Textarea rows={5} value={v} onChange={(e) => setV(e.target.value)} data-testid="input-team-notes" />
          <SaveBar onCancel={() => setEdit(false)} saving={saving} onSave={async () => { if (await save({ teamNotes: strOrNull(v) }, "Notes saved")) setEdit(false); }} />
        </>
      )}
    </Section>
  );
}

const TZS = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "UTC", "Europe/London"];

function localConversion(date?: string | null, time?: string | null, tz?: string | null) {
  if (!date || !time || !tz) return null;
  try {
    const guess = new Date(`${date}T${time}:00Z`);
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asTz = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
    const actual = new Date(guess.getTime() - (asTz - guess.getTime()));
    return actual.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) + ` (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
  } catch {
    return null;
  }
}

export function DeadlineSection() {
  const { app, save, saving } = useDetail();
  const [edit, setEdit] = useState(false);
  const init = () => ({ type: app.deadlineType, date: app.deadlineDate ?? "", time: app.deadlineTime ?? "", tz: app.deadlineTimezone ?? "" });
  const [f, setF] = useState(init);
  const local = localConversion(app.deadlineDate, app.deadlineTime, app.deadlineTimezone);
  return (
    <Section title="Deadline" action={!edit && <EditBtn onClick={() => { setF(init()); setEdit(true); }} />}>
      {!edit ? (
        app.deadlineType === "fixed" ? (
          <div className="space-y-1.5">
            <div className="font-serif text-[22px] text-teal tabular">{fmtDate(app.deadlineDate, "EEEE, MMM d, yyyy")}</div>
            {app.deadlineTime && <div className="text-sm tabular">As entered: {app.deadlineTime} {app.deadlineTimezone ?? <span className="text-warn">(no timezone)</span>}</div>}
            {local && <div className="text-sm text-muted-foreground">Your time: {local}</div>}
            {app.deadlineTimezoneMissing && <Pill tone="warn" icon={<AlertTriangle className="h-3 w-3" />}>Timed deadline without a timezone</Pill>}
          </div>
        ) : (
          <div className="space-y-1"><Pill tone={app.deadlineType === "rolling" ? "teal" : "warn"}>{app.deadlineType === "rolling" ? "Rolling — apply any time" : "Unknown deadline"}</Pill><p className="text-xs text-muted-foreground">Listed in the separate Rolling/Unknown group on Home.</p></div>
        )
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type"><select className={selectCls} value={f.type} onChange={(e) => setF((p) => ({ ...p, type: e.target.value as typeof f.type }))} data-testid="select-deadline-type"><option value="fixed">Fixed</option><option value="rolling">Rolling</option><option value="unknown">Unknown</option></select></Field>
            {f.type === "fixed" && <>
              <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF((p) => ({ ...p, date: e.target.value }))} /></Field>
              <Field label="Cutoff time (optional)"><Input type="time" value={f.time} onChange={(e) => setF((p) => ({ ...p, time: e.target.value }))} /></Field>
              <Field label="Timezone"><Input list="tz-list" value={f.tz} onChange={(e) => setF((p) => ({ ...p, tz: e.target.value }))} placeholder="America/New_York" /><datalist id="tz-list">{TZS.map((t) => <option key={t} value={t} />)}</datalist></Field>
            </>}
          </div>
          {f.type === "fixed" && f.time && !f.tz && <p className="mt-2 flex items-center gap-1 text-xs text-warn"><AlertTriangle className="h-3.5 w-3.5" /> A cutoff time without a timezone is ambiguous. Funders usually mean their local time.</p>}
          <SaveBar onCancel={() => setEdit(false)} saving={saving} onSave={async () => {
            const ok = await save(f.type === "fixed"
              ? { deadlineType: "fixed", deadlineDate: strOrNull(f.date), deadlineTime: strOrNull(f.time), deadlineTimezone: strOrNull(f.tz) }
              : { deadlineType: f.type, deadlineDate: null, deadlineTime: null, deadlineTimezone: null }, "Deadline updated");
            if (ok) setEdit(false);
          }} />
        </>
      )}
    </Section>
  );
}

export function MoneySection({ onRecordSubmission }: { onRecordSubmission: () => void }) {
  const { app, save, saving } = useDetail();
  const { isOwner } = useMe();
  const [edit, setEdit] = useState(false);
  const init = () => ({
    amountRequested: app.amountRequested?.toString() ?? "", amountAwarded: app.amountAwarded?.toString() ?? "", amountReceived: app.amountReceived?.toString() ?? "",
    decisionDate: app.decisionDate ?? "", receiptDate: app.receiptDate ?? "", awardRestrictions: app.awardRestrictions ?? "", designatedForLeaseGoal: !!app.designatedForLeaseGoal,
  });
  const [f, setF] = useState(init);
  const set = (k: "amountRequested" | "amountAwarded" | "amountReceived" | "decisionDate" | "receiptDate" | "awardRestrictions") => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const M = ({ label, v }: { label: string; v?: number | null }) => (
    <div className="rounded-lg bg-background px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-right text-lg font-medium tabular ${v == null ? "text-muted-foreground" : ""}`}>{fmtMoney(v, app.currency)}</div>
    </div>
  );
  return (
    <Section title="Outcome &" italic="money" description={isOwner ? undefined : "Only the workspace owner can edit submission and money records."}
      action={isOwner && !edit && <><Button size="sm" variant="outline" onClick={onRecordSubmission} data-testid="button-record-submission">Record submission</Button><EditBtn onClick={() => { setF(init()); setEdit(true); }} /></>}>
      {!edit ? (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3"><M label="Requested" v={app.amountRequested} /><M label="Awarded" v={app.amountAwarded} /><M label="Received" v={app.amountReceived} /></div>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Fact label="Submitted" value={app.submittedAt ? fmtDate(app.submittedAt) : "Not yet"} />
            <Fact label="Confirmation #" value={app.confirmationNumber} />
            <Fact label="Receipt" value={<UrlVal v={app.receiptUrl} />} />
            <Fact label="Decision date" value={fmtDate(app.decisionDate)} />
            <Fact label="Funds received on" value={fmtDate(app.receiptDate)} />
            <Fact label="Restrictions" value={app.awardRestrictions} />
          </dl>
          {app.designatedForLeaseGoal ? <Pill tone="ok">Received funds count toward lease goal</Pill> : <Pill>Not designated toward lease goal</Pill>}
        </div>
      ) : (
        <>
          <p className="mb-3 text-xs text-muted-foreground">Leave a field blank for unknown. Enter 0 only when the amount is truly zero.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`Requested (${app.currency})`}><Input inputMode="decimal" className="text-right tabular" value={f.amountRequested} onChange={set("amountRequested")} placeholder="Unknown" /></Field>
            <Field label={`Awarded (${app.currency})`}><Input inputMode="decimal" className="text-right tabular" value={f.amountAwarded} onChange={set("amountAwarded")} placeholder="Unknown" /></Field>
            <Field label={`Received (${app.currency})`}><Input inputMode="decimal" className="text-right tabular" value={f.amountReceived} onChange={set("amountReceived")} placeholder="Unknown" /></Field>
            <Field label="Decision date"><Input type="date" value={f.decisionDate} onChange={set("decisionDate")} /></Field>
            <Field label="Receipt date"><Input type="date" value={f.receiptDate} onChange={set("receiptDate")} /></Field>
            <Field label="Restrictions"><Input value={f.awardRestrictions} onChange={set("awardRestrictions")} /></Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm"><Switch checked={f.designatedForLeaseGoal} onCheckedChange={(v) => setF((p) => ({ ...p, designatedForLeaseGoal: v }))} data-testid="switch-lease-goal" /> Designate received funds toward lease goal</label>
          <SaveBar onCancel={() => setEdit(false)} saving={saving} onSave={async () => {
            const ok = await save({
              amountRequested: numOrNull(f.amountRequested), amountAwarded: numOrNull(f.amountAwarded), amountReceived: numOrNull(f.amountReceived),
              decisionDate: strOrNull(f.decisionDate), receiptDate: strOrNull(f.receiptDate), awardRestrictions: strOrNull(f.awardRestrictions), designatedForLeaseGoal: f.designatedForLeaseGoal,
            }, "Money updated");
            if (ok) setEdit(false);
          }} />
        </>
      )}
    </Section>
  );
}
