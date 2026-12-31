"use client";

import { useState, useEffect } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter, usePathname, Link } from "@/src/i18n/navigation";
import { DashboardCustomizer } from "@/components/dashboard-customizer";
import { PdfPreview } from "@/components/pdf-preview";
import { MessageSquare, LogOut, ChevronDown } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { DeleteAccountSection } from "@/components/delete-account-section";
import { AppLayout } from "@/components/app-layout";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import {
  SettingsSectionNav,
  type SettingsSectionNavItem,
} from "@/components/settings/settings-section-nav";
import { fieldClass } from "@/lib/form-styles";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Tabs } from "@/components/ui/tabs";
import { ROUNDING_MODES } from "@/lib/rounding";
import { THEMES } from "@/lib/themes";
import { useTheme } from "@/components/theme-provider";
import { clearDeviceSession } from "@/lib/push-client";
import { persistLocale } from "@/lib/locale-preference";
import { useQueryClient } from "@tanstack/react-query";
import { cacheSavedProfile, useProfile, type Profile } from "@/hooks/use-profile";
import { CURRENCY_CODES } from "@/lib/currencies-list";
import { LoadError } from "@/components/load-error";
import { ImageUploadCard } from "@/components/settings/image-upload-card";
import { NotificationsCard } from "@/components/settings/notifications-card";
import { SessionsCard } from "@/components/settings/sessions-card";
import { PaymentsCard } from "@/components/settings/payments-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type SettingsTab = "profile" | "appearance" | "account";


