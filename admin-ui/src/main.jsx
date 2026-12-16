import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  MessageSquareText,
  PackageCheck,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  X
} from "lucide-react";

const navigation = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "campaigns", label: "Campaigns", icon: MessageSquareText },
  { id: "messages", label: "Send messages", icon: Send },
  { id: "orders", label: "COD orders", icon: PackageCheck },
  { id: "settings", label: "System", icon: Settings2 }
];

const logoUrl = "https://daivikvastram.com/cdn/shop/files/Fixed_Logo.png?v=1778159991&width=375";

const templates = [
  { value: "mata_rani_new_collections", label: "Mata Rani collection" },
  { value: "laddu_gopal_dress", label: "Laddu Gopal dress" },
  { value: "laddu_gopal_woollen_dress", label: "Laddu Gopal woollen dress" }
];

async function api(url, token, options = {}) {
  const headers = {
    ...options.headers,
    Authorization: `Bearer ${token}`
  };
  let body = options.body;

  if (body && typeof body !== "string") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }

  const response = await fetch(url, { ...options, headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event("daivik-admin-unauthorized"));
    }
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function loadAdminData(token) {
  const [overview, campaignData, orderData] = await Promise.all([
    api("/admin/api/overview", token),
    api("/admin/api/campaigns", token),
    api("/admin/api/orders", token)
  ]);
  return {
    overview,
    campaigns: campaignData.campaigns || [],
    orders: orderData.orders || []
  };
}

function parseContacts(text) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const values = line.split(",").map(value => value.trim());
      return { phone: values.shift(), bodyParams: values.filter(Boolean) };
    });
}

function formatDate(value, options = { dateStyle: "medium" }) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, options);
}

function StatusBadge({ value }) {
  const status = value || "pending";
  const positive = ["confirmed", "completed", "ready"].includes(status);
  const style = positive
    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/10"
    : "bg-amber-50 text-amber-700 ring-amber-600/10";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ring-1 ring-inset ${style}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status.replaceAll("_", " ")}
    </span>
  );
}

