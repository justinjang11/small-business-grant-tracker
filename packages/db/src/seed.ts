/**
 * Synthetic demonstration seed script for Grant Tracker.
 *
 * Populates the database with entirely fictional records for "Juniper Goods",
 * a fictional neighborhood dry-goods and homewares retailer.
 * All names, emails (example.com), grant opportunities, documents, reviews,
 * and financial figures are synthetic and created exclusively for portfolio
 * demonstration and local testing.
 *
 * Usage:
 *   pnpm db:seed            # Seed if empty
 *   pnpm db:seed -- --reset # Clear existing rows and re-seed from scratch
 */

import { sql } from "drizzle-orm";
import {
  db,
  pool,
  workspaceSettingsTable,
  workspaceMembersTable,
  applicationsTable,
  checkpointsTable,
  applicationDocumentsTable,
  documentVersionsTable,
  reviewsTable,
  commentsTable,
  applicationActivityTable,
  libraryItemsTable,
  libraryVersionsTable,
  applicationLibraryAttachmentsTable,
  notificationsTable,
} from "./index";

async function seed() {
  const shouldReset = process.argv.includes("--reset");

  if (shouldReset) {
    await db.execute(
      sql`TRUNCATE TABLE
        notifications,
        application_library_attachments,
        library_versions,
        library_items,
        application_activity,
        comments,
        reviews,
        checkpoints,
        document_versions,
        application_documents,
        import_batches,
        applications,
        cloud_connections,
        workspace_invitations,
        workspace_members,
        workspace_settings
      RESTART IDENTITY CASCADE`,
    );
  } else {
    const existing = await db.select().from(workspaceMembersTable).limit(1);
    if (existing.length > 0) {
      console.log(
        "Database already contains records. Run with --reset to clear and re-seed synthetic demo data.",
      );
      return;
    }
  }

  console.log("Seeding synthetic demonstration data for Juniper Goods...");

  // 1. Workspace settings
  await db
    .insert(workspaceSettingsTable)
    .values({
      id: 1,
      leaseFundingGoal: 75000,
      leaseFundingCurrency: "USD",
      supportContact: "maya@junipergoods.example.com",
      hostMaintainer: "ops@junipergoods.example.com",
    })
    .onConflictDoNothing();

  // 2. Synthetic workspace members (owner + current consultants + revoked prior-term consultant)
  const [maya, devon, sofia, jordan] = await db
    .insert(workspaceMembersTable)
    .values([
      {
        clerkUserId: "demo_owner_maya",
        email: "maya@junipergoods.example.com",
        name: "Maya Lin",
        role: "owner",
        status: "active",
      },
      {
        clerkUserId: "demo_consultant_devon",
        email: "devon@consulting.example.com",
        name: "Devon Patel",
        role: "collaborator",
        status: "active",
      },
      {
        clerkUserId: "demo_consultant_sofia",
        email: "sofia@consulting.example.com",
        name: "Sofia Reyes",
        role: "collaborator",
        status: "active",
      },
      {
        clerkUserId: "demo_consultant_jordan",
        email: "jordan@consulting.example.com",
        name: "Jordan Brooks",
        role: "collaborator",
        status: "revoked",
        revokedAt: new Date("2026-08-25T16:00:00Z"),
      },
    ])
    .returning();

  // 3. Ten fictional grant opportunities for Juniper Goods
  const apps = await db
    .insert(applicationsTable)
    .values([
      {
        title: "Neighborhood Storefront Expansion Grant",
        funder: "Metro Community Economic Fund",
        programName: "Small Retailer Commercial Space Cycle",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/metro-storefront-expansion",
        portalUrl: "https://portal.example.com/metro-storefront",
        funderContact: "programs@metrocef.example.com",
        eligibilityCriteria:
          "Independent retail businesses operating 2+ years with under 20 FTEs expanding into a commercial storefront.",
        geographicRestrictions: "Metro service district (synthetic demo region)",
        eligibleUses:
          "Facility access startup costs, leasehold improvements, display shelving, and commercial occupancy deposits.",
        matchingRequirements: "10% owner equity contribution recommended.",
        awardMin: 15000,
        awardMax: 30000,
        currency: "USD",
        eligibilityStatus: "likely_eligible",
        eligibilityReason:
          "Juniper Goods meets tenure, headcount, and retail expansion criteria; clarifying lease-deposit wording.",
        eligibilitySource: "2027 Program Guidelines (Synthetic), Section 3.2",
        eligibleLeaseDeposits: true,
        eligibleRent: false,
        eligibleBuildout: true,
        eligibleEquipment: true,
        stage: "in_review",
        priority: "high",
        leadMemberId: maya.id,
        nextAction: "Incorporate Devon's budget wording feedback before Jan 15 checkpoint",
        teamNotes:
          "Synthetic demo record. Primary anchor grant toward Juniper Goods' storefront expansion target.",
        deadlineType: "fixed",
        deadlineDate: "2027-01-22",
        deadlineTime: "17:00",
        deadlineTimezone: "America/New_York",
        amountRequested: 25000,
        designatedForLeaseGoal: true,
        createdByMemberId: maya.id,
      },
      {
        title: "Main Street Facade & Fixtures Microgrant",
        funder: "Civic Retail Revitalization Trust",
        programName: "Corridor Vitality Microgrants",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/civic-retail-facade",
        portalUrl: "https://portal.example.com/civic-retail",
        funderContact: "microgrants@civicretail.example.com",
        eligibilityCriteria:
          "Ground-floor neighborhood retailers executing signage, lighting, or interior fixture upgrades.",
        geographicRestrictions: "Designated commercial corridors (synthetic)",
        eligibleUses: "Signage, display shelving, lighting fixtures, accessibility ramps.",
        matchingRequirements: "None",
        awardMin: 5000,
        awardMax: 15000,
        currency: "USD",
        eligibilityStatus: "eligible",
        eligibilityReason: "Confirmed with funder FAQ; shelving and storefront lighting qualify.",
        eligibleLeaseDeposits: false,
        eligibleRent: false,
        eligibleBuildout: true,
        eligibleEquipment: true,
        stage: "preparing",
        priority: "high",
        leadMemberId: devon.id,
        nextAction: "Finalize contractor quote summary and complete Sofia's budget review",
        teamNotes: "Synthetic demo record. Pairs cleanly with the Storefront Expansion Grant.",
        deadlineType: "fixed",
        deadlineDate: "2027-02-05",
        deadlineTime: "23:59",
        deadlineTimezone: "America/New_York",
        amountRequested: 15000,
        designatedForLeaseGoal: true,
        createdByMemberId: devon.id,
      },
      {
        title: "Local Independent Retailer Resilience Award",
        funder: "Regional Commerce Foundation",
        programName: "Independent Merchant Fund",
        cycleYear: "2026-2027",
        officialUrl: "https://grants.example.com/regional-resilience",
        portalUrl: "https://portal.example.com/regional-commerce",
        funderContact: "grants@regionalcommerce.example.com",
        eligibilityCriteria: "Locally owned storefronts demonstrating community foot-traffic impact.",
        eligibleUses: "Working capital, commercial lease transition, inventory fixtures.",
        awardMin: 10000,
        awardMax: 25000,
        currency: "USD",
        eligibilityStatus: "eligible",
        eligibleLeaseDeposits: true,
        eligibleRent: true,
        eligibleBuildout: true,
        eligibleEquipment: false,
        stage: "submitted",
        priority: "high",
        leadMemberId: maya.id,
        nextAction: "Follow up on award decision notice on Jan 15",
        teamNotes: "Synthetic demo record. Submitted on time with pinned financial model v2.",
        deadlineType: "fixed",
        deadlineDate: "2026-11-20",
        submittedAt: "2026-11-18",
        confirmationNumber: "LIR-2026-88412",
        decisionDate: "2027-01-15",
        amountRequested: 20000,
        designatedForLeaseGoal: true,
        createdByMemberId: maya.id,
      },
      {
        title: "Women-Owned Small Business Growth Fund",
        funder: "Cascade Entrepreneurship Alliance",
        programName: "Founder Scale Cohort",
        cycleYear: "2026",
        officialUrl: "https://grants.example.com/cascade-growth",
        eligibilityCriteria: "Majority women-owned small businesses expanding physical operations.",
        eligibleUses: "Commercial lease deposits, buildout, and point-of-sale equipment.",
        awardMin: 10000,
        awardMax: 20000,
        currency: "USD",
        eligibilityStatus: "eligible",
        eligibleLeaseDeposits: true,
        eligibleRent: false,
        eligibleBuildout: true,
        eligibleEquipment: true,
        stage: "awarded",
        priority: "high",
        leadMemberId: maya.id,
        nextAction: "Submit Q1 milestone receipt report",
        teamNotes: "Synthetic demo record. Awarded during prior consulting term; funds received.",
        deadlineType: "fixed",
        deadlineDate: "2026-06-15",
        submittedAt: "2026-06-12",
        confirmationNumber: "WOSB-2026-3041",
        decisionDate: "2026-08-01",
        amountRequested: 18000,
        amountAwarded: 15000,
        amountReceived: 15000,
        receiptDate: "2026-08-20",
        awardRestrictions: "Restricted to storefront expansion and fixture purchases.",
        designatedForLeaseGoal: true,
        createdByMemberId: jordan.id,
      },
      {
        title: "Sustainable Packaging & Supply Chain Grant",
        funder: "Green Commerce Initiative",
        programName: "Zero-Waste Retail Transition",
        cycleYear: "2026",
        officialUrl: "https://grants.example.com/green-commerce-packaging",
        eligibilityCriteria: "Retailers adopting refillable bulk dispensers and compostable packaging.",
        eligibleUses: "Bulk dry-goods bins, eco-packaging setup, shelving retrofits.",
        awardMin: 5000,
        awardMax: 12000,
        currency: "USD",
        eligibilityStatus: "eligible",
        eligibleLeaseDeposits: false,
        eligibleRent: false,
        eligibleBuildout: true,
        eligibleEquipment: true,
        stage: "awarded",
        priority: "medium",
        leadMemberId: maya.id,
        nextAction: "Archive receipts after equipment installation",
        teamNotes: "Synthetic demo record. Full $10,000 award received and designated toward buildout goal.",
        deadlineType: "fixed",
        deadlineDate: "2026-07-31",
        submittedAt: "2026-07-28",
        confirmationNumber: "SPSC-2026-1190",
        decisionDate: "2026-09-14",
        amountRequested: 10000,
        amountAwarded: 10000,
        amountReceived: 10000,
        receiptDate: "2026-10-02",
        awardRestrictions: "Bulk-goods fixtures and sustainable packaging infrastructure.",
        designatedForLeaseGoal: true,
        createdByMemberId: jordan.id,
      },
      {
        title: "Commercial Lease Stabilization Program",
        funder: "Municipal Business Development Office",
        programName: "Small Business Occupancy Support",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/municipal-lease-stabilization",
        portalUrl: "https://portal.example.com/municipal-bdo",
        funderContact: "occupancy@municipalbdo.example.com",
        eligibilityCriteria: "Small businesses executing a 3+ year commercial lease.",
        eligibleUses: "Security deposits, first-quarter occupancy costs, tenant improvements.",
        matchingRequirements: "Signed letter of intent from landlord required.",
        awardMin: 15000,
        awardMax: 35000,
        currency: "USD",
        eligibilityStatus: "likely_eligible",
        eligibilityReason: "Pending signed landlord letter of intent for the expansion unit.",
        eligibleLeaseDeposits: true,
        eligibleRent: true,
        eligibleBuildout: true,
        eligibleEquipment: false,
        stage: "preparing",
        priority: "high",
        leadMemberId: sofia.id,
        nextAction: "Obtain landlord letter of intent and attach lease estimate",
        teamNotes: "Synthetic demo record. High-value municipal program.",
        deadlineType: "fixed",
        deadlineDate: "2027-02-18",
        amountRequested: 30000,
        designatedForLeaseGoal: true,
        createdByMemberId: sofia.id,
      },
      {
        title: "Small Business Digital & POS Modernization Grant",
        funder: "Meridian Technology Access Fund",
        programName: "Retail Operations Upgrade",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/meridian-pos",
        eligibilityCriteria: "Independent brick-and-mortar shops upgrading inventory and POS systems.",
        eligibleUses: "POS hardware, barcode scanners, inventory software onboarding.",
        awardMin: 5000,
        awardMax: 10000,
        currency: "USD",
        eligibilityStatus: "eligible",
        eligibleLeaseDeposits: false,
        eligibleRent: false,
        eligibleBuildout: false,
        eligibleEquipment: true,
        stage: "in_review",
        priority: "medium",
        leadMemberId: devon.id,
        nextAction: "Owner final sign-off and portal submission",
        teamNotes: "Synthetic demo record. Reviewer marked draft ready.",
        deadlineType: "fixed",
        deadlineDate: "2027-02-28",
        amountRequested: 8500,
        designatedForLeaseGoal: false,
        createdByMemberId: devon.id,
      },
      {
        title: "Community Anchor Retail Catalyst",
        funder: "Harborview Impact Foundation",
        programName: "Neighborhood Main Street Fund",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/harborview-catalyst",
        eligibilityCriteria: "Retailers hosting community workshops or local maker pop-ups.",
        eligibleUses: "Flexible growth capital and space buildout.",
        awardMin: 12000,
        awardMax: 25000,
        currency: "USD",
        eligibilityStatus: "unchecked",
        stage: "considering",
        priority: "medium",
        leadMemberId: sofia.id,
        nextAction: "Verify rolling cycle intake dates with program officer",
        teamNotes: "Synthetic demo record. Rolling review cycle.",
        deadlineType: "rolling",
        amountRequested: 20000,
        designatedForLeaseGoal: false,
        createdByMemberId: sofia.id,
      },
      {
        title: "Neighborhood Job Creation Incentive",
        funder: "State Workforce & Commerce Board",
        programName: "Micro-Enterprise Hiring Grant",
        cycleYear: "2027",
        officialUrl: "https://grants.example.com/workforce-hiring",
        eligibilityCriteria: "Businesses adding 2+ part-time or full-time retail roles within 12 months.",
        eligibleUses: "Training stipends and onboarding equipment.",
        awardMin: 7500,
        awardMax: 15000,
        currency: "USD",
        eligibilityStatus: "needs_clarification",
        eligibilityReason: "Confirm whether two part-time associates count as one FTE.",
        stage: "considering",
        priority: "low",
        leadMemberId: devon.id,
        nextAction: "Email program coordinator to clarify part-time FTE calculation",
        teamNotes: "Synthetic demo record.",
        deadlineType: "fixed",
        deadlineDate: "2027-03-31",
        amountRequested: 10000,
        designatedForLeaseGoal: false,
        createdByMemberId: devon.id,
      },
      {
        title: "Regional Artisan & Dry Goods Export Grant",
        funder: "Tri-County Trade Partnership",
        programName: "Small Producer Wholesale Readiness",
        cycleYear: "2026",
        officialUrl: "https://grants.example.com/tricounty-trade",
        eligibilityCriteria: "Regional retailers launching wholesale distribution lines.",
        eligibleUses: "Trade show fees, wholesale packaging, catalog production.",
        awardMin: 8000,
        awardMax: 15000,
        currency: "USD",
        eligibilityStatus: "eligible",
        stage: "not_awarded",
        priority: "low",
        leadMemberId: maya.id,
        teamNotes:
          "Synthetic demo record. Funder noted preference for manufacturers over multi-brand retailers; retained for future-term institutional memory.",
        deadlineType: "fixed",
        deadlineDate: "2026-09-15",
        submittedAt: "2026-09-10",
        confirmationNumber: "TCT-2026-4410",
        decisionDate: "2026-10-28",
        amountRequested: 12000,
        designatedForLeaseGoal: false,
        createdByMemberId: jordan.id,
      },
    ])
    .returning();

  const [storefrontApp, facadeApp, resilienceApp, , , leaseApp, posApp] = apps;

  // 4. Synthetic Resource Library items (workspace-shared + owner-only restricted)
  const libItems = await db
    .insert(libraryItemsTable)
    .values([
      {
        title: "Juniper Goods — 3-Year Storefront Financial Model (Synthetic)",
        category: "financial_model",
        sourceType: "external_url",
        visibility: "workspace",
        fileName: "Juniper-Goods-Financial-Model-v2.xlsx",
        webUrl: "https://docs.example.com/juniper-goods/financial-model-v2",
        isPinned: true,
        currentVersionNumber: 2,
        addedByMemberId: maya.id,
      },
      {
        title: "Juniper Goods — 2025 Owner Tax Summary (Synthetic, Owner-Only)",
        category: "tax_document",
        sourceType: "external_url",
        visibility: "owner_only",
        fileName: "Juniper-Goods-2025-Tax-Summary-Synthetic.pdf",
        webUrl: "https://docs.example.com/juniper-goods/owner-tax-summary",
        isPinned: false,
        currentVersionNumber: 1,
        addedByMemberId: maya.id,
      },
      {
        title: "Juniper Goods — Commercial Lease Estimate & Floorplan (Synthetic)",
        category: "lease_document",
        sourceType: "external_url",
        visibility: "workspace",
        fileName: "Juniper-Goods-Lease-Estimate.pdf",
        webUrl: "https://docs.example.com/juniper-goods/lease-estimate",
        isPinned: true,
        currentVersionNumber: 1,
        addedByMemberId: maya.id,
      },
      {
        title: "Juniper Goods — Founder Bio & Neighborhood Impact Narrative",
        category: "narrative",
        sourceType: "external_url",
        visibility: "workspace",
        fileName: "Juniper-Goods-Community-Narrative.docx",
        webUrl: "https://docs.example.com/juniper-goods/community-narrative",
        isPinned: true,
        currentVersionNumber: 1,
        addedByMemberId: devon.id,
      },
      {
        title: "Juniper Goods — Business Registration & Good Standing (Synthetic)",
        category: "business_registration",
        sourceType: "external_url",
        visibility: "workspace",
        fileName: "Juniper-Goods-Good-Standing-Synthetic.pdf",
        webUrl: "https://docs.example.com/juniper-goods/good-standing",
        isPinned: false,
        currentVersionNumber: 1,
        addedByMemberId: maya.id,
      },
    ])
    .returning();

  const [finModel, , leaseDoc, narrativeDoc] = libItems;

  await db.insert(libraryVersionsTable).values([
    {
      libraryItemId: finModel.id,
      versionNumber: 1,
      fileName: "Juniper-Goods-Financial-Model-v1.xlsx",
      webUrl: "https://docs.example.com/juniper-goods/financial-model-v1",
      uploadedByMemberId: maya.id,
    },
    {
      libraryItemId: finModel.id,
      versionNumber: 2,
      fileName: "Juniper-Goods-Financial-Model-v2.xlsx",
      webUrl: "https://docs.example.com/juniper-goods/financial-model-v2",
      uploadedByMemberId: maya.id,
    },
  ]);

  await db.insert(applicationLibraryAttachmentsTable).values([
    { applicationId: storefrontApp.id, libraryItemId: finModel.id, pinnedVersionNumber: 2 },
    { applicationId: storefrontApp.id, libraryItemId: leaseDoc.id, pinnedVersionNumber: 1 },
    { applicationId: facadeApp.id, libraryItemId: finModel.id, pinnedVersionNumber: 2 },
    { applicationId: leaseApp.id, libraryItemId: leaseDoc.id, pinnedVersionNumber: 1 },
    {
      applicationId: resilienceApp.id,
      libraryItemId: finModel.id,
      pinnedVersionNumber: 2,
      isPinnedToSubmission: true,
    },
    {
      applicationId: resilienceApp.id,
      libraryItemId: narrativeDoc.id,
      pinnedVersionNumber: 1,
      isPinnedToSubmission: true,
    },
  ]);

  // 5. Working drafts & version history
  const [storefrontDoc, facadeDoc, resilienceDoc, posDoc] = await db
    .insert(applicationDocumentsTable)
    .values([
      {
        applicationId: storefrontApp.id,
        title: "Neighborhood-Storefront-Expansion-Draft.docx",
        sourceType: "external_url",
        fileName: "Neighborhood-Storefront-Expansion-Draft-v2.docx",
        webUrl: "https://docs.example.com/juniper-goods/storefront-draft-v2",
        isWorkingDraft: true,
        isFinalVersion: false,
        uploadedByMemberId: maya.id,
      },
      {
        applicationId: facadeApp.id,
        title: "Main-Street-Facade-Narrative.docx",
        sourceType: "external_url",
        fileName: "Main-Street-Facade-Narrative.docx",
        webUrl: "https://docs.example.com/juniper-goods/facade-narrative",
        isWorkingDraft: true,
        uploadedByMemberId: devon.id,
      },
      {
        applicationId: resilienceApp.id,
        title: "Regional-Resilience-Application-Final.pdf",
        sourceType: "external_url",
        fileName: "Regional-Resilience-Application-Final.pdf",
        webUrl: "https://docs.example.com/juniper-goods/resilience-final",
        isWorkingDraft: true,
        isFinalVersion: true,
        isSubmittedCopy: true,
        finalDesignatedByMemberId: maya.id,
        finalDesignatedAt: new Date("2026-11-17T18:30:00Z"),
        uploadedByMemberId: maya.id,
      },
      {
        applicationId: posApp.id,
        title: "Meridian-POS-Upgrade-Proposal.docx",
        sourceType: "external_url",
        fileName: "Meridian-POS-Upgrade-Proposal.docx",
        webUrl: "https://docs.example.com/juniper-goods/pos-proposal",
        isWorkingDraft: true,
        uploadedByMemberId: devon.id,
      },
    ])
    .returning();

  await db.insert(documentVersionsTable).values([
    {
      documentId: storefrontDoc.id,
      versionNumber: 1,
      fileName: "Neighborhood-Storefront-Expansion-Draft-v1.docx",
      webUrl: "https://docs.example.com/juniper-goods/storefront-draft-v1",
      uploadedByMemberId: maya.id,
    },
    {
      documentId: storefrontDoc.id,
      versionNumber: 2,
      fileName: "Neighborhood-Storefront-Expansion-Draft-v2.docx",
      webUrl: "https://docs.example.com/juniper-goods/storefront-draft-v2",
      uploadedByMemberId: maya.id,
    },
  ]);

  // 6. Checkpoints (completed and incomplete)
  await db.insert(checkpointsTable).values([
    {
      applicationId: storefrontApp.id,
      title: "Upload initial narrative draft & financial model",
      assigneeId: maya.id,
      dueDate: "2027-01-05",
      completed: true,
      completedAt: new Date("2027-01-04T15:00:00Z"),
    },
    {
      applicationId: storefrontApp.id,
      title: "Revise lease-deposit budget answer from consultant feedback",
      assigneeId: maya.id,
      dueDate: "2027-01-15",
      completed: false,
      note: "Reframe security deposit as eligible facility-access startup cost.",
    },
    {
      applicationId: storefrontApp.id,
      title: "Designate final version & export submission packet",
      assigneeId: maya.id,
      dueDate: "2027-01-19",
      completed: false,
    },
    {
      applicationId: facadeApp.id,
      title: "Collect two licensed signage & lighting quotes",
      assigneeId: maya.id,
      dueDate: "2027-01-18",
      completed: true,
      completedAt: new Date("2027-01-14T11:20:00Z"),
    },
    {
      applicationId: facadeApp.id,
      title: "Complete consultant review of fixture budget table",
      assigneeId: sofia.id,
      dueDate: "2027-01-27",
      completed: false,
    },
    {
      applicationId: leaseApp.id,
      title: "Request signed landlord letter of intent",
      assigneeId: maya.id,
      dueDate: "2027-01-30",
      completed: false,
    },
    {
      applicationId: posApp.id,
      title: "Confirm vendor quote expiration date",
      assigneeId: devon.id,
      dueDate: "2027-02-12",
      completed: true,
      completedAt: new Date("2027-02-01T14:00:00Z"),
    },
  ]);

  // 7. Review requests & consultant feedback rounds
  await db.insert(reviewsTable).values([
    {
      applicationId: storefrontApp.id,
      roundNumber: 1,
      status: "changes_suggested",
      requesterId: maya.id,
      reviewerId: devon.id,
      documentId: storefrontDoc.id,
      requestNote:
        "Could you check whether the $12,000 lease deposit in my budget is eligible under Section 3.2 and whether I explained it clearly?",
      responseNote:
        "Checked the guidelines and your financial model: commercial lease execution and first-quarter occupancy qualify under facility-access startup costs. Recommend reframing the $12,000 line from 'security deposit' to 'eligible facility-access startup costs' and linking it directly to the storefront opening timeline.",
      dueDate: "2027-01-12",
      respondedAt: new Date("2027-01-10T17:45:00Z"),
    },
    {
      applicationId: facadeApp.id,
      roundNumber: 1,
      status: "requested",
      requesterId: maya.id,
      reviewerId: sofia.id,
      documentId: facadeDoc.id,
      requestNote:
        "Please double-check that the lighting and display shelving totals match the v2 financial model before I finalize.",
      dueDate: "2027-01-25",
    },
    {
      applicationId: posApp.id,
      roundNumber: 1,
      status: "ready",
      requesterId: maya.id,
      reviewerId: devon.id,
      documentId: posDoc.id,
      requestNote: "Final proofread on the POS hardware quote summary and implementation timeline.",
      responseNote:
        "Numbers reconcile cleanly against the vendor quote and the timeline is concise. Ready from my side whenever you want to mark it final.",
      dueDate: "2027-02-10",
      respondedAt: new Date("2027-02-06T16:15:00Z"),
    },
    {
      applicationId: resilienceApp.id,
      roundNumber: 1,
      status: "resolved",
      requesterId: maya.id,
      reviewerId: devon.id,
      documentId: resilienceDoc.id,
      requestNote: "Review community foot-traffic metrics and confirm no missing attachments.",
      responseNote: "All required attachments verified and metrics read clearly. Ready to submit.",
      dueDate: "2026-11-14",
      respondedAt: new Date("2026-11-12T19:00:00Z"),
      resolvedAt: new Date("2026-11-16T10:00:00Z"),
    },
  ]);

  // 8. Threaded comments & questions
  const [q1] = await db
    .insert(commentsTable)
    .values({
      applicationId: storefrontApp.id,
      authorId: maya.id,
      body: "Should we attach the full commercial lease estimate PDF or just the one-page cost summary?",
      isQuestion: true,
      assignedToId: devon.id,
      resolved: false,
    })
    .returning();

  await db.insert(commentsTable).values([
    {
      applicationId: storefrontApp.id,
      parentId: q1.id,
      authorId: devon.id,
      body: "Attach the full lease estimate from Resource Library—reviewers on this cycle usually check the square-footage rate.",
      isQuestion: false,
    },
    {
      applicationId: leaseApp.id,
      authorId: sofia.id,
      body: "Prior-term notes from Jordan flagged that Municipal BDO requires landlord signature on the LOI at least 5 days before submission.",
      isQuestion: false,
    },
  ]);

  // 9. Activity history
  await db.insert(applicationActivityTable).values([
    {
      applicationId: storefrontApp.id,
      actorMemberId: maya.id,
      actorName: "Maya Lin",
      actionType: "created",
      summary: "Created Neighborhood Storefront Expansion Grant with initial Word draft",
    },
    {
      applicationId: storefrontApp.id,
      actorMemberId: maya.id,
      actorName: "Maya Lin",
      actionType: "review_requested",
      summary: "Requested Round 1 review from Devon Patel (return by 2027-01-12)",
    },
    {
      applicationId: storefrontApp.id,
      actorMemberId: devon.id,
      actorName: "Devon Patel",
      actionType: "review_responded",
      summary: "Devon Patel returned feedback (Changes suggested) on Round 1",
    },
    {
      applicationId: resilienceApp.id,
      actorMemberId: maya.id,
      actorName: "Maya Lin",
      actionType: "final_designated",
      summary: "Designated Regional-Resilience-Application-Final.pdf as final version",
    },
    {
      applicationId: resilienceApp.id,
      actorMemberId: maya.id,
      actorName: "Maya Lin",
      actionType: "submission_recorded",
      summary: "Recorded portal submission (Confirmation #LIR-2026-88412)",
    },
  ]);

  // 10. Notifications
  await db.insert(notificationsTable).values([
    {
      recipientMemberId: maya.id,
      type: "review_responded",
      title: "Feedback returned: Neighborhood Storefront Expansion Grant",
      message: "Devon Patel marked Round 1 as Changes suggested.",
      read: false,
      linkPath: `/applications/${storefrontApp.id}#reviews`,
    },
    {
      recipientMemberId: maya.id,
      type: "review_responded",
      title: "Ready from reviewer: Small Business Digital & POS Modernization Grant",
      message: "Devon Patel marked Round 1 as Ready from my side.",
      read: false,
      linkPath: `/applications/${posApp.id}#reviews`,
    },
    {
      recipientMemberId: sofia.id,
      type: "review_requested",
      title: "Review requested: Main Street Facade & Fixtures Microgrant",
      message: "Maya Lin requested feedback on Main-Street-Facade-Narrative.docx by 2027-01-25.",
      read: false,
      linkPath: `/applications/${facadeApp.id}#reviews`,
    },
  ]);

  console.log("Synthetic demo data seeded successfully (10 grants, 4 members, 5 library items).");
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
