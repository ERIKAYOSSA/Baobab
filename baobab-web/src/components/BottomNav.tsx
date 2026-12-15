import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { TreePine, Compass, Bell, User, MessageCircle, LogIn, LogOut } from "lucide-react";
import { tr, useI18n } from "../lib/i18n/I18nProvider";
import { useAuth } from "../lib/auth/AuthProvider";
import { getChatUnread, getNotifications, logout } from "../lib/api";
import { countUnseenReplies } from "../lib/notificationsSeen";
import { subscribeChat } from "../lib/chatStream";
import { toast } from "sonner";

type Tab = {
  to: "/tree" | "/discover" | "/chat" | "/notifications" | "/me";
  label: string;
  icon: typeof TreePine;
};

export function BottomNav() {
  const { pathname } = useLocation();
  const { t } = useI18n();
  const { isAuthenticated, useMocks, person, clearSession } = useAuth();
  const navigate = useNavigate();

  const fullName = person ? `${person.firstName} ${person.lastName}`.trim() : "";
  const initials = person ? `${person.firstName?.[0] ?? ""}${person.lastName?.[0] ?? ""}`.toUpperCase() || "?" : "?";

  const signOut = async () => {
    try {
      if (!useMocks) await logout();
    } catch {
      /* ignore : on déconnecte quand même cet appareil */
    }
    clearSession();
    toast.success(tr("Déconnecté"));
    navigate("/onboarding");
  };
  const [pendingCount, setPendingCount] = useState(0);
  const [chatCount, setChatCount] = useState(0);

  const tabs: Tab[] = [
    { to: "/discover", label: t("nav.discover"), icon: Compass },
    { to: "/chat", label: tr("Discussions"), icon: MessageCircle },
    { to: "/tree", label: t("nav.tree"), icon: TreePine },
    { to: "/notifications", label: t("nav.notifications"), icon: Bell },
    { to: "/me", label: t("nav.me"), icon: User },
  ];

  useEffect(() => {
    if (useMocks || !isAuthenticated) {
      setPendingCount(0);
      setChatCount(0);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void getNotifications()
        .then((res) => {
          if (cancelled) return;
          // Demandes à approuver + réponses à mes demandes pas encore vues.
          setPendingCount(
            (res.data.summary.pendingApprovalsCount ?? 0) +
              (res.data.summary.suggestionsCount ?? 0) +
              (res.data.summary.originMatchesCount ?? 0) +
              countUnseenReplies(res.data.myRequests),
          );
        })
        .catch(() => {
          if (!cancelled) setPendingCount(0);
        });
      void getChatUnread()
        .then((res) => {
          if (!cancelled) setChatCount(res.data.unread);
        })
        .catch(() => {
          if (!cancelled) setChatCount(0);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [isAuthenticated, useMocks, pathname]);

  // Pastilles et alertes mises à jour dès qu'un message ou une demande arrive.
  useEffect(() => {
    if (useMocks || !isAuthenticated) return;
    return subscribeChat((event) => {
      if (event.type === "notify") {
        void getNotifications()
          .then((res) =>
            setPendingCount(
              (res.data.summary.pendingApprovalsCount ?? 0) +
                (res.data.summary.suggestionsCount ?? 0) +
                (res.data.summary.originMatchesCount ?? 0) +
                countUnseenReplies(res.data.myRequests),
            ),
          )
          .catch(() => undefined);
        if (event.kind === "origin_match") {
          toast(tr("Nouvelle information dans tes recherches"), { description: tr("Ouvre Profil › Retrouver un parent ou un enfant.") });
        }
        if (event.kind === "link_suggestion") {
          toast(tr("Un proche a peut-être un lien avec toi"), { description: tr("Ouvre tes notifications pour répondre.") });
        }
        if (event.kind === "approval_required") {
          toast(tr("Nouvelle demande de lien"), { description: tr("Ouvre tes notifications pour répondre.") });
        } else if (event.kind === "request_updated" && event.status === "approved" && event.finalized) {
          toast.success(tr("Un lien familial vient d'être confirmé"));
        } else if (event.kind === "request_updated" && event.status === "rejected") {
          toast(tr("Une de tes demandes a été refusée"));
        }
        return;
      }
      void getChatUnread()
        .then((res) => setChatCount(res.data.unread))
        .catch(() => undefined);
    });
  }, [isAuthenticated, useMocks]);

  const sidebarOrder: Tab["to"][] = ["/tree", "/discover", "/chat", "/notifications", "/me"];
  const sidebarTabs = sidebarOrder.map((to) => tabs.find((tab) => tab.to === to)).filter((x): x is Tab => Boolean(x));

  return (
    <>
      {/* Ordinateur : menu fixe à gauche */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-border bg-card px-3 py-5 lg:flex">
        <p className="mb-6 px-3 font-display text-2xl text-foreground">Baobab</p>
        <nav className="flex flex-1 flex-col gap-1">
          {sidebarTabs.map((tab) => {
            const active = pathname.startsWith(tab.to);
            const Icon = tab.icon;
            const badge = active ? 0 : tab.to === "/notifications" ? pendingCount : tab.to === "/chat" ? chatCount : 0;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
                <span className="flex-1">{tab.label}</span>
                {badge > 0 ? (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-accent-foreground">
                    {badge > 9 ? "9+" : badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        {/* Compte : photo, nom, connexion / déconnexion */}
        <div className="mt-3 border-t border-border pt-3">
          {isAuthenticated && person ? (
            <>
              <button
                type="button"
                onClick={() => navigate("/me")}
                aria-label={tr("Mon profil")}
                className="flex w-full min-w-0 items-center gap-3 rounded-xl p-2 text-left hover:bg-muted"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-sm font-semibold text-primary">
                  {person.photoUrl ? <img src={person.photoUrl} alt="" className="h-full w-full object-cover" /> : initials}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{fullName}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="mt-1 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <LogOut className="h-5 w-5" strokeWidth={1.8} />
                {tr("Se déconnecter")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate("/login")}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              <LogIn className="h-5 w-5" strokeWidth={1.8} />
              {tr("Se connecter")}
            </button>
          )}
        </div>
      </aside>

    <nav className="pointer-events-auto fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] lg:hidden">
      <div className="flex items-stretch justify-between rounded-3xl border border-border bg-card/95 p-1.5 shadow-[0_8px_32px_-8px_rgba(41,21,8,0.22)] backdrop-blur">
        {tabs.map((tab) => {
          const active = pathname.startsWith(tab.to);
          const Icon = tab.icon;
          const badge = active ? 0 : tab.to === "/notifications" ? pendingCount : tab.to === "/chat" ? chatCount : 0;
          if (tab.to === "/tree") {
            // Onglet central : plus grand, en relief au-dessus de la barre.
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className="group relative -mt-7 flex min-h-11 flex-[1.25] flex-col items-center justify-end gap-0.5 pb-1 text-[12px] font-semibold"
              >
                <span
                  className={`flex h-16 w-16 items-center justify-center rounded-full border-4 border-background shadow-[0_8px_20px_-6px_rgba(41,21,8,0.45)] transition active:scale-95 ${
                    active ? "bg-primary text-primary-foreground" : "bg-primary/90 text-primary-foreground"
                  }`}
                >
                  <Icon className="h-8 w-8" strokeWidth={2.2} />
                </span>
                <span className={active ? "text-primary" : "text-foreground"}>{tab.label}</span>
              </NavLink>
            );
          }
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={`group relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-[11px] font-medium transition ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
                {badge > 0 ? (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground">
                    {badge > 9 ? "9+" : badge}
                  </span>
                ) : null}
              </div>
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
    </>
  );
}
