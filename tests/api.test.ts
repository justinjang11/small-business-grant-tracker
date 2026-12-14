/**
 * Automated API integration & authorization test suite for Grant Tracker.
 *
 * Expects the API server to be running locally with DEMO_AUTH=true against a
 * seeded synthetic database (e.g. `pnpm db:seed -- --reset`).
 *
 * Run with:
 *   API_BASE_URL=http://localhost:4000 pnpm test
 */

import assert from "node:assert/strict";

const BASE = (process.env.API_BASE_URL || "http://localhost:4000").replace(/\/$/, "");

async function api(
  path: string,
  opts: {
    method?: string;
    role?: "owner" | "collaborator" | "revoked" | "unauthenticated";
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.role) headers["x-demo-role"] = opts.role;
  if (opts.body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

async function main() {
  console.log(`Running Grant Tracker API tests against ${BASE}...`);

  await test("Health endpoint returns 200 OK", async () => {
    const r = await api("/api/healthz");
    assert.equal(r.status, 200);
    assert.equal(r.json?.status, "ok");
  });

  await test("Unauthenticated requests are rejected with 401", async () => {
    const r = await api("/api/applications", { role: "unauthenticated" });
    assert.equal(r.status, 401);
  });

  await test("Revoked prior-semester consultant is immediately blocked with 403", async () => {
    const r = await api("/api/applications", { role: "revoked" });
    assert.equal(r.status, 403);
    assert.equal(r.json?.code, "REVOKED");
  });

  await test("Owner sees full synthetic Juniper Goods dataset and owner-only library items", async () => {
    const apps = await api("/api/applications", { role: "owner" });
    assert.equal(apps.status, 200);
    assert.ok(Array.isArray(apps.json) && apps.json.length >= 10);

    const lib = await api("/api/library", { role: "owner" });
    assert.equal(lib.status, 200);
    assert.ok(lib.json.some((item: any) => item.visibility === "owner_only"));
  });

  await test("Consultant cannot see owner-only library items or mutate owner-only routes", async () => {
    const lib = await api("/api/library", { role: "collaborator" });
    assert.equal(lib.status, 200);
    assert.ok(lib.json.every((item: any) => item.visibility !== "owner_only"));

    const settingsAttempt = await api("/api/workspace/settings", {
      method: "PATCH",
      role: "collaborator",
      body: { leaseFundingGoal: 999999 },
    });
    assert.equal(settingsAttempt.status, 403);
    assert.equal(settingsAttempt.json?.code, "OWNER_ONLY");

    const exportAttempt = await api("/api/export/workbook", { role: "collaborator" });
    assert.equal(exportAttempt.status, 403);
  });

  await test("Optimistic concurrency rejects stale version updates with 409", async () => {
    const list = await api("/api/applications", { role: "owner" });
    const target = list.json[0];
    const stalePatch = await api(`/api/applications/${target.id}`, {
      method: "PATCH",
      role: "owner",
      body: {
        expectedVersion: target.version + 99,
        nextAction: "Should fail with conflict",
      },
    });
    assert.equal(stalePatch.status, 409);
  });

  await test("Dashboard aggregates funding goal progress and reviewer queues", async () => {
    const dash = await api("/api/dashboard", { role: "owner" });
    assert.equal(dash.status, 200);
    assert.equal(dash.json?.leaseGoal, 75000);
    assert.ok(Array.isArray(dash.json?.waitingOnReviewers));
    assert.ok(Array.isArray(dash.json?.feedbackForOwner));
    assert.ok(dash.json.feedbackForOwner.length >= 1);
  });

  await test("Owner can export full multi-sheet XLSX workbook", async () => {
    const exp = await api("/api/export/workbook", { role: "owner" });
    assert.equal(exp.status, 200);
    assert.ok(
      (exp.headers.get("content-type") || "").includes("spreadsheetml"),
      "Expected XLSX content type",
    );
  });

  console.log(`\nAll ${passed} tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