function Field({ label, children, className = "" }) {
  return (
    <label className={`grid gap-2 ${className}`}>
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-55";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-wait disabled:opacity-50";

function AdminApp() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loginError, setLoginError] = useState("");
  const [activePage, setActivePage] = useState("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [overview, setOverview] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [orders, setOrders] = useState([]);
  const [toast, setToast] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingCampaign, setSendingCampaign] = useState("");
  const [sending, setSending] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [sendMode, setSendMode] = useState("test");

  const notify = useCallback((message, isError = false) => {
    setToast({ message, isError });
    window.setTimeout(() => setToast(null), 3600);
  }, []);

  const refreshData = useCallback(async (accessToken = token) => {
    const data = await loadAdminData(accessToken);
    setOverview(data.overview);
    setCampaigns(data.campaigns);
    setOrders(data.orders);
    return data;
  }, [token]);

  const signIn = useCallback(async (candidate) => {
    const cleanedToken = candidate.trim();
    if (!cleanedToken) return;

    setLoginError("");
    setBooting(true);
    try {
      const data = await loadAdminData(cleanedToken);
      sessionStorage.setItem("daivikAdminToken", cleanedToken);
      setToken(cleanedToken);
      setOverview(data.overview);
      setCampaigns(data.campaigns);
      setOrders(data.orders);
      setAuthenticated(true);
    } catch (error) {
      setLoginError(error.message);
      if (error.status === 401) sessionStorage.removeItem("daivikAdminToken");
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    const savedToken = sessionStorage.getItem("daivikAdminToken");
    if (savedToken) {
      signIn(savedToken);
    } else {
      setBooting(false);
    }
  }, [signIn]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshData();
    } catch (error) {
      if (error.status === 401) signOut();
      notify(error.message, true);
    } finally {
      setRefreshing(false);
    }
  };

  function signOut() {
    sessionStorage.removeItem("daivikAdminToken");
    setToken("");
    setTokenInput("");
    setAuthenticated(false);
    setOverview(null);
  }

  useEffect(() => {
    const handleUnauthorized = () => signOut();
    window.addEventListener("daivik-admin-unauthorized", handleUnauthorized);
    return () => window.removeEventListener("daivik-admin-unauthorized", handleUnauthorized);
  }, []);

  async function handleCampaignCreate(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setCreatingCampaign(true);
    try {
      await api("/admin/api/campaigns", token, {
        method: "POST",
        body: {
          name: values.get("name"),
          contacts: parseContacts(String(values.get("contacts") || "")),
          templateName: values.get("templateName"),
          imageUrl: values.get("imageUrl") || undefined
        }
      });
      form.reset();
      await refreshData();
      notify("Campaign saved.");
    } catch (error) {
      notify(error.message, true);
    } finally {
      setCreatingCampaign(false);
    }
  }

  async function handleCampaignSend(campaignId) {
    if (!window.confirm("Send this campaign to all saved contacts?")) return;
    setSendingCampaign(campaignId);
    try {
      await api(`/admin/api/campaigns/${encodeURIComponent(campaignId)}/send`, token, {
        method: "POST",
        body: {}
      });
      await refreshData();
      notify("Campaign processing completed.");
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSendingCampaign("");
    }
  }

  async function handleMessageSend(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const templateName = String(values.get("templateName") || "");
    const imageUrl = values.get("imageUrl") || undefined;
    setSending(true);

    try {
      if (sendMode === "test") {
        const bodyParams = String(values.get("bodyParams") || "")
          .split(",")
          .map(value => value.trim())
          .filter(Boolean);
        const result = await api("/bulk/test", token, {
          method: "POST",
          body: { phone: values.get("phone"), bodyParams, templateName, imageUrl }
        });
        notify(result.message || "Test message accepted.");
      } else {
        const contacts = parseContacts(String(values.get("contacts") || ""));
        const campaignName = String(values.get("campaignName") || "").trim();
        const result = await api("/bulk/send", token, {
          method: "POST",
          body: {
            contacts,
            templateName,
            imageUrl,
            campaignName: campaignName || undefined,
            saveCampaign: values.get("saveCampaign") === "on"
          }
        });
        notify(result.message || "Messages added to queue.");
      }
      await refreshData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSending(false);
    }
  }

  async function handleClearQueue() {
    if (!window.confirm("Clear all pending messages from this server's queue?")) return;
    try {
      const result = await api("/bulk/clear", token, { method: "POST", body: {} });
      notify(result.message || "Pending queue cleared.");
      await refreshData();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function handleOrderStatus(orderId, status) {
    try {
      await api(`/admin/api/orders/${encodeURIComponent(orderId)}/status`, token, {
        method: "PATCH",
        body: { status }
      });
      setOrders(current => current.map(order => order.id === orderId ? { ...order, status } : order));
      notify("Order status updated.");
    } catch (error) {
      notify(error.message, true);
    }
  }

  const pageTitle = navigation.find(item => item.id === activePage)?.label || "Overview";

  if (booting) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f5f7f2]">
        <LoaderCircle className="animate-spin text-emerald-700" size={28} />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <main className="grid min-h-screen place-items-center bg-[radial-gradient(circle_at_20%_5%,#e5f1e7,transparent_40%),#f5f7f2] p-5">
        <form
          className="w-full max-w-[420px] rounded-3xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-900/5 sm:p-10"
          onSubmit={event => {
            event.preventDefault();
            signIn(tokenInput);
          }}
        >
          <img alt="Daivik Vastram" className="h-20 w-full rounded-2xl bg-white object-contain p-1" src={logoUrl} />          
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">Sign in to manage campaigns, messages, the queue, and COD orders.</p>
          <Field label="Admin access token" className="mt-7">
            <input
              autoComplete="current-password"
              className={inputClass}
              onChange={event => setTokenInput(event.target.value)}
              placeholder="Enter your ADMIN_TOKEN"
              required
              type="password"
              value={tokenInput}
            />
          </Field>
          {loginError && <p className="mt-3 flex items-start gap-2 text-sm text-red-600"><AlertCircle className="mt-0.5 shrink-0" size={16} />{loginError}</p>}
          <button className={`${primaryButton} mt-5 w-full`} type="submit">
            Open admin panel <ArrowUpRight size={16} />
          </button>
          <p className="mt-5 text-xs leading-5 text-slate-400">Set <code className="rounded bg-slate-100 px-1 py-0.5">ADMIN_TOKEN</code> in your server environment before signing in.</p>
        </form>
      </main>
    );
  }

  const integrationNames = {
    whatsapp: "WhatsApp Cloud API",
    shopify: "Shopify Admin API",
    firebase: "Firebase Firestore"
  };

  return (
    <div className="flex min-h-screen bg-[#f5f7f2] text-slate-800">
      {mobileSidebarOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/30 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          type="button"
        />
      )}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col border-r border-slate-200 bg-white px-4 py-5 transition-all duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 ${sidebarCollapsed ? "md:w-[76px] md:flex-[0_0_76px]" : "md:w-[248px] md:flex-[0_0_248px]"} ${mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className={`mb-7 flex items-center gap-3 ${sidebarCollapsed ? "md:flex-col md:gap-3" : ""}`}>
          <img alt="Daivik Vastram" className="h-20 w-full shrink-0 rounded-xl bg-white object-contain p-1" src={logoUrl} />
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1 md:block">             
            </div>
          )}
          <button
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 md:grid"
            onClick={() => setSidebarCollapsed(value => !value)}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            type="button"
          >
            {sidebarCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
          <button
            aria-label="Close navigation"
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 md:hidden"
            onClick={() => setMobileSidebarOpen(false)}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        {!sidebarCollapsed && <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Workspace</p>}
        <nav className="grid gap-1" aria-label="Main navigation">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              aria-current={activePage === id ? "page" : undefined}
              aria-label={label}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${activePage === id ? "bg-emerald-50 text-emerald-800" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"} ${sidebarCollapsed ? "md:justify-center md:px-2" : ""}`}
              key={id}
              onClick={() => {
                setActivePage(id);
                setMobileSidebarOpen(false);
              }}
              title={sidebarCollapsed ? label : undefined}
              type="button"
            >
              <Icon className="shrink-0" size={18} strokeWidth={2} />
              {!sidebarCollapsed && <span>{label}</span>}
            </button>
          ))}
        </nav>

        {!sidebarCollapsed && (
          <div className="mt-auto rounded-2xl bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold text-slate-700"><ShieldCheck size={15} className="text-emerald-700" />Private admin access</div>
            <p className="text-[11px] leading-5 text-slate-500">Actions require your admin token.</p>
          </div>
        )}
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-7 lg:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-label="Open navigation"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 md:hidden"
              onClick={() => setMobileSidebarOpen(true)}
              type="button"
            >
              <Menu size={18} />
            </button>
            <h1 className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">{pageTitle}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">{overview?.environment || "development"} environment</span>
            <button className={secondaryButton} disabled={refreshing} onClick={refresh} type="button">
              <RefreshCw className={refreshing ? "animate-spin" : ""} size={15} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button className={secondaryButton} onClick={signOut} title="Sign out" type="button">
              <LogOut size={15} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] p-4 sm:p-7 lg:p-9">
          {activePage === "dashboard" && (
            <Dashboard
              campaigns={campaigns}
              integrationNames={integrationNames}
              overview={overview}
              orders={orders}
              onNavigate={setActivePage}
            />
          )}
          {activePage === "campaigns" && (
            <CampaignsPage
              campaigns={campaigns}
              creating={creatingCampaign}
              onCreate={handleCampaignCreate}
              onSend={handleCampaignSend}
              sendingCampaign={sendingCampaign}
            />
          )}
          {activePage === "messages" && (
            <MessagesPage
              onClearQueue={handleClearQueue}
              onSubmit={handleMessageSend}
              overview={overview}
              sendMode={sendMode}
              sending={sending}
              setSendMode={setSendMode}
            />
          )}
          {activePage === "orders" && <OrdersPage orders={orders} onStatusChange={handleOrderStatus} />}
          {activePage === "settings" && (
            <SettingsPage integrationNames={integrationNames} integrations={overview?.integrations || {}} />
          )}
        </main>
      </div>

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl ${toast.isError ? "bg-red-700" : "bg-slate-900"}`} role="status">
          {toast.isError ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          {toast.message}
        </div>
      )}
    </div>
  );
}

function PageHeading({ title, description, action }) {
  return (
    <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h2>
        <p className="mt-1.5 text-sm text-slate-500">{description}</p>
      </div>
      {action}
    </div>
  );
}

function Card({ children, className = "" }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>{children}</section>;
}

function StatCard({ label, value, foot, icon: Icon, tone = "emerald" }) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700",
    blue: "bg-blue-50 text-blue-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700"
  };
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-500">{label}</p>
          <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
          <p className="mt-1 text-[11px] text-slate-400">{foot}</p>
        </div>
        <div className={`grid h-9 w-9 place-items-center rounded-xl ${tones[tone]}`}><Icon size={18} /></div>
      </div>
    </Card>
  );
}

function SectionTitle({ title, description, action }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {description && <p className="mt-1 text-xs text-slate-400">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ children }) {
  return <div className="grid min-h-28 place-items-center px-4 text-center text-sm text-slate-400">{children}</div>;
}

function Dashboard({ campaigns, integrationNames, overview, orders, onNavigate }) {
  const queue = overview?.queue || {};
  const integrations = overview?.integrations || {};
  return (
    <>
      <PageHeading title="Good to see you" description="Here’s the current pulse of your WhatsApp operations." />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Messages in queue" value={queue.queueSize || 0} foot={queue.isProcessing ? "Processing messages" : "Queue is idle"} icon={Activity} />
        <StatCard label="Campaigns saved" value={campaigns.length} foot="Most recent 50" icon={MessageSquareText} tone="blue" />
        <StatCard label="COD orders" value={orders.length} foot="Most recent 100" icon={PackageCheck} tone="amber" />
        <StatCard label="Server status" value="Online" foot={`Updated ${formatDate(overview?.serverTime, { hour: "numeric", minute: "2-digit" })}`} icon={CheckCircle2} tone="violet" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.3fr_.7fr]">
        <Card>
          <SectionTitle
            title="Queue activity"
            description="Messages waiting to be processed on this server."
            action={<button className={secondaryButton} onClick={() => onNavigate("messages")} type="button"><Send size={14} />Send messages</button>}
          />
          {queue.queue?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[400px] text-left text-xs">
                <thead className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-3 py-2.5 font-bold">Phone</th><th className="px-3 py-2.5 font-bold">Status</th><th className="px-3 py-2.5 font-bold">Added</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {queue.queue.slice(0, 8).map((job, index) => (
                    <tr key={`${job.phone}-${job.addedAt}-${index}`}>
                      <td className="px-3 py-3 font-semibold text-slate-700">{job.phone}</td>
                      <td className="px-3 py-3"><StatusBadge value={job.status} /></td>
                      <td className="px-3 py-3 text-slate-400">{formatDate(job.addedAt, { hour: "numeric", minute: "2-digit" })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState>No messages waiting in the queue.</EmptyState>}
        </Card>
        <Card>
          <SectionTitle title="Connected services" description="Configuration readiness only; credentials are hidden." />
          <IntegrationList integrationNames={integrationNames} integrations={integrations} />
        </Card>
      </div>
    </>
  );
}

function IntegrationList({ integrationNames, integrations }) {
  return (
    <div className="divide-y divide-slate-100">
      {Object.entries(integrationNames).map(([key, label]) => {
        const ready = Boolean(integrations[key]);
        return (
          <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={key}>
            <span className="text-sm font-medium text-slate-600">{label}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${ready ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {ready ? <Check size={13} /> : <CircleHelp size={13} />}
              {ready ? "Ready" : "Needs setup"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CampaignsPage({ campaigns, creating, onCreate, onSend, sendingCampaign }) {
  return (
    <>
      <PageHeading title="Campaigns" description="Save audiences and launch approved WhatsApp templates." />
      <div className="grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
        <Card className="min-w-0">
          <SectionTitle title="Saved campaigns" description="Showing the latest 50 campaigns." />
          {campaigns.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-3 py-2.5 font-bold">Campaign</th><th className="px-3 py-2.5 font-bold">Contacts</th><th className="px-3 py-2.5 font-bold">Status</th><th className="px-3 py-2.5 font-bold">Created</th><th className="px-3 py-2.5" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.map(campaign => (
                    <tr key={campaign.campaignId}>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-800">{campaign.name}</div>
                        <div className="mt-1 text-[10px] text-slate-400">{campaign.templateName || templates[0].value}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{campaign.totalContacts || 0}</td>
                      <td className="px-3 py-3"><StatusBadge value={campaign.status} /></td>
                      <td className="px-3 py-3 text-slate-400">{formatDate(campaign.createdAt, { dateStyle: "medium" })}</td>
                      <td className="px-3 py-3 text-right">
                        <button
                          className={`${primaryButton} !px-3 !py-1.5 !text-xs`}
                          disabled={campaign.status === "completed" || campaign.status === "processing" || sendingCampaign === campaign.campaignId}
                          onClick={() => onSend(campaign.campaignId)}
                          type="button"
                        >
                          {sendingCampaign === campaign.campaignId ? <LoaderCircle className="animate-spin" size={14} /> : <Play size={13} />}
                          Send
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState>No saved campaigns yet. Create one to get started.</EmptyState>}
        </Card>
        <Card>
          <SectionTitle title="Create a campaign" description="Save contacts now, send when ready." />
          <form className="grid gap-4" onSubmit={onCreate}>
            <Field label="Campaign name"><input className={inputClass} maxLength={120} name="name" placeholder="Diwali collection launch" required /></Field>
            <Field label="WhatsApp template">
              <select className={inputClass} defaultValue={templates[0].value} name="templateName">
                {templates.map(template => <option key={template.value} value={template.value}>{template.label}</option>)}
              </select>
            </Field>
            <Field label="Image URL (optional)"><input className={inputClass} name="imageUrl" placeholder="https://..." type="url" /></Field>
            <Field label="Contacts">
              <textarea className={`${inputClass} min-h-32 resize-y font-mono text-xs leading-5`} name="contacts" placeholder={"One phone number per line\nOptional: phone,parameter 1,parameter 2"} required />
              <span className="-mt-1 text-[11px] leading-5 text-slate-400">One contact per line. Optional comma-separated values after the phone are template body parameters.</span>
            </Field>
            <button className={primaryButton} disabled={creating} type="submit">
              {creating ? <LoaderCircle className="animate-spin" size={16} /> : <Plus size={16} />}
              Save campaign
            </button>
          </form>
        </Card>
      </div>
    </>
  );
}

function MessagesPage({ onClearQueue, onSubmit, overview, sendMode, sending, setSendMode }) {
  const queue = overview?.queue || {};
  return (
    <>
      <PageHeading title="Send messages" description="Test a template or enqueue a batch for this server." />
      <div className="grid gap-4 xl:grid-cols-[1fr_.7fr]">
        <Card>
          <SectionTitle title="Send WhatsApp messages" description="Send only to opted-in recipients using approved templates." />
          <div className="mb-5 flex gap-3 rounded-xl border border-amber-100 bg-amber-50/70 p-3.5 text-xs leading-5 text-amber-800">
            <AlertCircle className="mt-0.5 shrink-0" size={16} />
            Meta acceptance is not a delivery confirmation. Monitor delivery and failures through your WhatsApp webhook logs.
          </div>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <Field label="Action">
              <select className={inputClass} onChange={event => setSendMode(event.target.value)} value={sendMode}>
                <option value="test">Send one test message</option>
                <option value="bulk">Queue a bulk batch</option>
              </select>
            </Field>
            {sendMode === "test" ? (
              <>
                <Field label="Recipient phone"><input className={inputClass} inputMode="tel" name="phone" placeholder="7827284932" required /></Field>
                <Field label="Template body values (optional)"><input className={inputClass} name="bodyParams" placeholder="Name, order number" /></Field>
              </>
            ) : (
              <>
                <Field label="Contacts">
                  <textarea className={`${inputClass} min-h-32 resize-y font-mono text-xs leading-5`} name="contacts" placeholder={"One phone number per line\nOptional: phone,parameter 1"} required />
                  <span className="-mt-1 text-[11px] leading-5 text-slate-400">One phone per line; commas can separate template values.</span>
                </Field>
                <Field label="Campaign name (optional)"><input className={inputClass} name="campaignName" placeholder="Spring collection" /></Field>
                <label className="flex items-center gap-2 text-xs text-slate-500">
                  <input className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600" name="saveCampaign" type="checkbox" />
                  Save this batch as a campaign
                </label>
              </>
            )}
            <Field label="WhatsApp template">
              <select className={inputClass} defaultValue={templates[0].value} name="templateName">
                {templates.map(template => <option key={template.value} value={template.value}>{template.label}</option>)}
              </select>
            </Field>
            <Field label="Image URL override (optional)"><input className={inputClass} name="imageUrl" placeholder="https://..." type="url" /></Field>
            <button className={primaryButton} disabled={sending} type="submit">
              {sending ? <LoaderCircle className="animate-spin" size={16} /> : <Send size={16} />}
              {sendMode === "test" ? "Send test message" : "Queue bulk messages"}
            </button>
          </form>
        </Card>
        <Card className="h-fit">
          <SectionTitle title="Queue control" description="Pending messages on this running server instance." />
          <div className="mb-4 flex items-center gap-3 rounded-xl bg-slate-50 p-4">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-emerald-700 shadow-sm"><Clock3 size={18} /></div>
            <div>
              <p className="text-sm font-bold text-slate-800">{queue.queueSize || 0} pending</p>
              <p className="mt-0.5 text-xs text-slate-400">{queue.isProcessing ? "Messages are processing" : "Queue is idle"}</p>
            </div>
          </div>
          <button className="inline-flex items-center gap-2 rounded-xl border border-red-100 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100" onClick={onClearQueue} type="button">
            <Trash2 size={15} />Clear pending queue
          </button>
          <p className="mt-3 text-[11px] leading-5 text-slate-400">This cannot stop a message already being sent. Firebase Functions instances have separate in-memory queues.</p>
        </Card>
      </div>
    </>
  );
}

function OrdersPage({ orders, onStatusChange }) {
  return (
    <>
      <PageHeading title="COD orders" description="Review Shopify cash-on-delivery orders and update their stored status." />
      <Card>
        <div className="mb-4 flex gap-3 rounded-xl bg-slate-50 p-3.5 text-xs leading-5 text-slate-500">
          <AlertCircle className="mt-0.5 shrink-0 text-slate-400" size={16} />
          Changing a status updates the COD order record only. It does not send a customer message or update Shopify tags.
        </div>
        {orders.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-3 py-2.5 font-bold">Order</th><th className="px-3 py-2.5 font-bold">Customer</th><th className="px-3 py-2.5 font-bold">Phone</th><th className="px-3 py-2.5 font-bold">Amount</th><th className="px-3 py-2.5 font-bold">Status</th><th className="px-3 py-2.5 font-bold">Received</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map(order => (
                  <tr key={order.id}>
                    <td className="px-3 py-3 font-semibold text-slate-800">{order.orderName || order.id}</td>
                    <td className="px-3 py-3 text-slate-600">{order.customerName || "—"}</td>
                    <td className="px-3 py-3 text-slate-600">{order.phone || "—"}</td>
                    <td className="px-3 py-3 text-slate-600">{order.amount || "—"}</td>
                    <td className="px-3 py-3">
                      <select
                        aria-label={`Set status for ${order.orderName || order.id}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs capitalize text-slate-700 outline-none focus:border-emerald-500"
                        onChange={event => onStatusChange(order.id, event.target.value)}
                        value={order.status || "pending"}
                      >
                        {["pending", "confirmed", "cancel_requested"].map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-3 text-slate-400">{formatDate(order.createdAt, { dateStyle: "medium" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState>No COD orders found.</EmptyState>}
      </Card>
    </>
  );
}

function SettingsPage({ integrationNames, integrations }) {
  return (
    <>
      <PageHeading title="System" description="Service readiness and safe operational controls." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <SectionTitle title="Integration readiness" description="Configuration status only; secret values are never shown." />
          <IntegrationList integrationNames={integrationNames} integrations={integrations} />
        </Card>
        <Card>
          <SectionTitle title="Access & operations" />
          <p className="text-sm leading-6 text-slate-500">Manage <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">ADMIN_TOKEN</code> in your hosting environment. This panel does not store or edit API credentials.</p>
          <p className="mt-4 text-sm leading-6 text-slate-500">Queue status and pending jobs are held in memory by each server instance. Keep the same instance URL open when monitoring a batch.</p>
          <div className="mt-5 flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-800">
            <CheckCircle2 size={16} /> Admin actions are protected by bearer-token authentication.
          </div>
        </Card>
      </div>
    </>
  );
}

function Root() {
  return <AdminApp />;
}

createRoot(document.getElementById("root")).render(<Root />);
