import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChatsTeardrop,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Ellipsis,
  ExternalLink,
  JobBoardsIcon,
  ListFilter,
  Menu,
  Moon,
  OverviewIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  StackSimple,
  Sun,
  Trash2,
  X,
  ArrowUpDown,
  Bell,
} from "./hound-icons";
import { HoundMark } from "./hound-mark";
import { RareUiBounceNav } from "./rare-ui-bounce-nav";
import {
  CompanySelect,
  LocationSelect,
  SourceSelect,
} from "./application-fields";
import { CompanyBranding } from "./company-branding";
import { OnboardingView } from "./OnboardingView";
import { ApplicationDetail } from "./ApplicationDetail";
import { SettingsView } from "./SettingsView";
import {
  ApplicationStatusFields,
  CompanyDirectory,
  Dialog,
  Empty,
  Logo,
  openSafeExternal,
  RoundStatusSelect,
  StageSelect,
} from "./WorkspaceShared";
import { clsx } from "../lib/clsx";
import {
  active,
  addDays,
  applicationDeletionExpired,
  archivedStages,
  day,
  emptyStore,
  formatDate,
  ghostingReviewDue,
  nextAction,
  safeUrl,
  stages,
  validStore,
  type Application,
  type Board,
  type Company,
  type Round,
  type Stage,
  type Store,
} from "../lib/domain";
import { removeFixtures } from "../lib/fixtures";
import { removeFiles } from "../lib/files";
import "./workspace.css";
import "./workspace-revamp.css";
import "./workspace-navigation.css";
import "./workspace-floating-sidebar.css";
import "./workspace-theme.css";

export type Page =
  | "Overview"
  | "Applications"
  | "Interviews"
  | "Companies"
  | "Job boards"
  | "Settings";

const applicationViews = [
  "Active",
  "All applications",
  "Saved",
  "Follow-ups",
  "Offers",
  "Archived",
] as const;
type ApplicationView = (typeof applicationViews)[number];

const applicationViewStages: Partial<Record<ApplicationView, Stage>> = {
  Saved: "Saved",
  Offers: "Offer",
};

const openStages = stages.filter((stage) => !archivedStages.includes(stage));

function defaultApplicationView(page: Page): ApplicationView {
  return page === "Applications" ? "Active" : "All applications";
}

const navigation = [
  { name: "Overview", icon: OverviewIcon },
  { name: "Applications", icon: StackSimple },
  { name: "Interviews", icon: ChatsTeardrop },
  { name: "Companies", icon: Building2 },
  { name: "Job boards", icon: JobBoardsIcon },
] as const;

const mobileNavigationQuery = "(max-width: 760px)";
const BROWSER_STORAGE_KEY = "hound-web-v1";
const THEME_HINT_KEY = "hound-theme-hint";

