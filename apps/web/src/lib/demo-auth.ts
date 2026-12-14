export const isDemoAuth = import.meta.env.VITE_DEMO_AUTH === "true";

export type DemoRole = "owner" | "collaborator";

export function getDemoRole(): DemoRole {
  if (typeof document === "undefined") return "owner";
  const match = document.cookie.match(/(?:^|;\s*)demo_role=(owner|collaborator)/);
  return (match?.[1] as DemoRole) || "owner";
}

export function setDemoRole(role: DemoRole): void {
  if (typeof document === "undefined") return;
  document.cookie = `demo_role=${role}; path=/; SameSite=Lax`;
}
