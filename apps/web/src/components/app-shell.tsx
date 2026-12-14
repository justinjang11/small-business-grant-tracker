import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListNotifications,
  getListNotificationsQueryKey,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from "@workspace/api-client-react";
import { Bell, FileSpreadsheet, FolderOpen, Home, LayoutList, LogOut, MessagesSquare, Users } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Wordmark, ProductLabel } from "@/components/brand";
import { Pill } from "@/components/status";
import { useMe } from "@/lib/workspace";
import { isDemoAuth, getDemoRole, setDemoRole, type DemoRole } from "@/lib/demo-auth";
import { basePath, fmtAgo, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/applications", label: "Applications", icon: LayoutList },
  { href: "/reviews", label: "Review queue", icon: MessagesSquare },
  { href: "/library", label: "Resource library", icon: FolderOpen },
  { href: "/import", label: "Import & export", icon: FileSpreadsheet },
  { href: "/team", label: "Team & guide", icon: Users },
];

function NotificationBell() {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const { data } = useListNotifications({ query: { queryKey: getListNotificationsQueryKey(), refetchInterval: 60_000 } });
  const markOne = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const refresh = () => qc.invalidateQueries({ queryKey: getListNotificationsQueryKey() });
  const unread = data?.unreadCount ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-teal hover:bg-accent"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          data-testid="button-notifications"
        >
          <Bell className="h-4 w-4" />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-rose px-1 text-center text-[10.5px] font-semibold leading-[18px] text-ivory">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] max-w-[92vw] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <span className="font-serif text-[15px] text-teal">Notifications</span>
          <button
            className="text-xs font-medium text-teal underline disabled:opacity-40"
            disabled={!unread || markAll.isPending}
            onClick={() => markAll.mutate(undefined, { onSuccess: refresh })}
            data-testid="button-mark-all-read"
          >
            Mark all read
          </button>
        </div>
        <div className="max-h-[380px] overflow-y-auto">
          {!data?.items.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No new notifications.</p>}
          {data?.items.map((n) => (
            <button
              key={n.id}
              className={cn("block w-full border-b border-border/60 px-3 py-2.5 text-left hover:bg-muted/60", !n.read && "bg-[#F3E7EC]/50")}
              onClick={() => {
                if (!n.read) markOne.mutate({ id: n.id }, { onSuccess: refresh });
                setOpen(false);
                setLocation(n.linkPath);
              }}
              data-testid={`notification-${n.id}`}
            >
              <div className="flex items-start gap-2">
                {!n.read && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose" aria-label="Unread" />}
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{n.title}</div>
                  <div className="line-clamp-2 text-xs text-muted-foreground">{n.message}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{fmtAgo(n.createdAt)}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ClerkSignOutButton() {
  const { signOut } = useClerk();
  return (
    <Button variant="outline" size="sm" onClick={() => signOut({ redirectUrl: basePath || "/" })} data-testid="button-sign-out">
      <LogOut className="mr-1 h-3.5 w-3.5" /> Sign out
    </Button>
  );
}

function ClerkUserInfo() {
  const { user } = useUser();
  const { me, isOwner } = useMe();
  const name = me.member?.name || me.userName || user?.fullName || "Signed in";
  const email = me.member?.email || me.userEmail || user?.primaryEmailAddress?.emailAddress || "";
  return (
    <div className="flex items-center gap-2.5">
      <NotificationBell />
      <div className="hidden items-center gap-2.5 sm:flex">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal text-[12px] font-semibold text-ivory">{initials(name)}</span>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="max-w-[160px] truncate text-[13px] font-medium" data-testid="text-username">{name}</span>
            <Pill tone={isOwner ? "rose" : "teal"} className="text-[10.5px]">{isOwner ? "Workspace Owner" : "Consultant"}</Pill>
          </div>
          <div className="max-w-[220px] truncate text-[11.5px] text-muted-foreground">{email}</div>
        </div>
      </div>
      <ClerkSignOutButton />
    </div>
  );
}

function DemoUserChip() {
  const qc = useQueryClient();
  const { me, isOwner } = useMe();
  const [role, setRole] = useState<DemoRole>(() => getDemoRole());
  const name = me.member?.name || me.userName || "Maya Lin";
  const email = me.member?.email || me.userEmail || "maya@junipergoods.example.com";

  const switchRole = (next: DemoRole) => {
    setDemoRole(next);
    setRole(next);
    qc.clear();
  };

  return (
    <div className="flex items-center gap-2.5">
      <NotificationBell />
      <div className="hidden items-center gap-2.5 sm:flex">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal text-[12px] font-semibold text-ivory">{initials(name)}</span>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="max-w-[160px] truncate text-[13px] font-medium" data-testid="text-username">{name}</span>
            <Pill tone={isOwner ? "rose" : "teal"} className="text-[10.5px]">{isOwner ? "Workspace Owner" : "Consultant"}</Pill>
          </div>
          <div className="max-w-[220px] truncate text-[11.5px] text-muted-foreground">{email}</div>
        </div>
      </div>
      <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-[11.5px]" role="group" aria-label="Switch demo role">
        <button
          type="button"
          onClick={() => switchRole("owner")}
          className={cn("rounded px-2 py-1 font-medium transition-colors", role === "owner" ? "bg-teal text-ivory" : "text-muted-foreground hover:text-foreground")}
        >
          Owner
        </button>
        <button
          type="button"
          onClick={() => switchRole("collaborator")}
          className={cn("rounded px-2 py-1 font-medium transition-colors", role === "collaborator" ? "bg-teal text-ivory" : "text-muted-foreground hover:text-foreground")}
        >
          Consultant
        </button>
      </div>
    </div>
  );
}

export function UserChip() {
  return isDemoAuth ? <DemoUserChip /> : <ClerkUserInfo />;
}

export function AppShell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const active = (href: string) => location === href || location.startsWith(href + "/");
  return (
    <div className="min-h-[100dvh] bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <Link href="/home" className="block px-5 pb-4 pt-6" data-testid="link-logo">
          <Wordmark />
          <ProductLabel className="mt-1.5 block" />
          <span
            className="mt-2 inline-flex items-center rounded-full border border-teal/25 bg-teal/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-teal"
            data-testid="badge-demo-workspace-sidebar"
          >
            Synthetic Demo
          </span>
        </Link>
        <nav className="mt-2 flex-1 space-y-0.5 px-3" aria-label="Main">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={active(href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13.5px] transition-colors",
                active(href) ? "bg-teal font-medium text-ivory" : "text-foreground/80 hover:bg-sidebar-accent hover:text-teal-deep",
              )}
              data-testid={`link-nav-${href.slice(1)}`}
            >
              <Icon className="h-4 w-4" /> {label}
            </Link>
          ))}
        </nav>
        <div className="m-3 rounded-lg border border-sidebar-border bg-background/70 p-3">
          <p className="font-serif text-[13.5px] italic text-teal">Juniper Goods</p>
          <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">
            Synthetic portfolio dataset demonstrating grant workflow continuity across rotating consulting teams.
          </p>
        </div>
      </aside>

      <div className="md:pl-[232px]">
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-teal/15 bg-teal/5 px-4 py-1.5 text-[12px] text-teal-deep md:px-8"
            role="status"
            data-testid="banner-synthetic-demo"
          >
            <span className="font-semibold">Synthetic demonstration workspace</span>
            <span className="text-muted-foreground">
              Fictional business (Juniper Goods) and sample grant records for portfolio evaluation.
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-8">
            <Link href="/home" className="flex items-center gap-2 md:hidden">
              <Wordmark className="text-[18px]" />
            </Link>
            <div className="hidden items-center gap-2 text-[12px] text-muted-foreground md:flex">
              <span>Juniper Goods · Grant Workspace</span>
            </div>
            <UserChip />
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-2 md:hidden" aria-label="Main mobile">
            {NAV.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px]", active(href) ? "bg-teal text-ivory" : "bg-muted text-foreground/80")}
              >
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