function getInitialThemeHint(): "light" | "dark" {
  try {
    return localStorage.getItem(THEME_HINT_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function Workspace() {
  const hasDesktop = Boolean(window.hound?.loadParityWorkspace);
  const [store, setStore] = useState<Store>(emptyStore);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState<{ message: string; retry?: () => Promise<void> } | null>(null);

  const [page, setPage] = useState<Page>("Overview");
  const [theme, setTheme] = useState<"light" | "dark">(getInitialThemeHint);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All stages");
  const [tab, setTab] = useState<ApplicationView>(() => defaultApplicationView("Overview"));
  const [sort, setSort] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [initialNote, setInitialNote] = useState<{ roundId: string; field: "prep" | "notes" } | null>(null);
  const [roundCompletion, setRoundCompletion] = useState<{
    applicationId: string;
    roundId: string;
  } | null>(null);
  const [modal, setModal] = useState<"application" | "board" | null>(null);
  const [firstApplicationId, setFirstApplicationId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [workspaceTime, setWorkspaceTime] = useState(0);
  const [reminders, setReminders] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [company, setCompany] = useState<string | null>(null);
  const [tablePage, setTablePage] = useState(0);

  const searchRef = useRef<HTMLInputElement>(null);
  const sidebarId = useId();
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileMenuRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLElement>(null);
  const dataHeadingRef = useRef<HTMLHeadingElement>(null);

  const applications = useMemo(
    () => store.applications.filter((a) => !a.deletedAt),
    [store.applications],
  );

  const onboardingComplete = store.settings.onboardingComplete ?? true;
  const firstActionHintDismissed = store.settings.firstActionHintDismissed ?? true;
  const showFirstApplication = !firstActionHintDismissed && !firstApplicationId && applications.length === 0;

  const refreshWorkspace = useCallback(async () => {
    if (hasDesktop && window.hound?.loadParityWorkspace) {
      const data = await window.hound.loadParityWorkspace();
      setStore(data as unknown as Store);
      const nextTheme = data.settings.theme === "dark" ? "dark" : "light";
      setTheme(nextTheme);
      setCollapsed(Boolean(data.settings.sidebarCollapsed));
      try {
        localStorage.setItem(THEME_HINT_KEY, nextTheme);
      } catch {}
    } else {
      const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const cleaned = validStore(parsed) ? removeFixtures(parsed) : emptyStore();
      const browserOnboarding =
        typeof cleaned.settings.onboardingComplete === "boolean"
          ? cleaned.settings.onboardingComplete
          : Boolean(raw || cleaned.applications.length > 0);
      setStore({
        ...cleaned,
        settings: {
          ...cleaned.settings,
          onboardingComplete: browserOnboarding,
          firstActionHintDismissed:
            cleaned.settings.firstActionHintDismissed ?? browserOnboarding,
        },
      });
      if (cleaned.settings.theme === "dark" || cleaned.settings.theme === "light") {
        setTheme(cleaned.settings.theme);
      }
      setCollapsed(Boolean(cleaned.settings.sidebarCollapsed));
    }
  }, [hasDesktop]);

  const bootWorkspace = useCallback(async () => {
    setLoadError("");
    try {
      await refreshWorkspace();
      setLoaded(true);
    } catch {
      setLoadError("Hound could not read your local workspace database.");
    }
  }, [refreshWorkspace]);

  useEffect(() => {
    void bootWorkspace();
  }, [bootWorkspace]);

  // Persist browser fallback store when running outside Electron
  useEffect(() => {
    if (hasDesktop || !loaded) return;
    try {
      localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(store));
    } catch {
      setToast("Changes could not be saved. Export your workspace from Settings.");
    }
  }, [hasDesktop, loaded, store]);

  // Subscribe to Electron main-process broadcasts & desktop shortcuts
  useEffect(() => {
    if (!window.hound?.onDataChanged) return;
    return window.hound.onDataChanged(() => {
      void refreshWorkspace().catch(() => {});
    });
  }, [refreshWorkspace]);

  useEffect(() => {
    if (!window.houndDesktop?.onQuickAdd) return;
    return window.houndDesktop.onQuickAdd(() => {
      setModal("application");
    });
  }, []);

  const applyRouteString = useCallback(
    (route: string) => {
      const clean = route.replace(/^#\/?/, "");
      const noteMatch = clean.match(/^applications\/([^/]+)\/rounds\/([^/]+)\/(prep|interview)$/i);
      if (noteMatch) {
        const [, appId, roundId, noteType] = noteMatch;
        const found = applications.find((a) => a.id === appId);
        if (found) {
          setSelected(found.id);
          setInitialNote({ roundId, field: noteType.toLowerCase() as "prep" | "notes" });
        }
        return;
      }
      const appMatch = clean.match(/^applications\/([^/]+)$/i);
      if (appMatch) {
        const appId = appMatch[1];
        const found = applications.find((a) => a.id === appId);
        if (found) {
          setSelected(found.id);
          setInitialNote(null);
        } else {
          setSelected(null);
        }
        return;
      }
      const companyMatch = clean.match(/^companies\/(.+)$/i);
      if (companyMatch) {
        const compKey = decodeURIComponent(companyMatch[1]);
        const found = store.companies.find(
          (c) => c.name.toLowerCase() === compKey.toLowerCase(),
        );
        setPage("Companies");
        setSelected(null);
        setCompany(found ? found.name : null);
        return;
      }
      if (/^(job-boards|boards)$/i.test(clean)) {
        setPage("Job boards");
        setSelected(null);
        setCompany(null);
        return;
      }
      if (/^interviews$/i.test(clean)) {
        setPage("Interviews");
        setSelected(null);
        setCompany(null);
        return;
      }
      if (/^applications$/i.test(clean)) {
        setPage("Applications");
        setTab("Active");
        setSelected(null);
        setCompany(null);
        return;
      }
      if (/^reminders$/i.test(clean)) {
        setPage("Overview");
        setSelected(null);
        setCompany(null);
        setReminders(true);
        return;
      }
      if (/^settings$/i.test(clean)) {
        setPage("Settings");
        setSelected(null);
        setCompany(null);
        return;
      }
    },
    [applications, store.companies],
  );

  useEffect(() => {
    if (!loaded) return;
    if (window.location.hash) {
      applyRouteString(window.location.hash);
    }
    const onHashChange = () => applyRouteString(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [loaded, applyRouteString]);

  useEffect(() => {
    if (!window.houndDesktop?.onNavigateRoute) return;
    return window.houndDesktop.onNavigateRoute((route) => {
      applyRouteString(route);
    });
  }, [applyRouteString]);

  // Clear selection if selected app was deleted or purged externally
  useEffect(() => {
    if (selected && !applications.some((a) => a.id === selected)) {
      setSelected(null);
      setRoundCompletion(null);
      setInitialNote(null);
    }
  }, [applications, selected]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const checkTime = () => setWorkspaceTime(Date.now());
    checkTime();
    const timer = window.setInterval(checkTime, 60_000);
    window.addEventListener("focus", checkTime);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkTime);
    };
  }, []);

  // Browser-fallback recycle bin auto-cleanup
  useEffect(() => {
    if (hasDesktop || !loaded || !workspaceTime) return;
    const expired = store.applications.filter((a) =>
      applicationDeletionExpired(a, workspaceTime),
    );
    if (!expired.length) return;
    const expiredIds = new Set(expired.map((a) => a.id));
    const retainedFiles = new Set(
      store.applications
        .filter((a) => !expiredIds.has(a.id))
        .map((a) => a.resumeId),
    );
    const files = expired.flatMap((a) =>
      a.resumeId && !retainedFiles.has(a.resumeId) ? [a.resumeId] : [],
    );
    let cancelled = false;
    void removeFiles(files)
      .then(() => {
        if (cancelled) return;
        setStore((s) => ({
          ...s,
          applications: s.applications.filter(
            (a) => !applicationDeletionExpired(a, workspaceTime),
          ),
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasDesktop, loaded, store.applications, workspaceTime]);

  useEffect(() => {
    if (!mobile) return;
    mobileCloseRef.current?.focus();
    const viewport = window.matchMedia(mobileNavigationQuery);
    function dismissOnDesktop(event: MediaQueryListEvent) {
      if (!event.matches) setMobile(false);
    }
    viewport.addEventListener("change", dismissOnDesktop);
    return () => viewport.removeEventListener("change", dismissOnDesktop);
  }, [mobile]);

  useEffect(() => setTablePage(0), [query, filter, tab, company, page]);

  // Unified mutation helper with error surfacing + retry
  async function runMutation(action: () => Promise<void>, errorMsg = "Could not save changes.") {
    setSaveError(null);
    try {
      await action();
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : errorMsg;
      setSaveError({
        message: msg,
        retry: () => runMutation(action, errorMsg),
      });
    }
  }

  async function updateSettings(patch: Partial<Store["settings"]>) {
    setStore((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
    if (hasDesktop && window.hound?.updateDesktopSettings) {
      await runMutation(async () => {
        const updated = await window.hound!.updateDesktopSettings(patch);
        setStore((s) => ({ ...s, settings: updated }));
      });
    }
  }

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    void updateSettings({ sidebarCollapsed: next });
  }

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_HINT_KEY, next);
    } catch {}
    void updateSettings({ theme: next });
  }

  function closeMobileNavigation() {
    setMobile(false);
    requestAnimationFrame(() => mobileMenuRef.current?.focus());
  }

  function handleSidebarKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (!mobile || event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobileNavigation();
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      sidebarRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => element.getClientRects().length > 0);
    const next = event.shiftKey ? focusable.at(-1) : focusable[0];
    const edge = event.shiftKey ? focusable[0] : focusable.at(-1);
    if (document.activeElement === edge && next) {
      event.preventDefault();
      next.focus();
    }
  }

  const updateApplication = (id: string, patch: Partial<Application>) => {
    setStore((s) => ({
      ...s,
      applications: s.applications.map((a) =>
        a.id === id ? { ...a, ...patch, updated: day() } : a,
      ),
    }));
    if (hasDesktop && window.hound?.updateParityApplication) {
      void runMutation(async () => {
        const updated = await window.hound!.updateParityApplication(id, patch);
        setStore((s) => ({
          ...s,
          applications: s.applications.map((a) => (a.id === id ? updated : a)),
        }));
      });
    }
  };

  const updateRoundStatus = (
    application: Application,
    roundId: string,
    status: Round["status"],
  ) => {
    const wasUpcoming = application.rounds.some(
      (round) => round.id === roundId && round.status === "Upcoming",
    );
    setStore((s) => ({
      ...s,
      applications: s.applications.map((a) =>
        a.id === application.id
          ? {
              ...a,
              updated: day(),
              rounds: a.rounds.map((r) => (r.id === roundId ? { ...r, status } : r)),
            }
          : a,
      ),
    }));
    if (hasDesktop && window.hound?.updateParityRound) {
      void runMutation(async () => {
        await window.hound!.updateParityRound(application.id, roundId, { status });
        await refreshWorkspace();
      });
    }
    if (page === "Overview" && status === "Completed" && wasUpcoming) {
      setRoundCompletion({ applicationId: application.id, roundId });
      setSelected(application.id);
    }
  };

  const updateCompany = (name: string, patch: Partial<Company>) => {
    setStore((s) => ({
      ...s,
      companies: s.companies.map((c) => (c.name === name ? { ...c, ...patch } : c)),
      applications: s.applications.map((a) =>
        a.company === name ? { ...a, updated: day() } : a,
      ),
    }));
    if (hasDesktop && window.hound) {
      void runMutation(async () => {
        await window.hound!.updateParityCompany(name, patch);
        await refreshWorkspace();
      });
    }
  };

  const navigate = (p: Page) => {
    setRoundCompletion(null);
    setInitialNote(null);
    setPage(p);
    setTab(defaultApplicationView(p));
    setFilter("All stages");
    setQuery("");
    setCompany(null);
    setMobile(false);
    setSelected(null);
    setReminders(false);
    window.scrollTo(0, 0);
    if (mobile) requestAnimationFrame(() => headingRef.current?.focus());
  };

  const rounds = useMemo(
    () =>
      applications
        .flatMap((a) =>
          a.rounds
            .filter((r) => r.status === "Upcoming")
            .map((r) => ({ ...r, application: a })),
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    [applications],
  );

  const followups = useMemo(
    () =>
      applications.filter(
        (a) =>
          !archivedStages.includes(a.stage) &&
          nextAction(a, store.settings.followUpDays) === "Follow up",
      ),
    [applications, store.settings.followUpDays],
  );

  const dueBoards = useMemo(
    () =>
      store.boards.filter(
        (b) => !b.checked || addDays(b.checked, b.frequency) <= day(),
      ),
    [store.boards],
  );

  const reminderCount =
    followups.length +
    dueBoards.length +
    rounds.filter((r) => r.date <= day()).length;

  const current = applications.find((a) => a.id === selected);

  const reviewDate = workspaceTime ? day() : "";
  const inactivityReview = reviewDate
    ? applications.find((a) => ghostingReviewDue(a, reviewDate))
    : undefined;

  const resolveInactivityReview = (review: Application, archive: boolean) => {
    const today = day();
    if (hasDesktop && window.hound) {
      void runMutation(async () => {
        const fresh = await window.hound!.loadParityWorkspace();
        const freshApp = fresh.applications.find((a) => a.id === review.id);
        if (
          !freshApp ||
          freshApp.updated !== review.updated ||
          !ghostingReviewDue(freshApp as Application, today)
        ) {
          await refreshWorkspace();
          return;
        }
        await window.hound!.updateParityApplication(review.id, {
          stage: archive ? "Ghosted" : freshApp.stage,
          touch_updated: true,
        } as any);
        await refreshWorkspace();
      });
      return;
    }

    setStore((s) => {
      const application = s.applications.find((a) => a.id === review.id);
      if (
        !application ||
        application.updated !== review.updated ||
        !ghostingReviewDue(application, today)
      )
        return s;

      return {
        ...s,
        applications: s.applications.map((a) =>
          a.id === application.id
            ? { ...a, stage: archive ? "Ghosted" : a.stage, updated: today }
            : a,
        ),
      };
    });
  };

  const scopedApplications = useMemo(
    () =>
      company
        ? applications.filter((a) => a.company === company)
        : applications,
    [applications, company],
  );
  const offerCount = applications.filter((a) => a.stage === "Offer").length;
  const availableViews = applicationViews.filter((view) => {
    const stage = applicationViewStages[view];
    return !stage || scopedApplications.some((a) => a.stage === stage);
  });
  useEffect(() => {
    if (!availableViews.includes(tab)) {
      setTab(defaultApplicationView(page));
    }
  }, [availableViews, page, tab]);

  const viewStage = applicationViewStages[tab];
  const showingArchive = tab === "Archived";
  const openApplicationCount = scopedApplications.filter((a) =>
    openStages.includes(a.stage),
  ).length;

  const results = useMemo(
    () =>
      scopedApplications
        .filter(
          (a) =>
            archivedStages.includes(a.stage) === showingArchive &&
            (filter === "All stages" || a.stage === filter) &&
            (tab !== "Active" || active(a)) &&
            (!viewStage || a.stage === viewStage) &&
            (tab !== "Follow-ups" ||
              nextAction(a, store.settings.followUpDays) === "Follow up") &&
            `${a.company} ${a.role} ${a.location}`
              .toLowerCase()
              .includes(query.toLowerCase()),
        )
        .sort((a, b) => (sort ? b.updated.localeCompare(a.updated) : 0)),
    [
      scopedApplications,
      store.settings.followUpDays,
      showingArchive,
      filter,
      tab,
      viewStage,
      query,
      sort,
    ],
  );
  const safePage = Math.min(
    tablePage,
    Math.max(0, Math.ceil(results.length / 7) - 1),
  );

  const addApplication = async (data: FormData) => {
    const name = String(data.get("company") || "").trim();
    const role = String(data.get("role") || "").trim();
    if (!name || !role) return;
    const stage = data.get("stage") as Stage;
    const applied = String(data.get("applied") || "");
    const location = String(data.get("location") || "");
    const employment = String(data.get("employment") || "Full-time");
    const source = String(data.get("source") || "");
    const url = String(data.get("url") || "");
    const wasFirstRun = showFirstApplication;

    if (hasDesktop && window.hound?.createParityApplication) {
      await runMutation(async () => {
        const created = await window.hound!.createParityApplication({
          company: name,
          role,
          stage,
          applied,
          location,
          employment,
          source,
          url,
        });
        await refreshWorkspace();
        setModal(null);
        if (wasFirstRun) {
          setFirstApplicationId(created.id);
          setToast("First application saved");
        } else {
          setToast("Application added");
        }
        setSelected(created.id);
      });
      return;
    }

    const existing = store.companies.find(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    );
    const canonical = existing?.name || name;
    const app: Application = {
      id: crypto.randomUUID(),
      company: canonical,
      role,
      stage,
      location,
      source,
      url,
      applied,
      updated: day(),
      employment,
      nextAction: "",
      followUpDone: false,
      resumeId: null,
      resumeName: "",
      notes: "",
      offer: "",
      rejection: "",
      rounds: [],
    };
    setStore((s) => ({
      ...s,
      applications: [app, ...s.applications],
      companies: existing
        ? s.companies
        : [
            ...s.companies,
            { name: canonical, domain: "", overview: "", notes: "" },
          ],
    }));
    setModal(null);
    if (wasFirstRun) {
      setFirstApplicationId(app.id);
      setToast("First application saved");
    } else {
      setToast("Application added");
    }
    setSelected(app.id);
  };

  if (loadError) {
    return (
      <div className="loading workspace-loading" data-theme={theme}>
        <HoundMark />
        <p role="alert">{loadError}</p>
        <button type="button" className="button primary" onClick={() => void bootWorkspace()}>
          Retry
        </button>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div className="loading workspace-loading" data-theme={theme}>
        <HoundMark />
        <p>Opening Hound…</p>
      </div>
    );
  }

  if (!onboardingComplete) {
    return (
      <div className="app-layout" data-theme={theme}>
        <OnboardingView
          onComplete={async (selectedCountry, selectedRoles) => {
            if (hasDesktop && window.hound?.updateDesktopSettings) {
              const updated = await window.hound.updateDesktopSettings({
                country: selectedCountry,
                roleFamilies: selectedRoles,
                onboardingComplete: true,
                firstActionHintDismissed: false,
              });
              setStore((s) => ({ ...s, settings: updated }));
            } else {
              setStore((s) => ({
                ...s,
                settings: {
                  ...s.settings,
                  country: selectedCountry,
                  roleFamilies: selectedRoles,
                  onboardingComplete: true,
                  firstActionHintDismissed: false,
                },
              }));
            }
          }}
        />
      </div>
    );
  }

  const notification = toast && (
    <div className="toast" role="status">
      <Check size={17} />
      <span>{toast}</span>
      <button
        className="icon-button"
        onClick={() => setToast("")}
        aria-label="Dismiss message"
      >
        <X size={15} />
      </button>
    </div>
  );

  const hasApplicationFilters =
    Boolean(query) ||
    filter !== "All stages" ||
    (tab !== "Active" && tab !== "All applications");
  const onlyArchivedApplications =
    !hasApplicationFilters &&
    openApplicationCount === 0 &&
    scopedApplications.length > 0;
  const noActiveApplications =
    !hasApplicationFilters && tab === "Active" && openApplicationCount > 0;

  const table = (
    <section className="table-card">
      <div className="table-title">
        <h2>
          {company
            ? `${company} applications`
            : page === "Overview"
              ? "Applications"
              : tab}
          <span className="count">{results.length}</span>
        </h2>
        {page === "Overview" && (
          <button
            className="text-button"
            onClick={() => navigate("Applications")}
          >
            View all <ChevronRight size={15} />
          </button>
        )}
      </div>
      <div className="table-tabs" role="group" aria-label="Application view">
        {availableViews.map((t) => (
          <button
            type="button"
            aria-pressed={tab === t}
            className={tab === t ? "chosen" : ""}
            key={t}
            onClick={() => {
              if (
                applicationViewStages[t] ||
                (t === "Archived") !== showingArchive
              )
                setFilter("All stages");
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="table-tools">
        <label className="search">
          <Search size={17} />
          <input
            ref={searchRef}
            placeholder="Search applications…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search applications"
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="tool-group">
          {!viewStage && (
            <label className="select-button">
              <ListFilter size={15} />
              <select
                aria-label="Filter by stage"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option>All stages</option>
                {(showingArchive ? archivedStages : openStages).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          <button
            className={clsx("button small", sort && "pressed")}
            onClick={() => setSort(!sort)}
            aria-pressed={sort}
          >
            <ArrowUpDown size={15} /> Last updated
          </button>
        </div>
      </div>
      <div
        className="table-scroll"
        role="region"
        aria-label="Application results"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>Company & role</th>
              <th>Status</th>
              <th>Next action</th>
              <th>Applied</th>
              <th>Last updated</th>
              <th aria-label="Open application" />
            </tr>
          </thead>
          <tbody>
            {results.slice(safePage * 7, safePage * 7 + 7).map((a) => {
              const actionText = nextAction(a, store.settings.followUpDays);
              return (
                <tr key={a.id} onClick={() => setSelected(a.id)}>
                  <td>
                    <div className="company-cell">
                      <Logo name={a.company} />
                      <div>
                        <button
                          className="row-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(a.id);
                          }}
                        >
                          {a.company}
                        </button>
                        <span>{a.role}</span>
                      </div>
                    </div>
                  </td>
                  <td className="application-stage-cell">
                    <StageSelect
                      stage={a.stage}
                      label={`Stage for ${a.company} · ${a.role}`}
                      onChange={(stage) => updateApplication(a.id, { stage })}
                    />
                  </td>
                  <td>
                    <span
                      className={clsx(
                        "action-text",
                        actionText === "Follow up" && "due",
                      )}
                    >
                      {actionText || <span className="muted">—</span>}
                    </span>
                  </td>
                  <td className="date-cell">
                    {company && a.applied
                      ? new Date(`${a.applied}T12:00:00`).toLocaleDateString(
                          "en-US",
                          { month: "short", day: "numeric", year: "numeric" },
                        )
                      : formatDate(a.applied)}
                  </td>
                  <td className="date-cell">
                    {a.updated ? (
                      <time dateTime={a.updated} title={a.updated}>
                        {formatDate(a.updated)}
                      </time>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <button
                      className="icon-button row-open"
                      aria-label={`Open ${a.company} application`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(a.id);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!results.length && (
        <div className="empty">
          <BriefcaseBusiness size={26} />
          <h3>
            {onlyArchivedApplications
              ? "No open applications"
              : noActiveApplications
                ? "No active applications"
                : hasApplicationFilters
                  ? "No matching applications"
                  : "No applications yet"}
          </h3>
          <p>
            {onlyArchivedApplications
              ? "Your closed applications are in Archived."
              : noActiveApplications
                ? "Find saved roles and offers in All applications."
                : hasApplicationFilters
                  ? "Try another search or clear your filters."
                  : "Add an application to track its status and next steps."}
          </p>
          {onlyArchivedApplications ? (
            <button className="button" onClick={() => setTab("Archived")}>
              View archived
            </button>
          ) : noActiveApplications ? (
            <button className="button" onClick={() => setTab("All applications")}>
              View all applications
            </button>
          ) : hasApplicationFilters ? (
            <button
              className="button"
              onClick={() => {
                setQuery("");
                setFilter("All stages");
                if (!viewStage) setTab(defaultApplicationView(page));
                searchRef.current?.focus();
              }}
            >
              Clear filters
            </button>
          ) : (
            <button className="button" onClick={() => setModal("application")}>
              <Plus size={15} /> Add application
            </button>
          )}
        </div>
      )}
      <div className="table-footer">
        <span>
          {results.length
            ? `${safePage * 7 + 1}–${Math.min((safePage + 1) * 7, results.length)} of ${results.length} applications`
            : "0 applications"}
        </span>
        <div>
          <button
            className="icon-button"
            aria-label="Previous page"
            disabled={safePage === 0}
            onClick={() => setTablePage(safePage - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Next page"
            disabled={(safePage + 1) * 7 >= results.length}
            onClick={() => setTablePage(safePage + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </section>
  );

  const detail = current && (
    <ApplicationDetail
      key={current.id}
      application={current}
      country={store.settings.country}
      followUpDays={store.settings.followUpDays}
      initialRoundNote={initialNote}
      onDismissFirstActionHint={
        !firstActionHintDismissed && current.id === firstApplicationId
          ? () => {
              void updateSettings({ firstActionHintDismissed: true });
            }
          : undefined
      }
      website={
        store.companies.find((entry) => entry.name === current.company)?.domain ?? ""
      }
      onEditCompany={() => {
        navigate("Companies");
        setCompany(current.company);
        requestAnimationFrame(() => headingRef.current?.focus());
      }}
      completionRoundId={
        roundCompletion?.applicationId === current.id
          ? roundCompletion.roundId
          : undefined
      }
      onFinishCompletion={() => setRoundCompletion(null)}
      onClose={() => {
        setRoundCompletion(null);
        setInitialNote(null);
        setSelected(null);
      }}
      onUpdate={(patch) => updateApplication(current.id, patch)}
      onCreateRound={async (input) => {
        if (hasDesktop && window.hound?.createParityRound) {
          await runMutation(async () => {
            await window.hound!.createParityRound(current.id, input);
            await refreshWorkspace();
          });
        } else {
          updateApplication(current.id, {
            rounds: [
              ...current.rounds,
              {
                id: crypto.randomUUID(),
                title: input.title,
                date: input.date,
                status: "Upcoming",
                time: input.time || "",
                prep: "",
                notes: "",
              },
            ],
            stage: ["Saved", "Applied", "Screening", "OA"].includes(current.stage)
              ? "Interview"
              : current.stage,
          });
        }
      }}
      onUpdateRound={async (roundId, patch) => {
        setStore((s) => ({
          ...s,
          applications: s.applications.map((a) =>
            a.id === current.id
              ? {
                  ...a,
                  updated: day(),
                  rounds: a.rounds.map((r) => (r.id === roundId ? { ...r, ...patch } : r)),
                }
              : a,
          ),
        }));
        if (hasDesktop && window.hound?.updateParityRound) {
          await runMutation(async () => {
            await window.hound!.updateParityRound(current.id, roundId, patch);
            await refreshWorkspace();
          });
        }
      }}
      onReorderRounds={async (orderedIds) => {
        const reordered = orderedIds
          .map((rid) => current.rounds.find((r) => r.id === rid))
          .filter((r): r is Round => Boolean(r));
        setStore((s) => ({
          ...s,
          applications: s.applications.map((a) =>
            a.id === current.id ? { ...a, rounds: reordered, updated: day() } : a,
          ),
        }));
        if (hasDesktop && window.hound?.reorderParityRounds) {
          await runMutation(async () => {
            await window.hound!.reorderParityRounds(current.id, orderedIds);
            await refreshWorkspace();
          });
        }
      }}
      onDeleteRound={async (roundId) => {
        setStore((s) => ({
          ...s,
          applications: s.applications.map((a) =>
            a.id === current.id
              ? { ...a, rounds: a.rounds.filter((r) => r.id !== roundId), updated: day() }
              : a,
          ),
        }));
        if (hasDesktop && window.hound?.deleteParityRound) {
          await runMutation(async () => {
            await window.hound!.deleteParityRound(current.id, roundId);
            await refreshWorkspace();
          });
        }
      }}
      onDelete={() => {
        if (
          confirm(
            `Move your ${current.role} application at ${current.company} to the Recycle bin? You can restore it for one month.`,
          )
        ) {
          if (hasDesktop && window.hound?.softDeleteApplication) {
            void runMutation(async () => {
              await window.hound!.softDeleteApplication(current.id);
              await refreshWorkspace();
              setSelected(null);
              setToast("Application moved to the Recycle bin");
            });
          } else {
            updateApplication(current.id, { deletedAt: new Date().toISOString() });
            setSelected(null);
            setToast("Application moved to the Recycle bin");
          }
        }
      }}
      notify={setToast}
    />
  );

  const settingsLabel = (
    <>
      <span className="sidebar-nav-icon">
        <Settings2 size={18} />
      </span>
      <span className="sidebar-item-label">Settings</span>
      <span className="sidebar-tooltip" aria-hidden="true">
        Settings
      </span>
    </>
  );

  return (
    <CompanyDirectory.Provider value={store.companies}>
      <div
        className={clsx(
          "app-layout workspace-sidebar",
          current && "has-application-detail",
        )}
        data-theme={theme}
        data-sidebar-collapsed={collapsed || undefined}
      >
        {mobile && (
          <div
            className="sidebar-scrim"
            aria-hidden="true"
            onClick={closeMobileNavigation}
          />
        )}
        <aside
          id={sidebarId}
          ref={sidebarRef}
          className={clsx("sidebar", mobile && "mobile-open")}
          role={mobile ? "dialog" : undefined}
          aria-modal={mobile || undefined}
          aria-label={mobile ? "Workspace navigation" : undefined}
          onKeyDown={handleSidebarKey}
        >
          <div className="sidebar-header">
            <button
              type="button"
              className="brand"
              aria-label="Hound overview"
              onClick={() => navigate("Overview")}
            >
              <HoundMark />
              <span className="sidebar-wordmark">
                hound<span className="brand-period">.</span>
              </span>
            </button>
            <button
              ref={mobileCloseRef}
              className="icon-button sidebar-close"
              type="button"
              aria-label="Close navigation"
              onClick={closeMobileNavigation}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <RareUiBounceNav
            destinations={navigation.map(({ name, icon: Icon }) => ({
              label: name,
              icon: <Icon size={18} />,
              count:
                name === "Applications"
                  ? applications.length
                  : name === "Interviews"
                    ? rounds.length || undefined
                    : undefined,
            }))}
            active={navigation.findIndex(({ name }) => page === name)}
            onSelect={(index) => navigate(navigation[index].name)}
          />
          <div className="sidebar-bottom">
            <button
              type="button"
              className={clsx("nav-item", page === "Settings" && "selected")}
              aria-label="Settings"
              aria-current={page === "Settings" ? "page" : undefined}
              onClick={() => navigate("Settings")}
            >
              {settingsLabel}
            </button>
            <div className="profile local-profile">
              <span className="profile-avatar">
                {store.settings.name.slice(0, 1) || "Y"}
              </span>
              <div className="profile-copy">
                <strong>{store.settings.name || "Your account"}</strong>
                <span>Personal</span>
              </div>
              <button
                className="icon-button"
                aria-label="Account settings"
                onClick={() => navigate("Settings")}
              >
                <Ellipsis size={18} />
              </button>
            </div>
          </div>
        </aside>
        <div
          className="main-shell"
          inert={mobile || undefined}
        >
          <header className="topbar">
            <div>
              <button
                ref={mobileMenuRef}
                className="icon-button mobile-menu"
                type="button"
                aria-label="Open navigation"
                aria-controls={sidebarId}
                aria-expanded={mobile}
                onClick={() => setMobile(true)}
              >
                <Menu size={20} aria-hidden="true" />
              </button>
              <button
                className="icon-button sidebar-toggle"
                type="button"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
                aria-controls={sidebarId}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={toggleSidebar}
              >
                {collapsed ? (
                  <PanelLeftOpen size={19} aria-hidden="true" />
                ) : (
                  <PanelLeftClose size={19} aria-hidden="true" />
                )}
              </button>
              <span className="breadcrumb">
                <button
                  type="button"
                  className="workspace-home"
                  onClick={() => navigate("Overview")}
                >
                  Workspace
                </button>
                <ChevronRight size={13} /> <strong>{page}</strong>
              </span>
            </div>
            <div className="topbar-actions">
              <span className="today">
                {new Date().toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </span>
              <button
                className="icon-button workspace-theme-toggle"
                type="button"
                aria-label="Dark mode"
                aria-pressed={theme === "dark"}
                title={
                  theme === "dark"
                    ? "Switch to light mode"
                    : "Switch to dark mode"
                }
                onClick={toggleTheme}
              >
                {theme === "dark" ? (
                  <Sun size={18} aria-hidden="true" />
                ) : (
                  <Moon size={18} aria-hidden="true" />
                )}
              </button>
              <div className="notification-wrap">
                <button
                  className={clsx("icon-button", reminders && "pressed")}
                  aria-label={`Reminders, ${reminderCount} due`}
                  aria-expanded={reminders}
                  onClick={() => setReminders(!reminders)}
                >
                  <Bell size={18} />
                  {reminderCount > 0 && <i />}
                </button>
                {reminders && (
                  <div className="popover">
                    <h3>
                      Reminders <span className="count">{reminderCount}</span>
                    </h3>
                    {!reminderCount && (
                      <p className="muted">You’re all caught up.</p>
                    )}
                    {followups.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => {
                          setSelected(a.id);
                          setReminders(false);
                        }}
                      >
                        <Clock3 size={17} />
                        <span>
                          Follow up with {a.company}
                          <small>{a.role}</small>
                        </span>
                      </button>
                    ))}
                    {rounds
                      .filter((r) => r.date <= day())
                      .map((r) => (
                        <button
                          key={r.id}
                          onClick={() => {
                            setSelected(r.application.id);
                            setReminders(false);
                          }}
                        >
                          <CalendarDays size={17} />
                          <span>
                            {r.title}
                            <small>
                              {r.application.company} · {formatDate(r.date)}
                            </small>
                          </span>
                        </button>
                      ))}
                    {dueBoards.map((b) => (
                      <button key={b.id} onClick={() => navigate("Job boards")}>
                        <JobBoardsIcon size={17} />
                        <span>
                          Check {b.name}
                          <small>Ready for your next check-in</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </header>
          {detail && (
            <main className="workspace-content application-detail">
              {detail}
            </main>
          )}
          <main className="workspace-content" hidden={Boolean(current)}>
            <div className="page-heading">
              <div>
                <h1
                  className="workspace-title"
                  ref={(node) => {
                    headingRef.current = node;
                  }}
                  tabIndex={-1}
                >
                  {company ||
                    (page === "Overview" ? "Job search overview" : page)}
                </h1>
              </div>
              {["Overview", "Applications", "Companies"].includes(page) &&
                !(page === "Overview" && showFirstApplication) && (
                  <button
                    className="button primary"
                    onClick={() => setModal("application")}
                  >
                    <Plus size={17} />
                    Add application
                  </button>
                )}
              {page === "Job boards" && (
                <button
                  className="button primary"
                  onClick={() => setModal("board")}
                >
                  <Plus size={17} />
                  Add job board
                </button>
              )}
            </div>
            {page === "Overview" && (
              <>
                {showFirstApplication && (
                  <section className="content-card workspace-first-run">
                    <div>
                      <h2>Start with one application</h2>
                      <p>
                        Save a role you’re considering or track one you’ve already applied for.
                      </p>
                    </div>
                    <div className="workspace-first-run-actions">
                      <button
                        className="button primary"
                        onClick={() => setModal("application")}
                      >
                        <Plus size={17} /> Add your first application
                      </button>
                      <button
                        className="text-button"
                        onClick={() => {
                          navigate("Settings");
                          requestAnimationFrame(() =>
                            dataHeadingRef.current?.focus(),
                          );
                        }}
                      >
                        Restore a backup
                      </button>
                    </div>
                  </section>
                )}
                <div className="stats">
                  {[
                    {
                      label: "Active applications",
                      value: applications.filter(active).length,
                      icon: BriefcaseBusiness,
                      detail: applications.length
                        ? `Of ${applications.length} total`
                        : undefined,
                      tone: "green",
                      onClick: () => navigate("Applications"),
                    },
                    {
                      label: "Interviews ahead",
                      value: rounds.length,
                      icon: CalendarDays,
                      detail: rounds[0]
                        ? `Next up ${formatDate(rounds[0].date)}`
                        : "Nothing scheduled yet",
                      tone: "purple",
                      onClick: () => navigate("Interviews"),
                    },
                    {
                      label: "Offers received",
                      value: offerCount,
                      icon: CheckCheck,
                      tone: "amber",
                      onClick: () => {
                        navigate("Applications");
                        if (offerCount) setTab("Offers");
                      },
                    },
                    {
                      label: "Follow-ups due",
                      value: followups.length,
                      icon: Clock3,
                      tone: "blue",
                      onClick: () => {
                        navigate("Applications");
                        setTab("Follow-ups");
                      },
                    },
                  ].map(
                    ({ label, value, icon: Icon, detail: sub, tone, onClick }) => (
                      <button className="stat" key={label} onClick={onClick}>
                        <div className="stat-top">
                          <span>{label}</span>
                          <Icon size={17} className={tone} />
                        </div>
                        <strong>{value}</strong>
                        {sub && <small>{sub}</small>}
                      </button>
                    ),
                  )}
                </div>
                <div className="overview-grid">
                  <section className="upcoming-card">
                    <div className="section-title">
                      <h2>
                        <CalendarDays size={17} />
                        Interview schedule
                      </h2>
                      <button
                        className="text-button"
                        onClick={() => navigate("Interviews")}
                      >
                        View schedule <ChevronRight size={14} />
                      </button>
                    </div>
                    {rounds.length ? (
                      rounds.slice(0, 2).map((r) => (
                        <div className="dashboard-round-row" key={r.id}>
                          <button
                            className="upcoming-row"
                            onClick={() => setSelected(r.application.id)}
                          >
                            <div className="date-block">
                              <span>
                                {new Date(
                                  `${r.date}T12:00:00`,
                                ).toLocaleDateString("en-US", {
                                  month: "short",
                                })}
                              </span>
                              <strong>{r.date.slice(8, 10)}</strong>
                            </div>
                            <div className="upcoming-info">
                              <strong>{r.title}</strong>
                              <span>
                                <Logo name={r.application.company} />
                                <span>
                                  {r.application.company} · {r.application.role}
                                </span>
                              </span>
                            </div>
                            <span className="round-label">
                              {r.date < day()
                                ? "Overdue"
                                : r.date === day()
                                  ? "Today"
                                  : r.date === day(1)
                                    ? "Tomorrow"
                                    : new Date(
                                        `${r.date}T12:00:00`,
                                      ).toLocaleDateString("en-US", {
                                        weekday: "long",
                                      })}
                            </span>
                            <ChevronRight size={16} />
                          </button>
                          <RoundStatusSelect
                            round={r}
                            onChange={(status) =>
                              updateRoundStatus(r.application, r.id, status)
                            }
                          />
                        </div>
                      ))
                    ) : (
                      <div className="compact-empty">
                        Your upcoming interviews will appear here.
                      </div>
                    )}
                  </section>
                  <section className="followup-card">
                    <div className="section-title">
                      <h2>
                        <Clock3 size={17} />
                        Follow-ups due
                      </h2>
                      {followups.length > 0 && (
                        <button
                          className="text-button"
                          onClick={() => {
                            navigate("Applications");
                            setTab("Follow-ups");
                          }}
                        >
                          View all <ChevronRight size={14} />
                        </button>
                      )}
                    </div>
                    {followups.length ? (
                      followups.slice(0, 2).map((a) => (
                        <button
                          className="followup-row"
                          key={a.id}
                          onClick={() => setSelected(a.id)}
                        >
                          <Logo name={a.company} />
                          <span>
                            <strong>{a.company}</strong>
                            <small>{a.role}</small>
                          </span>
                          <span className="followup-age">
                            Applied {formatDate(a.applied)}
                          </span>
                          <ChevronRight size={15} />
                        </button>
                      ))
                    ) : (
                      <div className="compact-empty">No follow-ups due.</div>
                    )}
                  </section>
                </div>
                {!showFirstApplication && table}
              </>
            )}
            {page === "Applications" && table}
            {page === "Interviews" && (
              <section className="content-card">
                <div className="section-title">
                  <h2>
                    Upcoming rounds{" "}
                    <span className="count">{rounds.length}</span>
                  </h2>
                </div>
                {rounds.length ? (
                  rounds.map((r) => (
                    <div className="dashboard-round-row" key={r.id}>
                      <button
                        className="schedule-row"
                        onClick={() => setSelected(r.application.id)}
                      >
                        <div className="date-block">
                          <span>
                            {new Date(`${r.date}T12:00:00`).toLocaleDateString(
                              "en-US",
                              { month: "short" },
                            )}
                          </span>
                          <strong>{r.date.slice(8, 10)}</strong>
                        </div>
                        <Logo name={r.application.company} />
                        <div>
                          <strong>{r.title}</strong>
                          <p>
                            {r.application.company} · {r.application.role}
                          </p>
                        </div>
                        <span className={r.date < day() ? "due" : "muted"}>
                          {r.date < day() ? "Overdue" : "Upcoming"}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                      <RoundStatusSelect
                        round={r}
                        onChange={(status) =>
                          updateRoundStatus(r.application, r.id, status)
                        }
                      />
                    </div>
                  ))
                ) : (
                  <Empty
                    icon={CalendarDays}
                    title="Room for your next conversation"
                    text="Add a round to an application and it’ll appear on this schedule."
                    action={
                      <button
                        className="button"
                        onClick={() => {
                          if (applications.length) navigate("Applications");
                          else setModal("application");
                        }}
                      >
                        {applications.length
                          ? "View applications"
                          : "Add an application"}
                      </button>
                    }
                  />
                )}
              </section>
            )}
            {page === "Companies" &&
              (company ? (
                <>
                  <button
                    className="text-button back-link"
                    onClick={() => setCompany(null)}
                  >
                    <ChevronLeft size={15} />
                    All companies
                  </button>
                  <section className="content-card company-overview">
                    <Logo name={company} />
                    <div>
                      <h2>{company}</h2>
                      <p>
                        {store.companies.find((c) => c.name === company)
                          ?.domain || "Add company details below"}
                      </p>
                    </div>
                  </section>
                  <section className="content-card company-fields">
                    <CompanyBranding
                      company={
                        store.companies.find((entry) => entry.name === company) || {
                          name: company,
                          domain: "",
                          overview: "",
                          notes: "",
                        }
                      }
                      onSave={(patch) => updateCompany(company, patch)}
                    />
                    {(["overview", "notes"] as const).map((field) => (
                      <label key={field}>
                        {field === "overview"
                          ? "Company overview"
                          : "Company notes"}
                        <textarea
                          rows={3}
                          key={`${company}-${field}-${store.companies.find((c) => c.name === company)?.[field] ?? ""}`}
                          defaultValue={
                            store.companies.find((c) => c.name === company)?.[
                              field
                            ] || ""
                          }
                          placeholder="What would you like to remember?"
                          onBlur={(e) => {
                            const currentVal =
                              store.companies.find((c) => c.name === company)?.[field] || "";
                            if (e.target.value !== currentVal) {
                              updateCompany(company, { [field]: e.target.value });
                            }
                          }}
                        />
                      </label>
                    ))}
                  </section>
                  {table}
                </>
              ) : (
                <>
                  <label className="search company-search">
                    <Search size={17} />
                    <input
                      placeholder="Find a company…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      aria-label="Find a company"
                    />
                  </label>
                  <div className="company-grid">
                    {store.companies
                      .filter((c) =>
                        c.name.toLowerCase().includes(query.toLowerCase()),
                      )
                      .map((c) => (
                        <button
                          className="company-card"
                          key={c.name}
                          onClick={() => {
                            setCompany(c.name);
                            setQuery("");
                          }}
                        >
                          <div>
                            <Logo name={c.name} />
                            <ChevronRight size={16} />
                          </div>
                          <h2>{c.name}</h2>
                          <p>{c.domain || "Company profile"}</p>
                          <footer>
                            <span>
                              {
                                applications.filter((a) => a.company === c.name)
                                  .length
                              }{" "}
                              applications
                            </span>
                            <span>
                              {
                                applications.filter(
                                  (a) => a.company === c.name && active(a),
                                ).length
                              }{" "}
                              active
                            </span>
                          </footer>
                        </button>
                      ))}
                  </div>
                  {!store.companies.length && (
                    <Empty
                      icon={Building2}
                      title="Your future teams"
                      text="Add an application to keep the company’s details and research in one place."
                    />
                  )}
                </>
              ))}
            {page === "Job boards" && (
              <div className="board-list">
                {store.boards.map((b) => (
                  <section className="content-card board-card" key={b.id}>
                    <span className="board-icon">
                      <JobBoardsIcon size={23} />
                    </span>
                    <div>
                      <h2>
                        {b.name}{" "}
                        {safeUrl(b.url) && (
                          <a
                            href={safeUrl(b.url)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Visit ${b.name}`}
                            onClick={(e) => {
                              e.preventDefault();
                              openSafeExternal(safeUrl(b.url));
                            }}
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}
                      </h2>
                      <p>
                        {!b.checked
                          ? "Not checked yet"
                          : `Last checked ${formatDate(b.checked)}`}
                      </p>
                    </div>
                    <label className="board-frequency">
                      Check every{" "}
                      <select
                        aria-label={`Check frequency for ${b.name}`}
                        value={b.frequency}
                        onChange={(e) => {
                          const frequency = Number(e.target.value);
                          setStore((s) => ({
                            ...s,
                            boards: s.boards.map((x) =>
                              x.id === b.id ? { ...x, frequency } : x,
                            ),
                          }));
                          if (hasDesktop && window.hound?.updateParityBoard) {
                            void runMutation(async () => {
                              await window.hound!.updateParityBoard(b.id, { frequency });
                              await refreshWorkspace();
                            });
                          }
                        }}
                      >
                        {[1, 2, 3, 7, 14].map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? "day" : "days"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className={clsx(
                        "button",
                        !dueBoards.some((x) => x.id === b.id) &&
                          "checked-button",
                      )}
                      onClick={() => {
                        const checked = day();
                        setStore((s) => ({
                          ...s,
                          boards: s.boards.map((x) =>
                            x.id === b.id ? { ...x, checked } : x,
                          ),
                        }));
                        if (hasDesktop && window.hound?.updateParityBoard) {
                          void runMutation(async () => {
                            await window.hound!.updateParityBoard(b.id, { checked });
                            await refreshWorkspace();
                          });
                        }
                        setToast(`${b.name} marked as checked`);
                      }}
                    >
                      <Check size={16} />
                      {dueBoards.some((x) => x.id === b.id)
                        ? "Mark checked"
                        : "Checked"}
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Remove ${b.name}`}
                      onClick={() => {
                        if (confirm(`Remove ${b.name}?`)) {
                          setStore((s) => ({
                            ...s,
                            boards: s.boards.filter((x) => x.id !== b.id),
                          }));
                          if (hasDesktop && window.hound?.deleteParityBoard) {
                            void runMutation(async () => {
                              await window.hound!.deleteParityBoard(b.id);
                              await refreshWorkspace();
                            });
                          }
                        }
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </section>
                ))}
                {!store.boards.length && (
                  <Empty
                    icon={JobBoardsIcon}
                    title="Build your search routine"
                    text="Add a site you check for jobs and Hound will show when it’s time to look again."
                  />
                )}
              </div>
            )}
            {page === "Settings" && (
              <SettingsView
                store={store}
                setStore={setStore}
                updateSettings={updateSettings}
                refreshWorkspace={refreshWorkspace}
                hasDesktop={hasDesktop}
                notify={setToast}
                workspaceTime={workspaceTime}
                dataHeadingRef={dataHeadingRef}
              />
            )}
          </main>
        </div>
        {modal && (
          <Dialog
            title={
              modal === "application" ? "Add application" : "Add job board"
            }
            description={
              modal === "application"
                ? showFirstApplication
                  ? "Company and role are required. Choose Applied if you’ve already applied."
                  : "Company and role are required."
                : "Set how often you want a check-in reminder."
            }
            onClose={() => setModal(null)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                if (modal === "application") {
                  void addApplication(d);
                } else {
                  const name = String(d.get("name") || "").trim();
                  const url = String(d.get("url") || "").trim();
                  const frequency = Number(d.get("frequency") || 1);
                  if (!name) return;
                  if (hasDesktop && window.hound?.createParityBoard) {
                    void runMutation(async () => {
                      await window.hound!.createParityBoard({ name, url, frequency });
                      await refreshWorkspace();
                      setModal(null);
                      setToast("Job board added");
                    });
                  } else {
                    const b: Board = {
                      id: crypto.randomUUID(),
                      name,
                      url,
                      frequency,
                      checked: "",
                    };
                    setStore((s) => ({ ...s, boards: [...s.boards, b] }));
                    setModal(null);
                    setToast("Job board added");
                  }
                }
              }}
            >
              {modal === "application" ? (
                <>
                  <label>
                    Company <span className="required">*</span>
                    <CompanySelect
                      companies={store.companies}
                      applications={applications}
                      initialValue={page === "Companies" && company ? company : ""}
                    />
                  </label>
                  <label>
                    Role <span className="required">*</span>
                    <input
                      name="role"
                      required
                      maxLength={160}
                      placeholder="e.g. Product Designer"
                    />
                  </label>
                  <ApplicationStatusFields firstRun={showFirstApplication} />
                  <details>
                    <summary>
                      More details <Plus size={14} />
                    </summary>
                    <div className="form-grid">
                      <label>
                        Location
                        <LocationSelect country={store.settings.country} />
                      </label>
                      <label>
                        Employment type
                        <select name="employment">
                          <option>Full-time</option>
                          <option>Internship</option>
                          <option>Contract</option>
                          <option>Part-time</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      Source
                      <SourceSelect />
                    </label>
                    <label>
                      Posting URL
                      <input name="url" type="url" placeholder="https://…" />
                    </label>
                  </details>
                </>
              ) : (
                <>
                  <label>
                    Name
                    <input
                      name="name"
                      required
                      maxLength={120}
                      placeholder="e.g. Wellfound"
                      autoFocus
                    />
                  </label>
                  <label>
                    Website
                    <input
                      name="url"
                      type="url"
                      required
                      placeholder="https://…"
                    />
                  </label>
                  <label>
                    Check every
                    <select name="frequency" defaultValue="1">
                      {[1, 2, 3, 7, 14].map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? "day" : "days"}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <div className="dialog-footer">
                <button
                  type="button"
                  className="button"
                  onClick={() => setModal(null)}
                >
                  Cancel
                </button>
                <button className="button primary" type="submit">
                  <Plus size={16} />
                  {modal === "application" ? "Add application" : "Add board"}
                </button>
              </div>
            </form>
          </Dialog>
        )}
        {notification ||
          (inactivityReview && !modal && !mobile && (
            <div className="toast inactivity-toast">
              <div role="status">
                <strong>No update in two months</strong>
                <p>
                  Mark {inactivityReview.role} at {inactivityReview.company} as
                  Ghosted and move it to Archived?
                </p>
              </div>
              <div className="inactivity-toast-actions">
                <button
                  className="button small"
                  type="button"
                  onClick={() =>
                    resolveInactivityReview(inactivityReview, false)
                  }
                >
                  Keep active
                </button>
                <button
                  className="button primary small"
                  type="button"
                  onClick={() =>
                    resolveInactivityReview(inactivityReview, true)
                  }
                >
                  Archive as ghosted
                </button>
              </div>
            </div>
          ))}
      </div>
      {saveError && (
        <div className="workspace-save-status" role="alert">
          <span>{saveError.message}</span>
          {saveError.retry && (
            <button
              type="button"
              className="button small"
              onClick={() => void saveError.retry?.()}
            >
              Retry
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss error"
            onClick={() => setSaveError(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </CompanyDirectory.Provider>
  );
}
