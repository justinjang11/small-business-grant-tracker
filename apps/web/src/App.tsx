import { useEffect, useRef, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, Show, useClerk } from "@clerk/react";
import { shadcn } from "@clerk/themes";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Redirect, Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Landing, InvitePage } from "@/pages/public";
import { WorkspaceGate } from "@/components/gate";
import { VesselField } from "@/components/brand";
import { isDemoAuth } from "@/lib/demo-auth";
import HomePage from "@/pages/home";
import ApplicationsPage from "@/pages/applications";
import ApplicationDetailPage from "@/pages/application-detail";
import ReviewsPage from "@/pages/reviews";
import LibraryPage from "@/pages/library";
import ImportPage from "@/pages/import";
import TeamPage from "@/pages/team";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => {
        const s = (err as { status?: number }).status;
        if (s && s >= 400 && s < 500) return false;
        return count < 2;
      },
      refetchOnWindowFocus: false,
    },
  },
});

const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || "";
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  variables: {
    colorPrimary: "#9B5F78",
    colorForeground: "#1A2E31",
    colorMutedForeground: "#435A5D",
    colorDanger: "#A3322E",
    colorBackground: "#F6F4EF",
    colorInput: "#FBFAF7",
    colorInputForeground: "#1A2E31",
    colorNeutral: "#1A2E31",
    fontFamily: "'Inter', system-ui, sans-serif",
    borderRadius: "0.625rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[#F6F4EF] rounded-2xl w-[440px] max-w-full overflow-hidden shadow-[0_30px_60px_-20px_rgba(20,45,48,0.45)]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: { fontFamily: "Georgia, serif", color: "#2C5B61", fontWeight: 400, fontSize: "26px" },
    headerSubtitle: { color: "#435A5D" },
    formButtonPrimary: "bg-[#9B5F78] text-[#F6F4EF] font-medium",
    formFieldInput: "border border-[#C7C1B0] bg-[#FBFAF7]",
  },
};

function AuthStage({ children }: { children: ReactNode }) {
  return (
    <div className="vessel-field relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-4 py-10">
      <VesselField />
      <div className="relative w-full">{children}</div>
      <p className="relative mt-5 text-[11px] font-semibold uppercase tracking-[0.22em] text-ivory/85">Grant Tracker · Portfolio Demo</p>
    </div>
  );
}

function SignInPage() {
  if (isDemoAuth) return <Redirect to="/home" />;
  return (
    <AuthStage>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </AuthStage>
  );
}

function SignUpPage() {
  if (isDemoAuth) return <Redirect to="/home" />;
  return (
    <AuthStage>
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </AuthStage>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

function HomeRedirect() {
  if (isDemoAuth) {
    return <Redirect to="/home" />;
  }
  return (
    <>
      <Show when="signed-in">
        <Redirect to="/home" />
      </Show>
      <Show when="signed-out">
        <Landing />
      </Show>
    </>
  );
}

function Protected({ children }: { children: ReactNode }) {
  if (isDemoAuth) {
    return <WorkspaceGate>{children}</WorkspaceGate>;
  }
  return (
    <>
      <Show when="signed-in">
        <WorkspaceGate>{children}</WorkspaceGate>
      </Show>
      <Show when="signed-out">
        <Redirect to="/" />
      </Show>
    </>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function Routes() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={HomeRedirect} />
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route path="/invite" component={InvitePage} />
        <Route path="/home"><Protected><HomePage /></Protected></Route>
        <Route path="/applications"><Protected><ApplicationsPage /></Protected></Route>
        <Route path="/applications/:id"><Protected><ApplicationDetailPage /></Protected></Route>
        <Route path="/reviews"><Protected><ReviewsPage /></Protected></Route>
        <Route path="/library"><Protected><LibraryPage /></Protected></Route>
        <Route path="/import"><Protected><ImportPage /></Protected></Route>
        <Route path="/team"><Protected><TeamPage /></Protected></Route>
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  if (isDemoAuth) {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Routes />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  if (!clerkPubKey) {
    throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env (or set VITE_DEMO_AUTH=true for local demo mode)");
  }

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Welcome back", subtitle: "Sign in to Grant Tracker" } },
        signUp: { start: { title: "Join the workspace", subtitle: "Use the email your invitation was sent to" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <Routes />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