export default function SettingsPage() {
  const t = useTranslations("Settings");
  const tNav = useTranslations("Nav");
  const tRounding = useTranslations("Rounding");
  const locale = useLocale();
  const isHebrew = locale !== "en";
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const queryClient = useQueryClient();
  const {
    data: loaded,
    isError: profileFailed,
    isSuccess,
    isFetchedAfterMount,
    refetch: refetchProfile,
  } = useProfile();
  const profile = loaded ?? null;
  const profileFresh = isSuccess && isFetchedAfterMount;
  const [profileReady, setProfileReady] = useState(false);
  const updateCachedProfile = (patch: Partial<Profile>) => cacheSavedProfile(queryClient, patch);
  // Per-section save state (Profile & Business is split into independent
  // save cards): which section is currently saving + the last result.
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [sectionResult, setSectionResult] = useState<{ section: string; ok: boolean } | null>(null);
  const [logoutError, setLogoutError] = useState("");
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [exportError, setExportError] = useState("");

  // Billing / subscription state — best-effort fetch of the current plan.
  const [billingPlan, setBillingPlan] = useState<{ tier: string; founding: boolean } | null>(null);
  const [billingError, setBillingError] = useState("");

  // Profile form state
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [addressStreet, setAddressStreet] = useState("");
  const [addressCity, setAddressCity] = useState("");
  const [taxId, setTaxId] = useState("");
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatRate, setVatRate] = useState<string>("18");
  const [website, setWebsite] = useState("");
  const [showWebsiteOnDoc, setShowWebsiteOnDoc] = useState(false);
  const [pdfHideLineNotes, setPdfHideLineNotes] = useState(false);
  const [pdfExclVatNote, setPdfExclVatNote] = useState(false);
  const [defaultCurrency, setDefaultCurrency] = useState("ILS");
  const [preferredPdfTemplate, setPreferredPdfTemplate] = useState("modern");
  const [defaultRate, setDefaultRate] = useState<string>("");
  const [defaultBillingRounding, setDefaultBillingRounding] = useState<string>("none");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankBranch, setBankBranch] = useState("");
  const [bankSwift, setBankSwift] = useState("");
  const [pdfPrimaryColor, setPdfPrimaryColor] = useState("#A8622D");
  const [pdfAccentColor, setPdfAccentColor] = useState("#347B52");
  const [pdfPrimaryText, setPdfPrimaryText] = useState<"light" | "dark">("light");
  const [dateFormat, setDateFormat] = useState("DD/MM/YYYY");
  const [timeFormat, setTimeFormat] = useState("24h");

  // Deep-link support: /settings?tab=dashboard (used by the dashboard's
  // "Customize" button). Read from the URL on mount client-side — avoids the
  // useSearchParams() static-prerender Suspense requirement. Only known tabs.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    // Map legacy/sub-section deep-links onto the consolidated tabs.
    const remap: Record<string, SettingsTab> = {
      profile: "profile",
      appearance: "appearance",
      dashboard: "appearance",
      account: "account",
      notifications: "account",
      currencies: "profile",
      security: "account",
      billing: "account",
    };
    if (requested && remap[requested]) {
      setActiveTab(remap[requested]);
    }
  }, []);

  // Hash targets render conditionally with their parent tab. Re-run the native
  // anchor jump once the requested tab is mounted so deep links remain useful.
  useEffect(() => {
    const targetId = window.location.hash.slice(1);
    if (!targetId) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTab]);

  // Load the forms ONCE per visit, from a fresh response (the shared cache may be
  // a minute old). Later cache updates never touch what is being typed, and
  // nothing can be saved until this ran, so blanks can't overwrite real data.
  useEffect(() => {
    void refetchProfile({ cancelRefetch: false });
  }, [refetchProfile]);

  useEffect(() => {
    if (profileReady || !loaded || !profileFresh) return;
    setBusinessName(loaded.businessName || "");
    setPhone(loaded.phone || "");
    setEmail(loaded.email || "");
    // Structured address. Legacy fallback: if street/city were never set
    // but a single-line address exists, seed the street field so existing
    // users don't appear to lose their address (re-saving recomposes it).
    {
      const street = loaded.addressStreet || "";
      const city = loaded.addressCity || "";
      if (!street && !city && loaded.address) {
        setAddressStreet(loaded.address);
        setAddressCity("");
      } else {
        setAddressStreet(street);
        setAddressCity(city);
      }
    }
    setTaxId(loaded.taxId || "");
    setVatRegistered(Boolean(loaded.vatRegistered));
    setVatRate(loaded.vatRate != null ? String(loaded.vatRate) : "18");
    setWebsite(loaded.website || "");
    setShowWebsiteOnDoc(Boolean(loaded.showWebsiteOnDoc));
    setPdfHideLineNotes(Boolean(loaded.pdfHideLineNotes));
    setPdfExclVatNote(Boolean(loaded.pdfExclVatNote));
    setDefaultCurrency(loaded.defaultCurrency || "ILS");
    setPreferredPdfTemplate(loaded.preferredPdfTemplate || "modern");
    setDefaultRate(loaded.defaultRate != null ? String(loaded.defaultRate) : "");
    setDefaultBillingRounding(loaded.defaultBillingRounding || "none");
    setBankName(loaded.bankName || "");
    setBankAccountNumber(loaded.bankAccountNumber || "");
    setBankBranch(loaded.bankBranch || "");
    setBankSwift(loaded.bankSwift || "");
    setPdfPrimaryColor(loaded.pdfPrimaryColor || "#A8622D");
    setPdfAccentColor(loaded.pdfAccentColor || "#347B52");
    setPdfPrimaryText(loaded.pdfPrimaryText === "dark" ? "dark" : "light");
    // Initialize format preferences
    setDateFormat(loaded.dateFormat || "DD/MM/YYYY");
    setTimeFormat(loaded.timeFormat || "24h");
    setProfileReady(true);
  }, [loaded, profileFresh, profileReady]);

  // Log out the current device. Logout lives here (Settings) rather than as a
  // top-level top-bar action on mobile.
  const handleLogout = async () => {
    setLogoutLoading(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      const data = await response.json();
      if (data.success) {
        clearDeviceSession();
        router.push("/login");
        router.refresh();
      } else {
        setLogoutError(t("toasts.networkError"));
      }
    } catch {
      setLogoutError(t("toasts.networkError"));
    } finally {
      setLogoutLoading(false);
    }
  };

  // Save a single Profile & Business section (partial PATCH). Each card passes
  // only its own fields; feedback is tracked per-section so the success tick /
  // error shows on the right card.
  const saveSection = async (section: string, fields: Record<string, unknown>) => {
    setSavingSection(section);
    setSectionResult(null);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const data = await response.json();
      if (data.success) {
        cacheSavedProfile(queryClient, data.profile as Profile, fields as Partial<Profile>);
        setSectionResult({ section, ok: true });
        setTimeout(() => setSectionResult((r) => (r?.section === section ? null : r)), 3000);
      } else {
        setSectionResult({ section, ok: false });
      }
    } catch {
      setSectionResult({ section, ok: false });
    } finally {
      setSavingSection(null);
    }
  };

  // Compose the legacy single-line address from the structured fields, so the
  // value printed on invoices/reports (profile.address) stays correct.
  const composedAddress = (): string =>
    [addressStreet.trim(), addressCity.trim()].filter(Boolean).join(", ");

  // Save button + inline result, shared by the Profile & Business cards.
  const sectionSaveRow = (section: string) => (
    <div className="flex items-center justify-end gap-3 pt-1">
      {sectionResult?.section === section && (
        <span
          role={sectionResult.ok ? "status" : "alert"}
          className={`text-sm ${sectionResult.ok ? "text-success" : "text-destructive"}`}
        >
          {sectionResult.ok ? t("toasts.profileSaved") : t("toasts.saveProfileError")}
        </span>
      )}
      <button
        type="submit"
        disabled={!profileReady || savingSection === section}
        className="min-h-11 rounded-[var(--radius)] bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {savingSection === section ? t("business.saving") : t("business.saveButton")}
      </button>
    </div>
  );

  // Interface language. Persists the choice to the profile (drives transactional
  // email language + survives cookie loss) AND switches the UI immediately by
  // replacing the current route under the chosen locale (next-intl swaps the
  // prefix and sets NEXT_LOCALE, so the user stays on the same screen).
  const handleLocaleChange = async (next: string) => {
    if (next !== "he" && next !== "en") return;
    if (next === locale) return;
    await persistLocale(next);
    updateCachedProfile({ locale: next });
    router.replace(pathname, { locale: next });
  };

  // Fetch the current subscription plan (best-effort; failures are non-fatal —
  // the panel simply shows nothing rather than blocking the settings page).
  const fetchBillingPlan = async () => {
    try {
      const response = await fetch("/api/account/plan");
      const data = await response.json();
      if (data.success && data.plan) {
        setBillingPlan({ tier: data.plan.tier, founding: !!data.plan.founding });
      }
    } catch {
      // Ignore — billingPlan stays null and the panel renders nothing.
    }
  };

  useEffect(() => {
    if (activeTab !== "account") return;
    fetchBillingPlan();
  }, [activeTab]);

  // Open the Polar-hosted customer portal so paid users can manage their subscription.
  const handleManageSubscription = async () => {
    setBillingError("");
    try {
      // The client returns failures instead of throwing them.
      const { error: portalError } = await authClient.customer.portal();
      if (portalError) setBillingError(t("toasts.networkError"));
    } catch {
      setBillingError(t("toasts.networkError"));
    }
  };

  // GDPR data export — download all the user's data as a single JSON file.
  // Uses fetch→blob so a failed request surfaces an error instead of navigating
  // the browser to a raw error page.
  const handleExportData = async () => {
    setExportingData(true);
    setExportError("");
    try {
      const response = await fetch("/api/account/export");
      if (!response.ok) {
        setExportError(t("data.exportError"));
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const today = new Date().toISOString().slice(0, 10);
      link.download = `clockbill-data-export-${today}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(t("data.exportError"));
    } finally {
      setExportingData(false);
    }
  };

  const selectTab = (nextTab: SettingsTab) => {
    setActiveTab(nextTab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", nextTab);
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  };

  const sectionNavItems: Record<SettingsTab, SettingsSectionNavItem[]> = {
    profile: [
      { id: "settings-business", label: t("business.title") },
      { id: "settings-payments", label: t("payments.title") },
      { id: "settings-pdf", label: t("pdf.sectionTitle") },
      { id: "settings-logo", label: t("profile.logoTitle") },
      { id: "settings-signature", label: t("profile.signatureTitle") },
      { id: "settings-bank", label: t("business.bankSectionTitle") },
    ],
    appearance: [
      { id: "settings-theme", label: t("appearance.title") },
      { id: "settings-dashboard", label: t("dashboard.title") },
      { id: "settings-display", label: t("display.sectionTitle") },
    ],
    account: [
      { id: "settings-plan", label: t("billing.heading") },
      { id: "settings-notifications", label: t("notifications.alertsTitle") },
      { id: "settings-security", label: t("security.sessionsTitle") },
      { id: "settings-data", label: t("data.title") },
    ],
  };

  return (
    <AppLayout>
      <PageContainer maxWidth="max-w-3xl">
        <PageHeader title={t("pageTitle")} />

        {/* Tabs */}
        <div className="mb-8">
          <Tabs
            ariaLabel={t("pageTitle")}
            active={activeTab}
            onChange={(key) => selectTab(key as SettingsTab)}
            tabs={[
              { key: "profile", label: t("tabs.profile") },
              { key: "appearance", label: t("tabs.appearance") },
              { key: "account", label: t("tabs.account") },
            ]}
          />
        </div>

        <SettingsSectionNav
          ariaLabel={t(`tabs.${activeTab}`)}
          items={sectionNavItems[activeTab]}
        />

        {profileFailed && !profileReady && (
          <div className="mb-6">
            <LoadError message={t("loadError")} onRetry={() => void refetchProfile()} />
          </div>
        )}

        {(savingSection || sectionResult) && (
          <div
            role={sectionResult && !sectionResult.ok ? "alert" : "status"}
            aria-live="polite"
            aria-atomic="true"
            className={`fixed bottom-20 end-4 z-40 max-w-[calc(100%-2rem)] rounded-[var(--radius)] border px-4 py-3 text-sm font-medium backdrop-blur lg:bottom-4 ${
              savingSection
                ? "border-border bg-card-elevated text-foreground"
                : sectionResult && !sectionResult.ok
                  ? "border-destructive/30 bg-card-elevated text-destructive"
                  : "border-success/30 bg-card-elevated text-success"
            }`}
          >
            {savingSection
              ? t("business.saving")
              : sectionResult?.ok
                ? t("toasts.profileSaved")
                : t("toasts.saveProfileError")}
          </div>
        )}

        {/* Only the active tab renders. Source order is the visual order. */}
        <div className="flex flex-col gap-6 [&_button]:min-h-11 [&_input[type=color]]:min-h-11">


        {/* Appearance Tab Content */}
        {activeTab === "appearance" && (
          <div id="settings-theme" className="scroll-mt-36 space-y-6 target:ring-2 target:ring-ring lg:scroll-mt-24" role="tabpanel">
            <div className="bg-card rounded-[var(--radius-card)] border border-border p-6">
              <h2 className="font-display text-lg font-bold text-foreground mb-2">
                {t("appearance.title")}
              </h2>
              <p className="text-sm text-muted-foreground mb-6">
                {t("appearance.subtitle")}
              </p>

              <div className="grid grid-cols-2 gap-3">
                {THEMES.map((themeOption) => (
                  <button
                    key={themeOption.id}
                    type="button"
                    onClick={() => setTheme(themeOption.id)}
                    aria-pressed={theme === themeOption.id}
                    className={`flex items-center gap-3 rounded-[var(--radius-card)] border p-3 text-start transition-colors ${
                      theme === themeOption.id
                        ? "border-border-strong ring-2 ring-ring"
                        : "border-border hover:border-border-strong"
                    }`}
                  >
                    <span className="flex gap-1">
                      {themeOption.swatch.map((c, i) => (
                        <span
                          key={i}
                          style={{ background: c }}
                          className="size-5 rounded-full border border-border"
                        />
                      ))}
                    </span>
                    <span className="font-medium text-foreground">
                      {isHebrew ? themeOption.labelHe : themeOption.labelEn}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Dashboard layout — moved under Appearance */}
        {activeTab === "appearance" && (
          <div id="settings-dashboard" className="scroll-mt-36 target:ring-2 target:ring-ring lg:scroll-mt-24" role="tabpanel">
            <DashboardCustomizer />
          </div>
        )}

        {/* Display preferences — date / time / language. Instant-save (no
            button), consistent with theme + dashboard above. */}
        {activeTab === "appearance" && (
          <div id="settings-display" inert={!profileReady} aria-busy={!profileReady} className="aria-busy:opacity-60 scroll-mt-36 space-y-6 target:ring-2 target:ring-ring lg:scroll-mt-24" role="tabpanel">
            <div className="bg-card rounded-[var(--radius-card)] border border-border p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold text-foreground mb-1">
                {t("display.sectionTitle")}
              </h2>
              <p className="text-sm text-muted-foreground mb-5">
                {t("display.sectionDescription")}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dateFormat" className="block text-sm font-medium text-muted-foreground mb-1">
                    {t("display.dateFormatLabel")}
                  </label>
                  <SimpleSelect
                    id="dateFormat"
                    value={dateFormat}
                    onChange={(v) => { setDateFormat(v); saveSection("display", { dateFormat: v }); }}
                    options={[
                      { value: "DD/MM/YYYY", label: t("display.dateFormatDMY") },
                      { value: "MM/DD/YYYY", label: t("display.dateFormatMDY") },
                      { value: "YYYY-MM-DD", label: t("display.dateFormatYMD") },
                    ]}
                  />
                </div>
                <div>
                  <label htmlFor="timeFormat" className="block text-sm font-medium text-muted-foreground mb-1">
                    {t("display.timeFormatLabel")}
                  </label>
                  <SimpleSelect
                    id="timeFormat"
                    value={timeFormat}
                    onChange={(v) => { setTimeFormat(v); saveSection("display", { timeFormat: v }); }}
                    options={[
                      { value: "24h", label: t("display.timeFormat24h") },
                      { value: "12h", label: t("display.timeFormat12h") },
                    ]}
                  />
                </div>
                <div>
                  <label htmlFor="interfaceLanguage" className="block text-sm font-medium text-muted-foreground mb-1">
                    {t("display.language.label")}
                  </label>
                  <SimpleSelect
                    id="interfaceLanguage"
                    value={locale}
                    onChange={handleLocaleChange}
                    options={[
                      { value: "he", label: t("display.language.he") },
                      { value: "en", label: t("display.language.en") },
                    ]}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Account: plan, notifications, sessions, data */}
        {activeTab === "account" && (
          <div className="flex flex-col gap-6" role="tabpanel">
            <section id="settings-plan" className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24">
              <h2 className="font-display text-lg font-bold text-foreground">{t("billing.heading")}</h2>
              {billingPlan === null ? (
                <Skeleton className="mt-3 h-11 w-48" />
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {t("billing.currentPlan")}{" "}
                      <strong className="font-semibold text-foreground">
                        {billingPlan.tier === "unlimited"
                          ? t("billing.tierUnlimited")
                          : billingPlan.tier === "starter"
                            ? t("billing.tierStarter")
                            : t("billing.tierFree")}
                      </strong>
                    </p>
                    {billingPlan.founding && <p className="mt-1 text-xs text-accent">{t("billing.founding")}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/pricing" className={buttonVariants({ variant: "outline" })}>
                      {t("billing.viewPlans")}
                    </Link>
                    {(billingPlan.tier === "starter" || billingPlan.tier === "unlimited") && (
                      <Button type="button" onClick={handleManageSubscription}>{t("billing.manage")}</Button>
                    )}
                  </div>
                </div>
              )}
              {billingError && <p role="alert" className="mt-3 text-sm text-destructive">{billingError}</p>}
            </section>

            <NotificationsCard key={String(profileReady)} profile={profile} ready={profileReady} />
            <SessionsCard />

            {/* Data & Privacy — GDPR data export (right of access / portability) */}
            <div id="settings-data" className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-6 target:ring-2 target:ring-ring lg:scroll-mt-24">
              <h2 className="font-display text-lg font-bold text-foreground mb-2">
                {t("data.title")}
              </h2>
              <p className="text-sm text-muted-foreground mb-6">
                {t("data.description")}
              </p>
              {exportError && (
                <div className="rounded-[var(--radius-card)] bg-destructive/10 p-4 mb-4">
                  <p className="text-sm text-destructive">{exportError}</p>
                </div>
              )}
              <button
                onClick={handleExportData}
                disabled={exportingData}
                className="px-4 py-2 border border-border bg-card text-foreground text-sm font-medium rounded-[var(--radius)] hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {exportingData ? t("data.exporting") : t("data.exportButton")}
              </button>
            </div>

            <DeleteAccountSection />
          </div>
        )}

        {/* Profile & Business — primary section of the Profile tab. */}
        {activeTab === "profile" && (
          <div inert={!profileReady} aria-busy={!profileReady} className="flex flex-col gap-6 aria-busy:opacity-60" role="tabpanel">
            {/* Business identity card — saves independently */}
            <div id="settings-business" className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24">
              <h2 className="font-display text-lg font-bold text-foreground mb-2">
                {t("business.title")}
              </h2>
              <p className="text-sm text-muted-foreground mb-5">
                {t("business.description")}
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveSection("business", {
                    showWebsiteOnDoc,
                    pdfHideLineNotes,
                    pdfExclVatNote,
                    businessName: businessName || null,
                    phone: phone || null,
                    email: email || null,
                    taxId: taxId || null,
                    vatRegistered,
                    vatRate: vatRate.trim() === "" ? null : Number(vatRate),
                    website: website || null,
                    defaultCurrency: defaultCurrency || null,
                    defaultRate: defaultRate.trim() === "" ? null : Number(defaultRate),
                    defaultBillingRounding,
                    addressStreet: addressStreet || null,
                    addressCity: addressCity || null,
                    address: composedAddress() || null,
                  });
                }}
                className="space-y-5"
              >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Business Name */}
                    <div>
                      <label
                        htmlFor="businessName"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.businessName")}
                      </label>
                      <input
                        type="text"
                        id="businessName"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* Phone */}
                    <div>
                      <label
                        htmlFor="phone"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.phone")}
                      </label>
                      <input
                        type="tel"
                        id="phone"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* Email */}
                    <div>
                      <label
                        htmlFor="email"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.email")}
                      </label>
                      <input
                        type="email"
                        id="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* Tax ID */}
                    <div>
                      <label
                        htmlFor="taxId"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.taxId")}
                      </label>
                      <input
                        type="text"
                        id="taxId"
                        value={taxId}
                        onChange={(e) => setTaxId(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* VAT (מע״מ) — a full row: the rate field comes and goes with the checkbox */}
                    <div role="group" aria-labelledby="vat-label" className="border-y border-border py-3 md:col-span-2">
                      <p id="vat-label" className="text-sm font-medium text-muted-foreground">{t("business.vatLabel")}</p>
                      <div className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2">
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            checked={vatRegistered}
                            onChange={(e) => setVatRegistered(e.target.checked)}
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                          {t("business.vatRegistered")}
                        </label>
                        {vatRegistered && (
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              inputMode="decimal"
                              id="vatRate"
                              aria-label={t("business.vatRate")}
                              value={vatRate}
                              onChange={(e) => setVatRate(e.target.value)}
                              className={`${fieldClass()} max-w-24 tabular-nums`}
                            />
                            <span className="text-sm text-muted-foreground">%</span>
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{t("business.vatHint")}</p>
                    </div>

                    {/* Address — structured (street + city), small fields */}
                    <div>
                      <label
                        htmlFor="addressStreet"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.addressStreet")}
                      </label>
                      <input
                        type="text"
                        id="addressStreet"
                        value={addressStreet}
                        onChange={(e) => setAddressStreet(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="addressCity"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.addressCity")}
                      </label>
                      <input
                        type="text"
                        id="addressCity"
                        value={addressCity}
                        onChange={(e) => setAddressCity(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* Website */}
                    <div>
                      <label
                        htmlFor="website"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.website")}
                      </label>
                      <input
                        type="url"
                        id="website"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        className={fieldClass()}
                      />
                      <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showWebsiteOnDoc}
                          onChange={(e) => setShowWebsiteOnDoc(e.target.checked)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        {t("business.showWebsiteOnDoc")}
                      </label>
                      <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pdfHideLineNotes}
                          onChange={(e) => setPdfHideLineNotes(e.target.checked)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        {t("business.pdfHideLineNotes")}
                      </label>
                      <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pdfExclVatNote}
                          onChange={(e) => setPdfExclVatNote(e.target.checked)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        {t("business.pdfExclVatNote")}
                      </label>
                    </div>

                    {/* Default Currency */}
                    <div>
                      <label
                        htmlFor="defaultCurrency"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("business.defaultCurrency")}
                      </label>
                      <SimpleSelect
                        id="defaultCurrency"
                        value={defaultCurrency}
                        onChange={setDefaultCurrency}
                        options={CURRENCY_CODES.map((code) => ({ value: code, label: t(`currencyOptions.${code}`) }))}
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        {t("business.defaultCurrencyHint")}
                      </p>
                    </div>

                    {/* Default hourly rate — billing base for new clients/projects */}
                    <div>
                      <label
                        htmlFor="defaultRate"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("billing.defaultRateLabel")}
                      </label>
                      <input
                        id="defaultRate"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={defaultRate}
                        onChange={(e) => setDefaultRate(e.target.value)}
                        className={fieldClass()}
                      />
                    </div>

                    {/* Default billing rounding */}
                    <div>
                      <label
                        htmlFor="defaultBillingRounding"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("billing.defaultRoundingLabel")}
                      </label>
                      <SimpleSelect
                        id="defaultBillingRounding"
                        value={defaultBillingRounding}
                        onChange={setDefaultBillingRounding}
                        options={ROUNDING_MODES.map((m) => ({
                          value: m,
                          label: tRounding(m),
                        }))}
                      />
                    </div>
                  </div>
                  {sectionSaveRow("business")}
                </form>
            </div>

            {/* Payment terms + client reminders — saves independently */}
            <div id="settings-payments" className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24">
              <h2 className="font-display text-lg font-bold text-foreground mb-1">{t("payments.title")}</h2>
              <p className="text-sm text-muted-foreground mb-5">{t("payments.description")}</p>
              <PaymentsCard
                key={String(profileReady)}
                initialTerms={profile?.paymentTerms ?? null}
                initialReminders={profile?.paymentRemindersEnabled ?? false}
                onSave={(fields) => void saveSection("payments", fields)}
                saveRow={sectionSaveRow("payments")}
              />
            </div>

            {/* PDF appearance card — saves independently, with a live preview */}
            <div id="settings-pdf" className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24">
              <h2 className="font-display text-lg font-bold text-foreground mb-1">{t("pdf.sectionTitle")}</h2>
              <p className="text-sm text-muted-foreground mb-5">{t("pdf.sectionDescription")}</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveSection("pdf", {
                    preferredPdfTemplate: preferredPdfTemplate || null,
                    pdfPrimaryColor: pdfPrimaryColor || "#A8622D",
                    pdfAccentColor: pdfAccentColor || "#347B52",
                    pdfPrimaryText,
                  });
                }}
                className="space-y-4"
              >
                  {/* Template picker — visual buttons, not a dropdown: a Radix
                      Select scroll-locks the page (it jumped to the top on pick),
                      and buttons read better for a visual choice anyway. */}
                  <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-1.5">
                      {t("pdf.templateLabel")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { value: "modern", label: t("pdf.templateModern") },
                        { value: "classic", label: t("pdf.templateClassic") },
                        { value: "bold", label: t("pdf.templateBold") },
                        { value: "elegant", label: t("pdf.templateElegant") },
                        { value: "nature", label: t("pdf.templateNature") },
                        { value: "ocean", label: t("pdf.templateOcean") },
                      ].map((opt) => {
                        const active = preferredPdfTemplate === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setPreferredPdfTemplate(opt.value)}
                            aria-pressed={active}
                            className={`min-h-11 rounded-[var(--radius)] border px-3 py-2 text-sm font-medium transition-colors ${
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    {/* Primary color */}
                    <div>
                      <label
                        htmlFor="pdfPrimaryColor"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("pdf.primaryColorLabel")}
                      </label>
                      <input
                        type="color"
                        id="pdfPrimaryColor"
                        value={pdfPrimaryColor}
                        onChange={(e) => setPdfPrimaryColor(e.target.value)}
                        className="h-11 w-full cursor-pointer rounded-[var(--radius)] border border-border bg-card"
                      />
                      <input
                        type="text"
                        aria-label={t("pdf.primaryColorLabel")}
                        value={pdfPrimaryColor}
                        onChange={(e) => setPdfPrimaryColor(e.target.value)}
                        className={`${fieldClass()} mt-1 font-mono text-xs text-center`}
                        pattern="^#[0-9A-Fa-f]{6}$"
                        maxLength={7}
                      />
                      {/* Text-on-color: keeps the banner legible on a light brand color. */}
                      <div className="mt-2 flex items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">{t("pdf.textOnColorLabel")}</span>
                        <div className="flex items-center gap-0.5 rounded-[var(--radius)] border border-border p-0.5">
                          {(["light", "dark"] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setPdfPrimaryText(m)}
                              aria-pressed={pdfPrimaryText === m}
                              className={`min-h-8 rounded-[var(--radius)] px-2.5 py-1 text-xs font-medium transition-colors ${
                                pdfPrimaryText === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {m === "light" ? t("pdf.textLight") : t("pdf.textDark")}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Accent color */}
                    <div>
                      <label
                        htmlFor="pdfAccentColor"
                        className="block text-sm font-medium text-muted-foreground mb-1"
                      >
                        {t("pdf.accentColorLabel")}
                      </label>
                      <input
                        type="color"
                        id="pdfAccentColor"
                        value={pdfAccentColor}
                        onChange={(e) => setPdfAccentColor(e.target.value)}
                        className="h-11 w-full cursor-pointer rounded-[var(--radius)] border border-border bg-card"
                      />
                      <input
                        type="text"
                        aria-label={t("pdf.accentColorLabel")}
                        value={pdfAccentColor}
                        onChange={(e) => setPdfAccentColor(e.target.value)}
                        className={`${fieldClass()} mt-1 font-mono text-xs text-center`}
                        pattern="^#[0-9A-Fa-f]{6}$"
                        maxLength={7}
                      />
                    </div>
                  </div>
                  {sectionSaveRow("pdf")}
                </form>
                <div className="mt-5">
                  <PdfPreview
                    template={preferredPdfTemplate}
                    primaryColor={pdfPrimaryColor}
                    accentColor={pdfAccentColor}
                    primaryText={pdfPrimaryText}
                    businessName={businessName}
                    addressStreet={addressStreet}
                    addressCity={addressCity}
                    logoUrl={profile?.logoUrl ?? null}
                    label={t("pdf.previewLabel")}
                    docTitle={t("pdf.previewDocTitle")}
                    isHebrew={isHebrew}
                    currency={defaultCurrency}
                  />
                </div>
            </div>

            {(["logo", "signature"] as const).map((kind) => (
              <ImageUploadCard
                key={kind}
                kind={kind}
                url={(kind === "logo" ? profile?.logoUrl : profile?.signatureUrl) ?? null}
                onChange={(url) => updateCachedProfile(kind === "logo" ? { logoUrl: url } : { signatureUrl: url })}
              />
            ))}

            {/* Bank details — optional, collapsed by default (only printed on
                settlement docs when filled). Native <details> = no JS, accessible. */}
            <details id="settings-bank" className="group scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card target:ring-2 target:ring-ring lg:scroll-mt-24">
              <summary className="flex items-center justify-between gap-3 p-5 sm:p-6 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-foreground mb-1">{t("business.bankSectionTitle")}</h2>
                  <p className="text-sm text-muted-foreground">
                    {t("business.bankSectionDescription")}
                  </p>
                </div>
                <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveSection("bank", {
                    bankName: bankName || null,
                    bankBranch: bankBranch || null,
                    bankAccountNumber: bankAccountNumber || null,
                    bankSwift: bankSwift || null,
                  });
                }}
                className="space-y-5 px-5 sm:px-6 pb-5 sm:pb-6"
              >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Bank Name */}
                      <div>
                        <label
                          htmlFor="bankName"
                          className="block text-sm font-medium text-muted-foreground mb-1"
                        >
                          {t("business.bankName")}
                        </label>
                        <input
                          type="text"
                          id="bankName"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          className={fieldClass()}
                        />
                      </div>

                      {/* Bank Branch */}
                      <div>
                        <label
                          htmlFor="bankBranch"
                          className="block text-sm font-medium text-muted-foreground mb-1"
                        >
                          {t("business.bankBranch")}
                        </label>
                        <input
                          type="text"
                          id="bankBranch"
                          value={bankBranch}
                          onChange={(e) => setBankBranch(e.target.value)}
                          className={fieldClass()}
                        />
                      </div>

                      {/* Bank Account Number */}
                      <div>
                        <label
                          htmlFor="bankAccountNumber"
                          className="block text-sm font-medium text-muted-foreground mb-1"
                        >
                          {t("business.bankAccountNumber")}
                        </label>
                        <input
                          type="text"
                          id="bankAccountNumber"
                          value={bankAccountNumber}
                          onChange={(e) => setBankAccountNumber(e.target.value)}
                          className={fieldClass()}
                        />
                      </div>

                      {/* Bank Swift / BIC */}
                      <div>
                        <label
                          htmlFor="bankSwift"
                          className="block text-sm font-medium text-muted-foreground mb-1"
                        >
                          {t("business.bankSwift")}
                        </label>
                        <input
                          type="text"
                          id="bankSwift"
                          value={bankSwift}
                          onChange={(e) => setBankSwift(e.target.value)}
                          className={fieldClass()}
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          {t("business.bankSwiftHint")}
                        </p>
                      </div>
                    </div>
                  {sectionSaveRow("bank")}
                </form>
            </details>
          </div>
        )}

        </div>{/* end tab panels flex column */}

        {/* Feedback / support entry point. On mobile this is the only way to
            reach the feedback page (it was dropped from the bottom nav to make
            room), so it lives outside the tabs and is always visible. */}
        <div className="mt-6 bg-card rounded-[var(--radius-card)] border border-border p-5 sm:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-foreground">{t("support.title")}</h2>
            <p className="text-sm text-muted-foreground mt-1">{t("support.description")}</p>
          </div>
          <Link
            href="/feedback"
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius)] border border-border px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            <MessageSquare className="h-4 w-4" />
            {t("support.cta")}
          </Link>
        </div>

        {/* Logout — lives in Settings (it was removed from the mobile top bar,
            which now hosts the start-timer action instead). */}
        <div className="mt-4 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleLogout}
            disabled={logoutLoading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius)] px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            {logoutLoading ? tNav("loggingOut") : tNav("logout")}
          </button>
          {logoutError && <p role="alert" className="text-sm text-destructive">{logoutError}</p>}
        </div>

      </PageContainer>

    </AppLayout>
  );
}
