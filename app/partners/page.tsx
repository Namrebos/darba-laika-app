"use client";

import dynamic from "next/dynamic";
import { Building2, Check, Handshake, Copy, Eye, ImagePlus, KeyRound, Link2, Link2Off, Lock, LockOpen, Mail, MessageCircle, Pencil, Plus, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AddressField from "@/app/components/AddressField";
import HatGlassesIcon from "@/app/components/HatGlassesIcon";
import { supabase } from "@/lib/supabaseClient";
import { isValidInternationalPhone, normalizeInternationalPhoneInput } from "@/lib/phoneInput";
import { shortPartnerName } from "@/lib/partnerName";

// Lucide "user-round-key" ikona (instalētajā lucide-react versijā tās vēl nav)
function UserRoundKeyIcon({ size = 24 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 11v6" />
      <path d="M19 13h2" />
      <path d="M2 21a8 8 0 0 1 12.868-6.349" />
      <circle cx="10" cy="8" r="5" />
      <circle cx="19" cy="19" r="2" />
    </svg>
  );
}


const LocationPicker = dynamic(() => import("@/app/components/LocationPicker"), { ssr: false });

type PartnerType = "private" | "company";
type Point = { lat: number; lng: number };
type CompanySuggestion = { name: string; registrationNumber: string; address: string };
type PartnerContact = { id?: number; name: string; phone: string; sort_order: number };
type Partner = {
  id: number; display_name: string; partner_type: PartnerType;
  first_name: string | null; last_name: string | null;
  company_name: string | null; registration_number: string | null;
  contact_name: string | null; address: string;
  latitude: number | null; longitude: number | null;
  phone: string; email: string | null; logo_url: string | null; profile_completed: boolean; contacts: PartnerContact[];
};
type PartnerRequestLink = { partnerId: number; active: boolean; url: string };
type PartnerPortalAccess = { partnerId: number; active: boolean; url: string; hasAccount: boolean; email?: string; confirmed?: boolean; blocked?: boolean };

const emptyForm = {
  display_name: "", partner_type: "company" as PartnerType,
  first_name: "", last_name: "", company_name: "", registration_number: "",
  address: "", email: "",
};

function identityName(form: typeof emptyForm) {
  return form.partner_type === "company"
    ? form.company_name.trim()
    : [form.first_name.trim(), form.last_name.trim()].filter(Boolean).join(" ");
}

function partnerProfileReady(partner: Partner) {
  const identityValid = partner.partner_type === "company"
    ? Boolean(partner.company_name?.trim() && partner.registration_number?.trim())
    : Boolean(partner.first_name?.trim());
  return Boolean(
    identityValid
    && partner.email?.trim()
    && partner.address.trim()
    && partner.latitude !== null
    && partner.longitude !== null
    && partner.contacts.length > 0
    && partner.contacts.every((contact) => contact.name.trim() && isValidInternationalPhone(contact.phone)),
  );
}

export default function PartnersPage() {
  const router = useRouter();
  const [partners, setPartners] = useState<Partner[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [point, setPoint] = useState<Point | null>(null);
  const [focusPoint, setFocusPoint] = useState<Point | null>(null);
  const [contacts, setContacts] = useState<PartnerContact[]>([{ name: "", phone: "+371", sort_order: 0 }]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [message, setMessage] = useState("");
  const [toastMessage, setToastMessage] = useState("");
  const [requestLinks, setRequestLinks] = useState<Record<number, PartnerRequestLink>>({});
  const [portalAccess, setPortalAccess] = useState<Record<number, PartnerPortalAccess>>({});
  const [isAdmin, setIsAdmin] = useState(false);
  const [linkMenuPartnerId, setLinkMenuPartnerId] = useState<number | null>(null);
  const [accountMenuPartnerId, setAccountMenuPartnerId] = useState<number | null>(null);
  const [accountBusyPartnerId, setAccountBusyPartnerId] = useState<number | null>(null);
  const [shareMenuPartnerId, setShareMenuPartnerId] = useState<number | null>(null);
  const [visibleLinkPartnerId, setVisibleLinkPartnerId] = useState<number | null>(null);
  const [copiedLinkPartnerId, setCopiedLinkPartnerId] = useState<number | null>(null);
  const [linkBusyPartnerId, setLinkBusyPartnerId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [companySuggestions, setCompanySuggestions] = useState<CompanySuggestion[]>([]);
  const [companySearchField, setCompanySearchField] = useState<"name" | "registration" | null>(null);
  const [companySearchLoading, setCompanySearchLoading] = useState(false);
  const selectedCompanyNameRef = useRef("");
  const reverseRequestRef = useRef(0);

  useEffect(() => {
    if (!toastMessage) return;
    const timeout = window.setTimeout(() => setToastMessage(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [toastMessage]);

  useEffect(() => () => {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
  }, [logoPreview]);

  async function loadPartners() {
    const [{ data, error }, { data: contactRows, error: contactsError }] = await Promise.all([
      supabase.from("partners")
        .select("id, display_name, partner_type, first_name, last_name, company_name, registration_number, contact_name, address, latitude, longitude, phone, email, logo_url, profile_completed")
        .order("display_name"),
      supabase.from("partner_contacts").select("id, partner_id, name, phone, sort_order").order("sort_order").order("id"),
    ]);
    if (error || contactsError) { setMessage("Partneru sarakstu neizdevās ielādēt."); return; }
    const groupedContacts = new Map<number, PartnerContact[]>();
    for (const row of contactRows || []) {
      const partnerId = Number(row.partner_id);
      const current = groupedContacts.get(partnerId) || [];
      current.push({ id: Number(row.id), name: String(row.name), phone: String(row.phone), sort_order: Number(row.sort_order) });
      groupedContacts.set(partnerId, current);
    }
    setPartners(((data || []) as Omit<Partner, "contacts">[]).map((partner) => ({
      ...partner,
      contacts: groupedContacts.get(partner.id) || (partner.contact_name ? [{ name: partner.contact_name, phone: partner.phone, sort_order: 0 }] : []),
    })));
  }

  async function loadPartnerLinks() {
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/partner-request-links", {
      headers: { Authorization: `Bearer ${data.session?.access_token || ""}` },
    });
    if (!response.ok) return;
    const result = await response.json() as { links?: PartnerRequestLink[] };
    setRequestLinks(Object.fromEntries((result.links || []).map((link) => [link.partnerId, link])));
  }

  async function loadPortalAccess() {
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/partner-portal", {
      headers: { Authorization: `Bearer ${data.session?.access_token || ""}` },
    });
    if (!response.ok) return;
    const result = await response.json() as {
      accounts?: Array<{ partner_id: number; email?: string; confirmed?: boolean; blocked?: boolean }>;
      invitations?: Array<{ partnerId: number; active: boolean; url: string }>;
    };
    const next: Record<number, PartnerPortalAccess> = {};
    for (const invitation of result.invitations || []) {
      next[invitation.partnerId] = { ...invitation, hasAccount: false };
    }
    for (const account of result.accounts || []) {
      next[account.partner_id] = {
        partnerId: account.partner_id,
        active: false,
        url: "",
        hasAccount: true,
        email: account.email,
        confirmed: account.confirmed,
        blocked: account.blocked,
      };
    }
    setPortalAccess(next);
  }

  useEffect(() => {
    async function load() {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) { router.replace("/login"); return; }
      const { data: profile } = await supabase.from("profiles").select("role, can_access_partners").eq("id", authData.user.id).single();
      if (profile?.role !== "admin" && profile?.can_access_partners !== true) { router.replace("/summary"); return; }
      setIsAdmin(profile?.role === "admin");
      await Promise.all([loadPartners(), loadPartnerLinks(), ...(profile?.role === "admin" ? [loadPortalAccess()] : [])]);
      setLoading(false);
    }
    void load();
  }, [router]);

  useEffect(() => {
    if (accountMenuPartnerId === null) return;
    function closeAccountMenu(event: PointerEvent) {
      if (!(event.target instanceof Element) || !event.target.closest("[data-partner-link-menu]")) setAccountMenuPartnerId(null);
    }
    document.addEventListener("pointerdown", closeAccountMenu);
    return () => document.removeEventListener("pointerdown", closeAccountMenu);
  }, [accountMenuPartnerId]);

  useEffect(() => {
    if (linkMenuPartnerId === null) return;
    function closeLinkMenu(event: PointerEvent) {
      if (!(event.target instanceof Element) || !event.target.closest("[data-partner-link-menu]")) {
        setLinkMenuPartnerId(null);
        setShareMenuPartnerId(null);
      }
    }
    document.addEventListener("pointerdown", closeLinkMenu);
    return () => document.removeEventListener("pointerdown", closeLinkMenu);
  }, [linkMenuPartnerId]);

  useEffect(() => {
    const query = (companySearchField === "registration" ? form.registration_number : form.company_name).trim();
    if (form.partner_type !== "company" || !companySearchField || query.length < 2 || (companySearchField === "name" && query === selectedCompanyNameRef.current)) {
      setCompanySuggestions([]); setCompanySearchLoading(false); return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCompanySearchLoading(true);
      try {
        const response = await fetch(`/api/companies?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const result = (await response.json()) as { companies?: CompanySuggestion[] };
        setCompanySuggestions(response.ok ? result.companies || [] : []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setCompanySuggestions([]);
      } finally { if (!controller.signal.aborted) setCompanySearchLoading(false); }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [companySearchField, form.company_name, form.partner_type, form.registration_number]);

  const updatePoint = useCallback(async (nextPoint: Point) => {
    const requestId = ++reverseRequestRef.current;
    setPoint(nextPoint); setFocusPoint(nextPoint);
    try {
      const response = await fetch(`/api/geocode?lat=${encodeURIComponent(nextPoint.lat)}&lng=${encodeURIComponent(nextPoint.lng)}`);
      const result = (await response.json()) as { result?: { label?: string } | null };
      const label = result.result?.label?.trim();
      if (response.ok && label && requestId === reverseRequestRef.current) setForm((current) => ({ ...current, address: label }));
    } catch { /* Koordinātes saglabājas arī bez atrastas adreses. */ }
  }, []);

  const filteredPartners = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("lv");
    if (!query) return partners;
    return partners.filter((partner) =>
      [partner.display_name, partner.company_name, partner.first_name, partner.last_name, partner.registration_number, partner.contact_name, partner.address, partner.phone, partner.email]
        .filter(Boolean).some((value) => String(value).toLocaleLowerCase("lv").includes(query)),
    );
  }, [partners, search]);

  function clearForm(close = true) {
    setEditingId(null); setForm(emptyForm); setPoint(null); setFocusPoint(null);
    setLogoUrl(null); setLogoFile(null); setLogoPreview(null); setRemoveLogo(false);
    setContacts([{ name: "", phone: "+371", sort_order: 0 }]);
    setCompanySuggestions([]); setMessage(""); setFormOpen(!close);
  }

  function editPartner(partner: Partner) {
    setEditingId(partner.id);
    setForm({
      display_name: partner.display_name, partner_type: partner.partner_type,
      first_name: partner.first_name || "", last_name: partner.last_name || "",
      company_name: partner.company_name || "", registration_number: partner.registration_number || "",
      address: partner.address, email: partner.email || "",
    });
    setContacts(partner.contacts.length > 0 ? partner.contacts.map((contact, index) => ({ ...contact, sort_order: index })) : [{ name: "", phone: "+371", sort_order: 0 }]);
    setLogoUrl(partner.logo_url); setLogoFile(null); setLogoPreview(null); setRemoveLogo(false);
    const savedPoint = partner.latitude !== null && partner.longitude !== null ? { lat: partner.latitude, lng: partner.longitude } : null;
    setPoint(savedPoint); setFocusPoint(savedPoint); setMessage(""); setFormOpen(true);
    document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function selectCompany(company: CompanySuggestion) {
    selectedCompanyNameRef.current = company.name.trim();
    setCompanySearchField(null);
    setCompanySuggestions([]);
    setForm((current) => ({
      ...current,
      company_name: company.name,
      registration_number: company.registrationNumber,
      address: company.address || current.address,
      display_name: current.display_name || shortPartnerName(company.name),
    }));
  }

  async function savePartner() {
    const displayName = form.display_name.trim() || (form.partner_type === "company"
      ? shortPartnerName(form.company_name)
      : identityName(form));
    const identityValid = form.partner_type === "company"
      ? form.company_name.trim() && form.registration_number.trim()
      : form.first_name.trim();
    const normalizedContacts = contacts.map((contact, index) => ({
      name: contact.name.trim(), phone: contact.phone.replace(/\s/g, ""), sort_order: index,
    }));
    const contactsValid = normalizedContacts.length > 0 && normalizedContacts.every((contact) => contact.name && isValidInternationalPhone(contact.phone));
    const hasDetails = Boolean(identityName(form) || form.registration_number.trim() || form.address.trim()
      || form.email.trim() || point || normalizedContacts.some((contact) => contact.name || contact.phone !== "+371"));
    const complete = Boolean(identityValid && contactsValid && form.address.trim() && form.email.trim() && point);
    if (!displayName || (hasDetails && !complete)) {
      setMessage(!displayName
        ? "Ievadi partnera nosaukumu."
        : "Lai saglabātu aizpildītu kartīti, norādi rekvizītus, e-pastu, kontaktpersonu, korektu tālruni, adresi un lokāciju kartē.");
      return;
    }
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) return;
    setSaving(true); setMessage("");
    let nextLogoUrl = removeLogo ? null : logoUrl;
    let uploadedPath = "";
    if (logoFile) {
      const extension = logoFile.name.split(".").pop()?.toLowerCase() || "png";
      uploadedPath = `${editingId ?? `new-${authData.user.id}`}/logo-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("partner-logos").upload(uploadedPath, logoFile, { contentType: logoFile.type });
      if (uploadError) { setSaving(false); setMessage("Partnera logo neizdevās augšupielādēt."); return; }
      nextLogoUrl = supabase.storage.from("partner-logos").getPublicUrl(uploadedPath).data.publicUrl;
    }
    const values = {
      display_name: displayName, partner_type: form.partner_type,
      first_name: complete && form.partner_type === "private" ? form.first_name.trim() : null,
      last_name: complete && form.partner_type === "private" ? form.last_name.trim() || null : null,
      company_name: complete && form.partner_type === "company" ? form.company_name.trim() : null,
      registration_number: complete && form.partner_type === "company" ? form.registration_number.trim() : null,
      contact_name: complete ? normalizedContacts[0].name : null, address: complete ? form.address.trim() : "",
      latitude: complete ? point!.lat : null, longitude: complete ? point!.lng : null,
      phone: complete ? normalizedContacts[0].phone : "",
      email: complete ? form.email.trim() : null, profile_completed: complete,
      logo_url: nextLogoUrl,
      created_by: authData.user.id,
      updated_at: new Date().toISOString(),
    };
    const { data: savedPartner, error } = editingId
      ? await supabase.from("partners").update(values).eq("id", editingId).select("id").single()
      : await supabase.from("partners").insert(values).select("id").single();
    if (error || !savedPartner) {
      if (uploadedPath) await supabase.storage.from("partner-logos").remove([uploadedPath]);
      setSaving(false); setMessage("Partneri neizdevās saglabāt."); return;
    }
    const partnerId = Number(savedPartner.id);
    if (editingId) await supabase.from("partner_contacts").delete().eq("partner_id", partnerId);
    const { error: contactsSaveError } = complete
      ? await supabase.from("partner_contacts").insert(normalizedContacts.map((contact) => ({ ...contact, partner_id: partnerId })))
      : { error: null };
    setSaving(false);
    if (contactsSaveError) { setMessage("Partneris saglabāts, bet kontaktpersonas neizdevās saglabāt."); return; }
    if ((uploadedPath || removeLogo) && logoUrl) {
      const marker = "/storage/v1/object/public/partner-logos/";
      const markerIndex = logoUrl.indexOf(marker);
      if (markerIndex >= 0) await supabase.storage.from("partner-logos").remove([decodeURIComponent(logoUrl.slice(markerIndex + marker.length))]);
    }
    const wasEditing = editingId !== null;
    clearForm(); await loadPartners();
    setMessage(wasEditing ? "Partnera izmaiņas saglabātas." : "Partneris pievienots.");
  }

  async function deletePartner(partner: Partner) {
    if (!window.confirm(`Vai tiešām dzēst partneri “${partner.display_name}”?`)) return;
    const { error } = await supabase.from("partners").delete().eq("id", partner.id);
    if (error) { setMessage("Partneri neizdevās dzēst."); return; }
    if (editingId === partner.id) clearForm();
    await loadPartners(); setMessage("Partneris izdzēsts.");
  }

  async function copyPartnerLink(url: string) {
    await navigator.clipboard.writeText(url);
    setMessage("Partnera pieteikuma saite nokopēta.");
    setLinkMenuPartnerId(null);
  }

  async function copyVisiblePartnerLink(partnerId: number, url: string) {
    await navigator.clipboard.writeText(url);
    setCopiedLinkPartnerId(partnerId);
    window.setTimeout(() => setCopiedLinkPartnerId((current) => current === partnerId ? null : current), 2200);
  }

  function sharePartnerLinkByEmail(partner: Partner, url: string) {
    const subject = encodeURIComponent(`${partner.display_name} pieteikuma saite`);
    const body = encodeURIComponent(`Aizpildi brauciena pieteikumu:\n${url}`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    setLinkMenuPartnerId(null);
    setShareMenuPartnerId(null);
  }

  function sharePartnerLinkByWhatsApp(url: string) {
    window.open(`https://wa.me/?text=${encodeURIComponent(`Aizpildi brauciena pieteikumu:\n${url}`)}`, "_blank", "noopener,noreferrer");
    setLinkMenuPartnerId(null);
    setShareMenuPartnerId(null);
  }

  async function updatePartnerLink(partnerId: number, action: "create" | "rotate" | "deactivate") {
    setLinkBusyPartnerId(partnerId);
    setMessage("");
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/partner-request-links", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session?.access_token || ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ partnerId, action }),
    });
    const result = await response.json() as { active?: boolean; url?: string; error?: string };
    setLinkBusyPartnerId(null);
    if (!response.ok) {
      setMessage(result.error || "Darbību ar saiti neizdevās izpildīt.");
      return;
    }
    const link = { partnerId, active: Boolean(result.active), url: result.url || "" };
    setRequestLinks((current) => ({ ...current, [partnerId]: link }));
    setLinkMenuPartnerId(null);
    if (action === "deactivate") {
      setMessage("Partnera pieteikuma saite deaktivizēta.");
    } else {
      await navigator.clipboard.writeText(link.url);
      setMessage(action === "rotate" ? "Izveidota un nokopēta jauna saite. Vecā saite vairs nav derīga." : "Pieteikuma saite izveidota un nokopēta.");
    }
  }

  async function copyPortalLoginLink() {
    const url = `${window.location.origin}/partner-portal/login`;
    try {
      await navigator.clipboard.writeText(url);
      setToastMessage("Partnera portāla saite nokopēta");
    } catch {
      window.prompt("Nokopē partnera login saiti:", url);
    }
  }

  async function createOrCopyPortalLink(partnerId: number) {
    const current = portalAccess[partnerId];
    if (current?.hasAccount) {
      setLinkMenuPartnerId(null);
      setAccountMenuPartnerId((open) => open === partnerId ? null : partnerId);
      return;
    }
    if (current?.active && current.url) {
      await navigator.clipboard.writeText(current.url);
      setToastMessage("Reģistrācijas saite nokopēta.");
      return;
    }
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/partner-portal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session?.access_token || ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ partnerId, action: "create" }),
    });
    const result = await response.json() as { active?: boolean; url?: string; error?: string };
    if (!response.ok || !result.url) {
      setMessage(result.error || "Partnera konta saiti neizdevās izveidot.");
      return;
    }
    setPortalAccess((existing) => ({
      ...existing,
      [partnerId]: { partnerId, active: true, url: result.url || "", hasAccount: false },
    }));
    await navigator.clipboard.writeText(result.url);
    setToastMessage("Reģistrācijas saite izveidota un nokopēta.");
  }

  async function updatePortalAccount(partner: Partner, action: "block" | "unblock" | "delete_account") {
    const confirmation = action === "block"
      ? `Bloķēt partnera "${partner.display_name}" portāla kontu? Partneris vairs nevarēs ienākt, bet pieteikumi saglabāsies.`
      : action === "delete_account"
        ? `Dzēst partnera "${partner.display_name}" portāla kontu? Login tiks izdzēsts. Pieteikumi un vēsture saglabāsies, un partneri varēs reģistrēt no jauna ar jaunu saiti.`
        : "";
    if (confirmation && !window.confirm(confirmation)) return;
    setAccountBusyPartnerId(partner.id);
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/partner-portal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session?.access_token || ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ partnerId: partner.id, action }),
    });
    const result = await response.json() as { error?: string };
    setAccountBusyPartnerId(null);
    setAccountMenuPartnerId(null);
    if (!response.ok) {
      setMessage(result.error || "Darbību neizdevās izpildīt.");
      return;
    }
    setToastMessage(action === "block" ? "Konts bloķēts." : action === "unblock" ? "Konts atbloķēts." : "Konts dzēsts.");
    await loadPortalAccess();
  }

  if (loading) return <p className="p-6">Ielādē...</p>;
  const inputClass = "w-full rounded-lg border border-zinc-300 bg-transparent p-2.5 dark:border-zinc-600";

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4">
      {toastMessage && <div role="status" className="fixed left-1/2 top-4 z-[100] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-center text-sm font-semibold text-green-800 shadow-xl dark:border-green-800 dark:bg-green-950 dark:text-green-200">{toastMessage}</div>}
      <div className="flex items-start justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Partneri</h1><p className="mt-1 text-sm text-zinc-500">Pārvaldi klientus, kontaktus, rekvizītus un lokācijas.</p></div>
        {!formOpen && <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {isAdmin && <button type="button" onClick={() => void copyPortalLoginLink()} className="flex items-center gap-2 rounded-lg border border-violet-300 px-3 py-2 font-semibold text-violet-700 dark:border-violet-700 dark:text-violet-300" title="Nokopēt partnera login saiti" aria-label="Nokopēt partnera login saiti"><Handshake size={18} /><UserRoundKeyIcon size={18} /></button>}
          <button type="button" onClick={() => clearForm(false)} className="flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 font-semibold text-white"><Plus size={18} /> Pievienot jaunu</button>
        </div>}
      </div>
      {message && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-200">{message}</p>}

      {formOpen && <section className="space-y-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{editingId ? "Rediģēt partneri" : "Pievienot partneri"}</h2>
          <button type="button" onClick={() => clearForm()} className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Aizvērt formu" title="Aizvērt"><X size={20} /></button>
        </div>
        <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-700">
          <span className="block text-sm font-medium">Partnera logo</span>
          <div className="flex flex-wrap items-center gap-3">
            {(logoPreview || (!removeLogo && logoUrl)) && <div className="relative"><img src={logoPreview || logoUrl || ""} alt="Partnera logo priekšskatījums" className="h-24 w-24 rounded-xl border border-zinc-200 bg-white object-contain p-2" /><button type="button" onClick={() => { setLogoFile(null); setLogoPreview(null); setRemoveLogo(true); }} className="absolute -right-2 -top-2 rounded-full bg-red-600 p-1 text-white" aria-label="Dzēst partnera logo"><X size={16} /></button></div>}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium dark:border-zinc-600"><ImagePlus size={18} />{logoUrl && !removeLogo ? "Mainīt logo" : "Pievienot logo"}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 5 * 1024 * 1024) { setMessage("Logo faila izmērs nedrīkst pārsniegt 5 MB."); event.target.value = ""; return; } if (logoPreview) URL.revokeObjectURL(logoPreview); setLogoFile(file); setLogoPreview(URL.createObjectURL(file)); setRemoveLogo(false); event.target.value = ""; }} /></label>
          </div>
          <p className="text-xs text-zinc-500">JPG, PNG vai WEBP fails līdz 5 MB.</p>
        </div>
        <label className="block space-y-1 text-sm"><span className="font-medium">Partnera nosaukums</span><input value={form.display_name} onChange={(event) => setForm((current) => ({ ...current, display_name: event.target.value }))} placeholder="Ja atstāj tukšu, izmantos uzņēmuma nosaukumu vai vārdu" className={inputClass} /></label>

        <div className="border-t border-zinc-200 pt-4 dark:border-zinc-700">
          <h3 className="mb-3 font-semibold">Partnera rekvizīti</h3>
          <div className="mb-3 flex gap-4">
            <label className="flex items-center gap-2"><input type="radio" checked={form.partner_type === "company"} onChange={() => setForm((current) => ({ ...current, partner_type: "company" }))} /> Uzņēmums</label>
            <label className="flex items-center gap-2"><input type="radio" checked={form.partner_type === "private"} onChange={() => setForm((current) => ({ ...current, partner_type: "private" }))} /> Privātpersona</label>
          </div>
          {form.partner_type === "company" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setCompanySearchField(null); setCompanySuggestions([]); } }}>
                <label className="space-y-1 text-sm"><span className="font-medium">Uzņēmuma nosaukums *</span><input value={form.company_name} onFocus={() => setCompanySearchField("name")} onChange={(event) => { selectedCompanyNameRef.current = ""; setForm((current) => ({ ...current, company_name: event.target.value, registration_number: "" })); }} autoComplete="off" className={inputClass} /></label>
                {companySearchField === "name" && companySearchLoading && <span className="mt-1 block text-xs text-zinc-500">Meklē uzņēmumu...</span>}
                {companySearchField === "name" && companySuggestions.length > 0 && <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  {companySuggestions.map((company) => <button key={`${company.registrationNumber}-${company.name}`} type="button" onPointerDown={(event) => { event.preventDefault(); selectCompany(company); }} onClick={() => selectCompany(company)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-zinc-800"><strong className="block">{company.name}</strong><span className="block text-xs text-zinc-500">Reģ. Nr. {company.registrationNumber}{company.address ? ` · ${company.address}` : ""}</span></button>)}
                </div>}
              </div>
              <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setCompanySearchField(null); setCompanySuggestions([]); } }}>
                <label className="space-y-1 text-sm"><span className="font-medium">Reģistrācijas/PVN numurs *</span><input value={form.registration_number} onFocus={() => setCompanySearchField("registration")} onChange={(event) => setForm((current) => ({ ...current, registration_number: event.target.value }))} autoComplete="off" className={inputClass} /></label>
                {companySearchField === "registration" && companySearchLoading && <span className="mt-1 block text-xs text-zinc-500">Meklē uzņēmumu...</span>}
                {companySearchField === "registration" && companySuggestions.length > 0 && <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  {companySuggestions.map((company) => <button key={`${company.registrationNumber}-${company.name}`} type="button" onPointerDown={(event) => { event.preventDefault(); selectCompany(company); }} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-zinc-800"><strong className="block">{company.name}</strong><span className="block text-xs text-zinc-500">Reģ. Nr. {company.registrationNumber}{company.address ? ` · ${company.address}` : ""}</span></button>)}
                </div>}
              </div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm"><span className="font-medium">Vārds *</span><input value={form.first_name} onChange={(event) => setForm((current) => ({ ...current, first_name: event.target.value }))} className={inputClass} /></label>
              <label className="space-y-1 text-sm"><span className="font-medium">Uzvārds</span><input value={form.last_name} onChange={(event) => setForm((current) => ({ ...current, last_name: event.target.value }))} className={inputClass} /></label>
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-700">
          <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">Kontaktpersonas</h3><button type="button" onClick={() => setContacts((current) => [...current, { name: "", phone: "+371", sort_order: current.length }])} className="flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm dark:border-zinc-600"><Plus size={16} /> Pievienot</button></div>
          {contacts.map((contact, index) => <div key={contact.id ?? `new-${index}`} className="grid items-end gap-2 rounded-lg border border-zinc-200 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] dark:border-zinc-700">
            <label className="space-y-1 text-sm"><span className="font-medium">Kontaktpersona *</span><input value={contact.name} onChange={(event) => setContacts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} className={inputClass} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Tālrunis *</span><input type="tel" value={contact.phone} onChange={(event) => setContacts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, phone: normalizeInternationalPhoneInput(event.target.value) } : item))} placeholder="+37120123456" maxLength={30} className={inputClass} /></label>
            <button type="button" disabled={contacts.length === 1} onClick={() => setContacts((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="justify-self-end rounded-lg border border-red-300 p-2.5 text-red-600 disabled:opacity-30 dark:border-red-800" aria-label="Dzēst kontaktpersonu"><Trash2 size={18} /></button>
          </div>)}
          <label className="block space-y-1 text-sm"><span className="font-medium">E-pasts *</span><input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className={inputClass} /></label>
        </div>

        <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-700">
          <h3 className="font-semibold">Lokācija</h3>
          <AddressField id="partner-address" value={form.address} onChange={(address) => setForm((current) => ({ ...current, address }))} onMapFocus={(nextPoint) => { setPoint(nextPoint); setFocusPoint(nextPoint); }} onLocationImport={updatePoint} />
          <LocationPicker key={`${editingId ?? "new"}-${formOpen}`} point={point} focusPoint={focusPoint} onChange={updatePoint} active={formOpen} />
        </div>

        <button type="button" onClick={() => void savePartner()} disabled={saving} className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50 sm:w-auto">{editingId ? <Check size={18} /> : <Plus size={18} />}{saving ? "Saglabā..." : "Saglabāt"}</button>
      </section>}

      <section className="space-y-3">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><h2 className="font-semibold">Partneri ({partners.length})</h2><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Meklēt partneri" className={`${inputClass} sm:max-w-xs`} /></div>
        {filteredPartners.length === 0 ? <p className="rounded-xl border border-dashed border-zinc-300 p-5 text-sm text-zinc-500 dark:border-zinc-700">Partneri nav atrasti.</p> : filteredPartners.map((partner) => {
          const profileReady = partnerProfileReady(partner);
          return (
          <article key={partner.id} className="flex items-start justify-between gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
            <div className="flex min-w-0 gap-3">{partner.logo_url ? <img src={partner.logo_url} alt={`${partner.display_name} logo`} className="h-10 w-10 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-1" /> : <div className="mt-0.5 rounded-lg bg-blue-50 p-2 text-blue-700 dark:bg-blue-950 dark:text-blue-300">{partner.partner_type === "company" ? <Building2 size={20} /> : <UserRound size={20} />}</div>}<div className="min-w-0"><h3 className="font-semibold">{partner.display_name}</h3>{partner.company_name && partner.company_name !== partner.display_name && <p className="text-sm text-zinc-500">{partner.company_name}</p>}{partner.registration_number && <p className="text-sm text-zinc-500">Reģ./PVN: {partner.registration_number}</p>}{partner.contacts.map((contact) => <p key={contact.id ?? `${contact.name}-${contact.phone}`} className="text-sm text-zinc-500">{contact.name}: {contact.phone}</p>)}<p className="text-sm text-zinc-500">{partner.address}</p>{partner.email && <p className="text-sm text-zinc-500">{partner.email}</p>}</div></div>
            <div className="relative flex shrink-0 gap-2" data-partner-link-menu>
              {isAdmin && <button type="button" onClick={() => void createOrCopyPortalLink(partner.id)} className={`rounded-lg border p-2 ${portalAccess[partner.id]?.blocked ? "border-red-300 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950" : portalAccess[partner.id]?.hasAccount ? "border-green-300 bg-green-50 text-green-600 dark:border-green-800 dark:bg-green-950" : portalAccess[partner.id]?.active ? "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-700 dark:bg-amber-950" : "border-zinc-300 text-violet-600 dark:border-zinc-600"}`} aria-label={portalAccess[partner.id]?.blocked ? "Konts bloķēts" : portalAccess[partner.id]?.hasAccount ? "Konts reģistrēts" : portalAccess[partner.id]?.active ? "Gaida reģistrāciju" : "Izveidot partnera konta saiti"} title={portalAccess[partner.id]?.blocked ? "Konts bloķēts" : portalAccess[partner.id]?.hasAccount ? "Konts reģistrēts" : portalAccess[partner.id]?.active ? "Gaida reģistrāciju" : "Izveidot partnera konta reģistrācijas saiti"}><KeyRound size={18} /></button>}
              {isAdmin && <button type="button" disabled={!profileReady} onClick={() => router.push(`/partner-portal/test?partnerId=${partner.id}`)} className="rounded-lg border border-amber-300 p-2 text-amber-600 disabled:cursor-not-allowed disabled:opacity-35 dark:border-amber-700" aria-label="Atvērt testa portālu" title={profileReady ? "Atvērt izolētu testa portālu" : "Vispirms aizpildi obligātos partnera laukus"}><HatGlassesIcon size={18} /></button>}
              <button type="button" disabled={!profileReady} onClick={() => { setLinkMenuPartnerId((current) => current === partner.id ? null : partner.id); setShareMenuPartnerId(null); setAccountMenuPartnerId(null); }} className="rounded-lg border border-zinc-300 p-2 text-blue-600 disabled:cursor-not-allowed disabled:opacity-35 dark:border-zinc-600" aria-label="Pieteikuma saite" title={profileReady ? "Pieteikuma saite" : "Vispirms aizpildi obligātos partnera laukus"}><Link2 size={18} /></button>
              <button type="button" onClick={() => editPartner(partner)} className="rounded-lg border border-zinc-300 p-2 dark:border-zinc-600" aria-label="Rediģēt partneri"><Pencil size={18} /></button><button type="button" onClick={() => void deletePartner(partner)} className="rounded-lg border border-red-300 p-2 text-red-600 dark:border-red-800" aria-label="Dzēst partneri"><Trash2 size={18} /></button>
              {accountMenuPartnerId === partner.id && portalAccess[partner.id]?.hasAccount && <div className="absolute right-0 top-11 z-30 w-72 space-y-1 rounded-xl border border-zinc-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                <div className="px-3 py-2 text-sm">
                  <p className="font-semibold">Partnera portāla konts</p>
                  {portalAccess[partner.id]?.email && <p className="break-all text-zinc-500">{portalAccess[partner.id]?.email}</p>}
                  <p className={portalAccess[partner.id]?.blocked ? "text-red-600" : portalAccess[partner.id]?.confirmed ? "text-green-600" : "text-amber-600"}>{portalAccess[partner.id]?.blocked ? "Bloķēts" : portalAccess[partner.id]?.confirmed ? "Aktīvs" : "Gaida e-pasta apstiprinājumu"}</p>
                </div>
                {portalAccess[partner.id]?.blocked
                  ? <button type="button" disabled={accountBusyPartnerId === partner.id} onClick={() => void updatePortalAccount(partner, "unblock")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><LockOpen size={17} /> Atbloķēt</button>
                  : <button type="button" disabled={accountBusyPartnerId === partner.id} onClick={() => void updatePortalAccount(partner, "block")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><Lock size={17} /> Bloķēt</button>}
                <button type="button" disabled={accountBusyPartnerId === partner.id} onClick={() => void updatePortalAccount(partner, "delete_account")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><Trash2 size={17} /> Dzēst kontu</button>
              </div>}
              {linkMenuPartnerId === partner.id && <div className="absolute right-0 top-11 z-30 w-64 space-y-1 rounded-xl border border-zinc-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                {!requestLinks[partner.id]?.active ? <button type="button" disabled={linkBusyPartnerId === partner.id} onClick={() => void updatePartnerLink(partner.id, "create")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><Link2 size={17} /> Izveidot pieteikuma saiti</button> : <>
                  <button type="button" onClick={() => setShareMenuPartnerId((current) => current === partner.id ? null : partner.id)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"><Share2 size={17} /> Dalīties</button>
                  {shareMenuPartnerId === partner.id && <div className="ml-3 space-y-1 border-l border-zinc-200 pl-2 dark:border-zinc-700">
                    <button type="button" onClick={() => sharePartnerLinkByWhatsApp(requestLinks[partner.id].url)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"><MessageCircle size={17} /> WhatsApp</button>
                    <button type="button" onClick={() => sharePartnerLinkByEmail(partner, requestLinks[partner.id].url)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"><Mail size={17} /> E-pasts</button>
                    <button type="button" onClick={() => void copyPartnerLink(requestLinks[partner.id].url)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"><Copy size={17} /> Kopēt saiti</button>
                  </div>}
                  <button type="button" onClick={() => { setCopiedLinkPartnerId(null); setVisibleLinkPartnerId(partner.id); setLinkMenuPartnerId(null); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"><Eye size={17} /> Parādīt pilno saiti</button>
                  <button type="button" disabled={linkBusyPartnerId === partner.id} onClick={() => void updatePartnerLink(partner.id, "deactivate")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><Link2Off size={17} /> Deaktivizēt saiti</button>
                  <button type="button" disabled={linkBusyPartnerId === partner.id} onClick={() => void updatePartnerLink(partner.id, "rotate")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"><RefreshCw size={17} /> Izveidot jaunu saiti</button>
                </>}
              </div>}
            </div>
          </article>
          );
        })}
      </section>

      {visibleLinkPartnerId !== null && requestLinks[visibleLinkPartnerId]?.active && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onPointerDown={(event) => { if (event.target === event.currentTarget) setVisibleLinkPartnerId(null); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="partner-link-title" className="w-full max-w-lg rounded-xl bg-white p-4 shadow-2xl dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="partner-link-title" className="font-semibold">Pieteikuma saite</h2>
            <button type="button" onClick={() => setVisibleLinkPartnerId(null)} className="rounded-lg p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Aizvērt"><X size={20} /></button>
          </div>
          <div className="flex items-start gap-2 rounded-lg bg-zinc-100 p-3 dark:bg-zinc-800">
            <a href={requestLinks[visibleLinkPartnerId].url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-all text-sm text-blue-600 underline">{requestLinks[visibleLinkPartnerId].url}</a>
            <button type="button" onClick={() => void copyVisiblePartnerLink(visibleLinkPartnerId, requestLinks[visibleLinkPartnerId].url)} className="shrink-0 rounded-lg border border-zinc-300 p-2 text-blue-600 dark:border-zinc-600" aria-label="Kopēt saiti" title="Kopēt saiti"><Copy size={18} /></button>
          </div>
          {copiedLinkPartnerId === visibleLinkPartnerId && <p role="status" className="mt-3 text-sm font-medium text-green-600">Saite nokopēta.</p>}
        </div>
      </div>}
    </div>
  );
}
