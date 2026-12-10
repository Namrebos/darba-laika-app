"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import imageCompression from "browser-image-compression";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ImagePlus,
  Send,
  Save,
  Repeat2,
  Trash2,
  Truck,
  UserPlus,
  X,
} from "lucide-react";
import AddressField from "@/app/components/AddressField";
import { countryCodes, isValidPhone, normalizePhoneInput, phoneDigits } from "@/lib/phoneInput";
import { shortPartnerName } from "@/lib/partnerName";
import { supabase } from "@/lib/supabaseClient";

const LocationPicker = dynamic(
  () => import("@/app/components/LocationPicker"),
  { ssr: false },
);

type PartyType = "private" | "company";
type Point = { lat: number; lng: number };
type CompanySuggestion = {
  name: string;
  registrationNumber: string;
  address: string;
};

type Partner = {
  id: number;
  display_name: string;
  partner_type: PartyType;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  registration_number: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  contact_name: string | null;
  phone: string;
  email: string | null;
  partner_contacts: Array<{
    name: string;
    phone: string;
    sort_order: number;
  }>;
};

export type PartnerPreset = {
  valid: boolean;
  partner: Omit<Partner, "partner_contacts">;
  contacts: Partner["partner_contacts"];
};

const partnerSelect =
  "id, display_name, partner_type, first_name, last_name, company_name, registration_number, address, latitude, longitude, contact_name, phone, email, partner_contacts(name, phone, sort_order)";

type FormState = {
  sender_type: PartyType;
  sender_first_name: string;
  sender_last_name: string;
  sender_company_name: string;
  sender_registration_number: string;
  sender_phone_code: string;
  sender_phone: string;
  sender_address: string;
  sender_email: string;
  recipient_type: PartyType;
  recipient_first_name: string;
  recipient_last_name: string;
  recipient_company_name: string;
  recipient_registration_number: string;
  recipient_phone_code: string;
  recipient_phone: string;
  pickup_contact_name: string;
  pickup_contact_phone_code: string;
  pickup_contact_phone: string;
  dropoff_contact_name: string;
  dropoff_contact_phone_code: string;
  dropoff_contact_phone: string;
  pickup_address: string;
  pickup_date: string;
  pickup_time: string;
  pickup_notes: string;
  dropoff_address: string;
  dropoff_date: string;
  dropoff_time: string;
  dropoff_notes: string;
  cargo_type: string;
  additional_notes: string;
};

type AdditionalDropoff = {
  id: string;
  address: string;
  point: Point | null;
  focusPoint: Point | null;
  contactName: string;
  phoneCode: string;
  phone: string;
  date: string;
  time: string;
  notes: string;
};

const initialForm: FormState = {
  sender_type: "private",
  sender_first_name: "",
  sender_last_name: "",
  sender_company_name: "",
  sender_registration_number: "",
  sender_phone_code: "+371",
  sender_phone: "",
  sender_address: "",
  sender_email: "",
  recipient_type: "private",
  recipient_first_name: "",
  recipient_last_name: "",
  recipient_company_name: "",
  recipient_registration_number: "",
  recipient_phone_code: "+371",
  recipient_phone: "",
  pickup_contact_name: "",
  pickup_contact_phone_code: "+371",
  pickup_contact_phone: "",
  dropoff_contact_name: "",
  dropoff_contact_phone_code: "+371",
  dropoff_contact_phone: "",
  pickup_address: "",
  pickup_date: "",
  pickup_time: "",
  pickup_notes: "",
  dropoff_address: "",
  dropoff_date: "",
  dropoff_time: "",
  dropoff_notes: "",
  cargo_type: "",
  additional_notes: "",
};

const defaultCargoTypes = [
  "Būvmateriāli",
  "Lauksaimniecības tehnika",
  "Celtniecības tehnika",
  "Automašīna",
];

type CargoTypeOption = { id: number; name: string; parent_id: number | null };
type CustomCargoWeight = { category_id: number; category_name: string; name: string };
// Jauns tehnikas veids no "Cits": pagaidu id ir negatīvs, īsto piešķir serveris.
type CustomCargoCategory = { temp_id: number; parent_id: number; name: string };

function parseCargoValue(value: string) {
  const [type, details = ""] = value.split(":", 2);
  return {
    type: type.trim(),
    details: details.split(";").map((item) => item.trim()).filter(Boolean),
  };
}

const cargoDetailsPrefix = "Krava: ";

function parseCargoNotes(value: string) {
  const lines = value.split("\n");
  if (!lines[0]?.startsWith(cargoDetailsPrefix)) return { details: [] as string[], notes: value };
  return {
    details: lines[0].slice(cargoDetailsPrefix.length).split(";").map((item) => item.trim()).filter(Boolean),
    notes: lines.slice(1).join("\n").trim(),
  };
}

function FieldLabel({
  children,
  required = false,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <span className="mb-1 block text-sm font-semibold text-slate-800">
      {children}
      {required && <span className="text-red-500"> *</span>}
    </span>
  );
}

function dateTimeLabel(date: string, time: string, placeholder: string) {
  if (!date) return placeholder;
  const [year, month, day] = date.split("-");
  const formattedDate = `${day}.${month}.${year}.`;
  return time ? `${formattedDate} ${time.slice(0, 5)}` : formattedDate;
}

function localDateTimeParts() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
}

function dateTimeNotInPast(date: string, time: string) {
  if (!date) return false;
  const now = localDateTimeParts();
  return dateTimeNotBefore(date, time, now);
}

function dateTimeNotBefore(
  date: string,
  time: string,
  minimum: { date: string; time: string },
) {
  if (!date) return false;
  if (date > minimum.date) return true;
  if (date < minimum.date) return false;
  return !time || time >= minimum.time;
}

function DateTimeField({
  label,
  date,
  time,
  min,
  onChange,
}: {
  label: string;
  date: string;
  time: string;
  min?: string;
  onChange: (date: string, time: string) => void;
}) {
  const pickerValue = date ? `${date}T${time || "09:00"}` : "";

  return (
    <div>
      <FieldLabel required>{label}</FieldLabel>
      <div className="relative">
        <div className="form-input flex min-h-12 w-full items-center gap-3 text-left">
          <CalendarClock size={20} className="shrink-0 text-blue-600" />
          <span className={date ? "font-medium" : "text-slate-400"}>
            {dateTimeLabel(date, time, "Izvēlēties datumu un laiku")}
          </span>
        </div>
        <input
          type="datetime-local"
          value={pickerValue}
          min={min}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker();
            } catch {
              // Safari atver sistēmas izvēlni ar pašu uzticamo pieskārienu.
            }
          }}
          onChange={(event) => {
            const [nextDate = "", nextTime = ""] =
              event.currentTarget.value.split("T");
            onChange(nextDate, nextTime.slice(0, 5));
          }}
          aria-label={label}
          className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  );
}

function PartyFields({
  prefix,
  form,
  update,
}: {
  prefix: "sender" | "recipient";
  form: FormState;
  update: (changes: Partial<FormState>) => void;
}) {
  const typeKey = `${prefix}_type` as const;
  const partyType = form[typeKey];
  const field = (name: string) =>
    `${prefix}_${name}` as keyof FormState;
  const phone = String(form[field("phone")]);
  const phoneCode = String(form[field("phone_code")]);
  const phoneInvalid = phone.length > 0 && !isValidPhone(phoneCode, phone);
  const phoneErrorId = `${prefix}-phone-error`;
  const companyName = String(form[field("company_name")]);
  const registrationNumber = String(form[field("registration_number")]);
  const [companySuggestions, setCompanySuggestions] = useState<
    CompanySuggestion[]
  >([]);
  const [companySearchLoading, setCompanySearchLoading] = useState(false);
  const [companySearchField, setCompanySearchField] = useState<
    "name" | "registration" | null
  >(null);
  const selectedCompanyNameRef = useRef("");

  useEffect(() => {
    const query = (companySearchField === "registration"
      ? registrationNumber
      : companyName
    ).trim();
    if (
      companySearchField === "name" &&
      query === selectedCompanyNameRef.current
    ) {
      setCompanySuggestions([]);
      setCompanySearchLoading(false);
      return;
    }
    if (!companySearchField || partyType !== "company" || query.length < 2) {
      setCompanySuggestions([]);
      setCompanySearchLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCompanySearchLoading(true);
      try {
        const response = await fetch(
          `/api/companies?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          setCompanySuggestions([]);
          return;
        }
        const payload = (await response.json()) as {
          companies?: CompanySuggestion[];
        };
        setCompanySuggestions(payload.companies || []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setCompanySuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) setCompanySearchLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [companyName, companySearchField, partyType, registrationNumber]);

  const selectCompany = (company: CompanySuggestion) => {
    selectedCompanyNameRef.current = company.name.trim();
    setCompanySearchField(null);
    setCompanySearchLoading(false);
    setCompanySuggestions([]);
    update({
      [field("company_name")]: company.name,
      [field("registration_number")]: company.registrationNumber,
      ...(prefix === "sender" && company.address
        ? { sender_address: company.address }
        : {}),
    });
  };

  const suggestionMenu = companySuggestions.length > 0 && (
    <div
      role="listbox"
      className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
    >
      {companySuggestions.map((company) => (
        <button
          key={`${company.registrationNumber}-${company.name}`}
          type="button"
          role="option"
          aria-selected="false"
          onPointerDown={(event) => {
            event.preventDefault();
            selectCompany(company);
          }}
          className="block w-full rounded-lg px-3 py-2 text-left hover:bg-blue-50"
        >
          <span className="block text-sm font-semibold text-slate-900">
            {company.name}
          </span>
          <span className="block text-xs text-slate-600">
            Reģ. Nr. {company.registrationNumber}
            {company.address ? ` · ${company.address}` : ""}
          </span>
        </button>
      ))}
      <p className="px-3 py-1 text-[11px] text-slate-500">
        Datu avots: Latvijas Republikas Uzņēmumu reģistra atvērtie dati
      </p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel required>Klienta veids</FieldLabel>
        <div className="flex flex-wrap gap-5">
          {(
            [
              ["private", "Privātpersona"],
              ["company", "Juridiska persona"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                checked={partyType === value}
                onChange={() => update({ [typeKey]: value })}
                className="h-4 w-4 accent-blue-600"
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      {partyType === "private" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <FieldLabel required>Vārds</FieldLabel>
            <input
              value={String(form[field("first_name")])}
              onChange={(event) =>
                update({ [field("first_name")]: event.target.value })
              }
              className="form-input"
              maxLength={60}
            />
          </label>
          <label>
            <FieldLabel>Uzvārds</FieldLabel>
            <input
              value={String(form[field("last_name")])}
              onChange={(event) =>
                update({ [field("last_name")]: event.target.value })
              }
              className="form-input"
              maxLength={60}
            />
          </label>
        </div>
      ) : (
        <div className="space-y-3">
          <div
            className="relative"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setCompanySearchField(null);
                setCompanySuggestions([]);
              }
            }}
          >
            <label htmlFor={`${prefix}-company-name`}>
              <FieldLabel required>Uzņēmuma nosaukums</FieldLabel>
            </label>
            <input
              id={`${prefix}-company-name`}
              value={companyName}
              onFocus={() => setCompanySearchField("name")}
              onChange={(event) => {
                selectedCompanyNameRef.current = "";
                update({
                  [field("company_name")]: event.target.value,
                  [field("registration_number")]: "",
                });
              }}
              className="form-input"
              maxLength={120}
              autoComplete="off"
              aria-autocomplete="list"
            />
            {companySearchField === "name" && companySearchLoading && (
              <span className="mt-1 block text-xs text-slate-500">
                Meklē uzņēmumu...
              </span>
            )}
            {companySearchField === "name" && suggestionMenu}
          </div>
          <label className="relative">
            <FieldLabel>Reģistrācijas/PVN numurs</FieldLabel>
            <input
              value={registrationNumber}
              onFocus={() => setCompanySearchField("registration")}
              onChange={(event) =>
                update({
                  [field("registration_number")]: event.target.value,
                })
              }
              className="form-input"
              maxLength={30}
              autoComplete="off"
            />
            {companySearchField === "registration" && suggestionMenu}
          </label>
        </div>
      )}

      <div>
        <FieldLabel required>Tālrunis</FieldLabel>
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
          <select
            value={phoneCode}
            onChange={(event) =>
              update({ [field("phone_code")]: event.target.value })
            }
            className="form-input"
            aria-label="Valsts tālruņa kods"
          >
            {countryCodes.map(([code]) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(event) => {
              const normalized = normalizePhoneInput(
                event.target.value,
                phoneCode,
              );
              update({
                [field("phone_code")]: normalized.code,
                [field("phone")]: normalized.subscriber,
              });
            }}
            className="form-input"
            placeholder="20 123 456"
            maxLength={30}
            aria-invalid={phoneInvalid}
            aria-describedby={phoneInvalid ? phoneErrorId : undefined}
          />
        </div>
        {phoneInvalid && (
          <span id={phoneErrorId} className="mt-1 block text-sm text-red-600">
            {phoneCode === "+371"
              ? "Ievadiet tieši 8 tālruņa numura ciparus."
              : "Ievadiet korektu tālruņa numuru."}
          </span>
        )}
      </div>
      {prefix === "sender" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <FieldLabel>Adrese</FieldLabel>
            <input
              value={form.sender_address}
              onChange={(event) => update({ sender_address: event.target.value })}
              className="form-input"
              maxLength={250}
            />
          </label>
          <label>
            <FieldLabel>E-pasts</FieldLabel>
            <input
              type="email"
              value={form.sender_email}
              onChange={(event) => update({ sender_email: event.target.value })}
              className="form-input"
              maxLength={150}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function FormCard({
  title,
  children,
  className = "",
  actions,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  actions?: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function ContactFields({ prefix, form, update }: { prefix: "pickup" | "dropoff"; form: FormState; update: (changes: Partial<FormState>) => void }) {
  const nameKey = `${prefix}_contact_name` as "pickup_contact_name" | "dropoff_contact_name";
  const codeKey = `${prefix}_contact_phone_code` as "pickup_contact_phone_code" | "dropoff_contact_phone_code";
  const phoneKey = `${prefix}_contact_phone` as "pickup_contact_phone" | "dropoff_contact_phone";
  const phoneInvalid = form[phoneKey].length > 0 && !isValidPhone(form[codeKey], form[phoneKey]);
  return <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
    <label><FieldLabel required>Kontaktpersona</FieldLabel><input value={form[nameKey]} onChange={(event) => update({ [nameKey]: event.target.value })} className="form-input" maxLength={120}/></label>
    <div><FieldLabel required>Kontakttālrunis</FieldLabel><div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><select value={form[codeKey]} onChange={(event) => update({ [codeKey]: event.target.value })} className="form-input" aria-label="Valsts tālruņa kods">{countryCodes.map(([code]) => <option key={code} value={code}>{code}</option>)}</select><input type="tel" inputMode="numeric" value={form[phoneKey]} onChange={(event) => { const normalized = normalizePhoneInput(event.target.value, form[codeKey]); update({ [codeKey]: normalized.code, [phoneKey]: normalized.subscriber }); }} onPaste={(event) => { const pasted = event.clipboardData.getData("text"); if (!pasted) return; event.preventDefault(); const normalized = normalizePhoneInput(pasted, form[codeKey]); update({ [codeKey]: normalized.code, [phoneKey]: normalized.subscriber }); }} className="form-input" maxLength={30} aria-invalid={phoneInvalid}/></div>{phoneInvalid && <span className="mt-1 block text-sm text-red-600">{form[codeKey] === "+371" ? "Ievadiet tieši 8 tālruņa numura ciparus." : "Ievadiet korektu tālruņa numuru."}</span>}</div>
  </div>;
}

export default function RequestForm({
  token,
  initiallyValid,
  internal = false,
  sourceRequestId,
  partnerPreset = null,
  testPartnerId,
  partnerPortalRepeat = false,
  partnerPortal = false,
  partnerDraftId,
}: {
  token: string;
  initiallyValid: boolean;
  internal?: boolean;
  sourceRequestId?: number;
  partnerPreset?: PartnerPreset | null;
  testPartnerId?: number;
  partnerPortalRepeat?: boolean;
  partnerPortal?: boolean;
  partnerDraftId?: number;
}) {
  const [form, setForm] = useState<FormState>(initialForm);
  const [pickupPoint, setPickupPoint] = useState<Point | null>(null);
  const [dropoffPoint, setDropoffPoint] = useState<Point | null>(null);
  const [pickupFocus, setPickupFocus] = useState<Point | null>(null);
  const [dropoffFocus, setDropoffFocus] = useState<Point | null>(null);
  const [additionalDropoffs, setAdditionalDropoffs] = useState<AdditionalDropoff[]>([]);
  const [images, setImages] = useState<File[]>([]);
  const [step, setStep] = useState(1);
  const [customCargo, setCustomCargo] = useState("");
  const [selectedCargoDetails, setSelectedCargoDetails] = useState<string[]>([]);
  const [pickerCategoryId, setPickerCategoryId] = useState("");
  const [pendingCargoIndex, setPendingCargoIndex] = useState<number | null>(null);
  const [customWeightOpen, setCustomWeightOpen] = useState(false);
  const [customWeightInput, setCustomWeightInput] = useState("");
  const [customCargoWeights, setCustomCargoWeights] = useState<CustomCargoWeight[]>([]);
  const [cargoUsage, setCargoUsage] = useState<Record<number, number>>({});
  const [customCargoCategories, setCustomCargoCategories] = useState<CustomCargoCategory[]>([]);
  const [customCategoryOpen, setCustomCategoryOpen] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState("");
  const [cargoTypes, setCargoTypes] = useState<CargoTypeOption[]>(
    defaultCargoTypes.map((name, index) => ({ id: -(index + 1), name, parent_id: null })),
  );
  const [submitting, setSubmitting] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [internalAccess, setInternalAccess] = useState<
    "checking" | "allowed" | "denied"
  >(internal || testPartnerId ? "checking" : "allowed");
  const [partners, setPartners] = useState<Partner[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [newCustomerOpen, setNewCustomerOpen] = useState(
    !internal || Boolean(sourceRequestId),
  );
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [partnerMessage, setPartnerMessage] = useState("");
  const [internalCanManagePartners, setInternalCanManagePartners] = useState(false);
  const [recipientOpen, setRecipientOpen] = useState(false);
  const [recipientSameAsSender, setRecipientSameAsSender] = useState(true);
  // Atpakaļceļš: vienā nosūtīšanā izveido arī otru pieteikumu ar apgrieztu maršrutu.
  const [returnTrip, setReturnTrip] = useState(false);
  const [returnDate, setReturnDate] = useState("");
  const [returnTime, setReturnTime] = useState("");
  const [returnResult, setReturnResult] = useState<"" | "created" | "failed">("");
  const isPartnerRequest = Boolean(partnerPreset?.valid && partnerPreset.partner);
  const pickupReverseRequest = useRef(0);
  const dropoffReverseRequest = useRef(0);
  const formOpenedAtRef = useRef(localDateTimeParts());
  const formTopRef = useRef<HTMLDivElement>(null);
  const successTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!partnerPreset?.valid || !partnerPreset.partner) return;
    const partner: Partner = {
      ...partnerPreset.partner,
      partner_contacts: partnerPreset.contacts || [],
    };
    const primaryContact = [...partner.partner_contacts].sort(
      (a, b) => a.sort_order - b.sort_order,
    )[0];
    const contactPhone = primaryContact?.phone || partner.phone;
    const compactPhone = contactPhone.replace(/\D/g, "");
    const matchedCode = countryCodes.find(([code]) =>
      compactPhone.startsWith(code.slice(1)),
    )?.[0] || "+371";
    const phoneNumber = compactPhone.slice(matchedCode.length - 1);
    setSelectedPartnerId(String(partner.id));
    setNewCustomerOpen(true);
    setForm((current) => ({
      ...current,
      sender_type: partner.partner_type,
      sender_first_name: partner.partner_type === "private" ? partner.first_name || "" : "",
      sender_last_name: partner.partner_type === "private" ? partner.last_name || "" : "",
      sender_company_name: partner.partner_type === "company" ? partner.company_name || "" : "",
      sender_registration_number: partner.partner_type === "company" ? partner.registration_number || "" : "",
      sender_phone_code: matchedCode,
      sender_phone: phoneNumber,
      sender_address: partner.address,
      sender_email: partner.email || "",
      pickup_address: partner.address,
      pickup_contact_name: primaryContact?.name || partner.contact_name || partner.display_name,
      pickup_contact_phone_code: matchedCode,
      pickup_contact_phone: phoneNumber,
    }));
    if (typeof partner.latitude === "number" && typeof partner.longitude === "number") {
      const point = { lat: partner.latitude, lng: partner.longitude };
      setPickupPoint(point);
      setPickupFocus(point);
    }
  }, [partnerPreset]);

  useEffect(() => {
    if (!partnerPortal || !partnerDraftId) return;
    async function loadDraft() {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(`/api/partner-portal/drafts/${partnerDraftId}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${data.session?.access_token || ""}` },
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Melnrakstu neizdevās ielādēt.");
        return;
      }
      const payload = result.draft?.payload as {
        form?: Partial<FormState>;
        pickupPoint?: Point | null;
        dropoffPoint?: Point | null;
        additionalDropoffs?: AdditionalDropoff[];
        customCargo?: string;
        selectedCargoDetails?: string[];
        customCargoWeights?: CustomCargoWeight[];
        customCargoCategories?: CustomCargoCategory[];
        recipientSameAsSender?: boolean;
      } | undefined;
      if (!payload) return;
      if (payload.form) setForm((current) => ({ ...current, ...payload.form }));
      if (payload.pickupPoint) { setPickupPoint(payload.pickupPoint); setPickupFocus(payload.pickupPoint); }
      if (payload.dropoffPoint) { setDropoffPoint(payload.dropoffPoint); setDropoffFocus(payload.dropoffPoint); }
      if (Array.isArray(payload.additionalDropoffs)) setAdditionalDropoffs(payload.additionalDropoffs);
      if (typeof payload.customCargo === "string") {
        setCustomCargo(payload.customCargo);
      }
      if (Array.isArray(payload.selectedCargoDetails)) setSelectedCargoDetails(payload.selectedCargoDetails);
      if (Array.isArray(payload.customCargoWeights)) setCustomCargoWeights(payload.customCargoWeights);
      if (Array.isArray(payload.customCargoCategories)) setCustomCargoCategories(payload.customCargoCategories);
      if (typeof payload.recipientSameAsSender === "boolean") setRecipientSameAsSender(payload.recipientSameAsSender);
    }
    void loadDraft();
  }, [partnerDraftId, partnerPortal]);

  useEffect(() => {
    if (!submitted) return;
    if (partnerPortal) {
      const timeout = window.setTimeout(() => { window.location.href = "/partner-portal"; }, 1800);
      return () => window.clearTimeout(timeout);
    }
    window.requestAnimationFrame(() => {
      successTopRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, [partnerPortal, submitted]);

  useEffect(() => {
    if ((!internal && !partnerPortalRepeat) || !sourceRequestId) return;
    async function loadSource() {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(`/api/transport-requests/${sourceRequestId}`, { headers: { Authorization: `Bearer ${data.session?.access_token || ""}` } });
      const result = await response.json();
      if (!response.ok) { setError(result.error || "Iepriekšējo braucienu neizdevās ielādēt."); return; }
      const request = result.request as Record<string, unknown>;
      const splitPhone = (value: string) => {
        const compact = String(value || "").replace(/\D/g, "");
        const match = countryCodes.find(([code]) => compact.startsWith(code.slice(1)));
        const code = match?.[0] || "+371";
        return { code, number: compact.slice(code.length - 1) };
      };
      const senderPhone = splitPhone(String(request.sender_phone || ""));
      const recipientPhone = splitPhone(String(request.recipient_phone || ""));
      const sourceForm: FormState = {
        sender_type: request.sender_type as PartyType, sender_first_name: String(request.sender_first_name || ""), sender_last_name: String(request.sender_last_name || ""), sender_company_name: String(request.sender_company_name || ""), sender_registration_number: String(request.sender_registration_number || ""), sender_phone_code: senderPhone.code, sender_phone: senderPhone.number, sender_address: String(request.sender_address || ""), sender_email: String(request.sender_email || ""),
        recipient_type: request.recipient_type as PartyType, recipient_first_name: String(request.recipient_first_name || ""), recipient_last_name: String(request.recipient_last_name || ""), recipient_company_name: String(request.recipient_company_name || ""), recipient_registration_number: String(request.recipient_registration_number || ""), recipient_phone_code: recipientPhone.code, recipient_phone: recipientPhone.number,
        pickup_contact_name: String(request.pickup_contact_name || request.sender_company_name || request.sender_first_name || ""), pickup_contact_phone_code: splitPhone(String(request.pickup_contact_phone || request.sender_phone || "")).code, pickup_contact_phone: splitPhone(String(request.pickup_contact_phone || request.sender_phone || "")).number,
        dropoff_contact_name: String(request.dropoff_contact_name || request.recipient_company_name || request.recipient_first_name || ""), dropoff_contact_phone_code: splitPhone(String(request.dropoff_contact_phone || request.recipient_phone || "")).code, dropoff_contact_phone: splitPhone(String(request.dropoff_contact_phone || request.recipient_phone || "")).number,
        pickup_address: String(request.pickup_address || ""), pickup_date: String(request.pickup_date || ""), pickup_time: String(request.pickup_time || "").slice(0, 5), pickup_notes: String(request.pickup_notes || ""),
        dropoff_address: String(request.dropoff_address || ""), dropoff_date: String(request.dropoff_date || ""), dropoff_time: String(request.dropoff_time || "").slice(0, 5), dropoff_notes: String(request.dropoff_notes || ""), cargo_type: String(request.cargo_type || ""), additional_notes: String(request.additional_notes || ""),
      };
      const parsedCargo = parseCargoValue(sourceForm.cargo_type);
      const parsedNotes = parseCargoNotes(sourceForm.additional_notes);
      sourceForm.cargo_type = parsedCargo.type;
      sourceForm.additional_notes = parsedNotes.notes;
      setSelectedCargoDetails(parsedNotes.details.length ? parsedNotes.details : parsedCargo.details);
      setSelectedPartnerId(String(request.partner_id || ""));
      const pickup = { lat: Number(request.pickup_lat), lng: Number(request.pickup_lng) };
      const dropoff = { lat: Number(request.dropoff_lat), lng: Number(request.dropoff_lng) };
      const storedDropoffs = Array.isArray(request.additional_dropoffs)
        ? request.additional_dropoffs as Array<Record<string, unknown>>
        : [];
      const loadedDropoffs = storedDropoffs.map((item, index) => {
        const contactPhone = splitPhone(String(item.contact_phone || ""));
        const lat = Number(item.lat);
        const lng = Number(item.lng);
        const point = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        return {
          id: `stored-${index}`,
          address: String(item.address || ""),
          point,
          focusPoint: point,
          contactName: String(item.contact_name || ""),
          phoneCode: contactPhone.code,
          phone: contactPhone.number,
          date: String(item.date || ""),
          time: String(item.time || "").slice(0, 5),
          notes: String(item.notes || ""),
        };
      });
      if (partnerPortalRepeat) {
        const route: AdditionalDropoff[] = [
          {
            id: "source-pickup",
            address: sourceForm.pickup_address,
            point: pickup,
            focusPoint: pickup,
            contactName: sourceForm.pickup_contact_name,
            phoneCode: sourceForm.pickup_contact_phone_code,
            phone: sourceForm.pickup_contact_phone,
            date: "",
            time: "",
            notes: sourceForm.pickup_notes,
          },
          {
            id: "source-dropoff",
            address: sourceForm.dropoff_address,
            point: dropoff,
            focusPoint: dropoff,
            contactName: sourceForm.dropoff_contact_name,
            phoneCode: sourceForm.dropoff_contact_phone_code,
            phone: sourceForm.dropoff_contact_phone,
            date: "",
            time: "",
            notes: sourceForm.dropoff_notes,
          },
          ...loadedDropoffs.map((item) => ({ ...item, date: "", time: "" })),
        ].reverse();
        const [newPickup, newPrimaryDropoff, ...newAdditionalDropoffs] = route;
        setForm({
          ...sourceForm,
          pickup_address: newPickup.address,
          pickup_contact_name: newPickup.contactName,
          pickup_contact_phone_code: newPickup.phoneCode,
          pickup_contact_phone: newPickup.phone,
          pickup_date: "",
          pickup_time: "",
          pickup_notes: newPickup.notes,
          dropoff_address: newPrimaryDropoff.address,
          dropoff_contact_name: newPrimaryDropoff.contactName,
          dropoff_contact_phone_code: newPrimaryDropoff.phoneCode,
          dropoff_contact_phone: newPrimaryDropoff.phone,
          dropoff_date: "",
          dropoff_time: "",
          dropoff_notes: newPrimaryDropoff.notes,
        });
        setPickupPoint(newPickup.point); setPickupFocus(newPickup.focusPoint);
        setDropoffPoint(newPrimaryDropoff.point); setDropoffFocus(newPrimaryDropoff.focusPoint);
        setAdditionalDropoffs(newAdditionalDropoffs.map((item, index) => ({ ...item, id: `reversed-${index}` })));
      } else {
        setForm(sourceForm);
        setPickupPoint(pickup); setPickupFocus(pickup); setDropoffPoint(dropoff); setDropoffFocus(dropoff);
        setAdditionalDropoffs(loadedDropoffs);
      }
      setRecipientSameAsSender(request.recipient_same_as_sender !== false);
      const copiedImages = await Promise.all((result.images || []).map(async (image: { url: string; fileName: string }) => {
        const fileResponse = await fetch(image.url); const blob = await fileResponse.blob(); return new File([blob], image.fileName, { type: blob.type });
      }));
      setImages(copiedImages);
    }
    void loadSource();
  }, [internal, partnerPortalRepeat, sourceRequestId]);

  useEffect(() => {
    async function loadCargoTypes() {
      const { data, error: cargoTypesError } = await supabase
        .from("cargo_types")
        .select("id, name, parent_id")
        .order("name");
      if (!cargoTypesError && data && data.length > 0) {
        setCargoTypes(data as CargoTypeOption[]);
      }
      try {
        const usageResponse = await fetch("/api/cargo-usage");
        const usage = await usageResponse.json();
        if (usage?.counts && typeof usage.counts === "object") setCargoUsage(usage.counts as Record<number, number>);
      } catch {
        // Ja skaitus neizdodas ielādēt, saraksts paliek alfabētiskā secībā.
      }
    }
    void loadCargoTypes();
  }, []);

  useEffect(() => {
    if (!internal && !testPartnerId) return;

    async function checkInternalAccess() {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) {
        setInternalAccess("denied");
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, can_access_planned_tasks, can_access_partners")
        .eq("id", authData.user.id)
        .single();
      const isAdmin = profile?.role === "admin";
      const canManagePartners = !testPartnerId && (isAdmin || profile?.can_access_partners === true);
      setInternalCanManagePartners(canManagePartners);
      setInternalAccess(
        (testPartnerId ? isAdmin : isAdmin || profile?.can_access_planned_tasks === true)
          ? "allowed"
          : "denied",
      );
      if (canManagePartners) {
        const usageSince = new Date();
        usageSince.setMonth(usageSince.getMonth() - 2);
        const [{ data: partnerRows }, { data: recentRequests }] = await Promise.all([
          supabase
            .from("partners")
            .select(partnerSelect)
            .order("display_name"),
          supabase
            .from("transport_requests")
            .select("partner_id")
            .gte("created_at", usageSince.toISOString())
            .not("partner_id", "is", null),
        ]);
        const usageCounts = new Map<number, number>();
        for (const request of recentRequests || []) {
          const partnerId = Number(request.partner_id);
          if (!Number.isSafeInteger(partnerId)) continue;
          usageCounts.set(partnerId, (usageCounts.get(partnerId) || 0) + 1);
        }
        const sortedPartners = ((partnerRows || []) as Partner[]).sort((a, b) => {
          const usageDifference = (usageCounts.get(b.id) || 0) - (usageCounts.get(a.id) || 0);
          return usageDifference || a.display_name.localeCompare(b.display_name, "lv");
        });
        setPartners(sortedPartners);
      }
    }

    void checkInternalAccess();
  }, [internal, testPartnerId]);

  const previews = useMemo(
    () => images.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [images],
  );

  const matchingPartner = useMemo(() => {
    const normalize = (value: string | null | undefined) =>
      String(value || "").trim().toLocaleLowerCase("lv");
    if (form.sender_type === "company") {
      const registrationNumber = normalize(form.sender_registration_number);
      const companyName = normalize(form.sender_company_name);
      return partners.find((partner) =>
        partner.partner_type === "company" &&
        (registrationNumber
          ? normalize(partner.registration_number) === registrationNumber
          : Boolean(companyName) && normalize(partner.company_name) === companyName),
      );
    }
    const firstName = normalize(form.sender_first_name);
    const lastName = normalize(form.sender_last_name);
    return partners.find((partner) =>
      partner.partner_type === "private" &&
      Boolean(firstName) &&
      normalize(partner.first_name) === firstName &&
      normalize(partner.last_name) === lastName,
    );
  }, [form.sender_company_name, form.sender_first_name, form.sender_last_name, form.sender_registration_number, form.sender_type, partners]);

  useEffect(
    () => () => previews.forEach((preview) => URL.revokeObjectURL(preview.url)),
    [previews],
  );

  const update = (changes: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...changes }));

  const selectPartner = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    setPartnerMessage("");
    const partner = partners.find((item) => String(item.id) === partnerId);
    if (!partner) return;
    setNewCustomerOpen(false);
    const primaryContact = [...(partner.partner_contacts || [])].sort(
      (a, b) => a.sort_order - b.sort_order,
    )[0];
    const contactPhone = primaryContact?.phone || partner.phone;
    const compactPhone = contactPhone.replace(/\D/g, "");
    const matchedCode = countryCodes.find(([code]) =>
      compactPhone.startsWith(code.slice(1)),
    )?.[0] || "+371";
    const phoneNumber = compactPhone.slice(matchedCode.length - 1);
    setForm((current) => ({
      ...current,
      sender_type: partner.partner_type,
      sender_first_name: partner.partner_type === "private" ? partner.first_name || "" : "",
      sender_last_name: partner.partner_type === "private" ? partner.last_name || "" : "",
      sender_company_name: partner.partner_type === "company" ? partner.company_name || "" : "",
      sender_registration_number: partner.partner_type === "company" ? partner.registration_number || "" : "",
      sender_phone_code: matchedCode,
      sender_phone: phoneNumber,
      sender_address: partner.address,
      sender_email: partner.email || "",
      pickup_address: partner.address,
      pickup_contact_name:
        primaryContact?.name || partner.contact_name || partner.display_name,
      pickup_contact_phone_code: matchedCode,
      pickup_contact_phone: phoneNumber,
    }));
    if (
      typeof partner.latitude === "number" &&
      typeof partner.longitude === "number"
    ) {
      const point = { lat: partner.latitude, lng: partner.longitude };
      setPickupPoint(point);
      setPickupFocus(point);
    } else {
      setPickupPoint(null);
      setPickupFocus(null);
    }
  };

  const startNewCustomer = () => {
    setSelectedPartnerId("");
    setPartnerMessage("");
    setNewCustomerOpen(true);
    setForm((current) => ({
      ...current,
      sender_type: "private",
      sender_first_name: "",
      sender_last_name: "",
      sender_company_name: "",
      sender_registration_number: "",
      sender_phone_code: "+371",
      sender_phone: "",
      sender_address: "",
      sender_email: "",
    }));
  };

  const addSenderToPartners = async () => {
    const displayName = form.sender_type === "company"
      ? shortPartnerName(form.sender_company_name)
      : [form.sender_first_name, form.sender_last_name]
          .map((value) => value.trim())
          .filter(Boolean)
          .join(" ");
    const registrationNumber = form.sender_registration_number.trim();
    const phone = `${form.sender_phone_code}${phoneDigits(form.sender_phone)}`;
    if (
      !displayName ||
      (form.sender_type === "company" && !registrationNumber) ||
      !isValidPhone(form.sender_phone_code, form.sender_phone) ||
      !form.sender_address.trim()
    ) {
      setPartnerMessage(
        "Aizpildi partnera nosaukumu, rekvizītus, korektu tālruni un adresi.",
      );
      return;
    }

    setPartnerSaving(true);
    setPartnerMessage("");
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      setPartnerSaving(false);
      setPartnerMessage("Sesija nav derīga.");
      return;
    }

    const normalizeAddress = (value: string) =>
      value.trim().toLocaleLowerCase("lv").replace(/\s+/g, " ");
    const senderAddress = normalizeAddress(form.sender_address);
    let partnerPoint = senderAddress === normalizeAddress(form.pickup_address)
      ? pickupPoint
      : senderAddress === normalizeAddress(form.dropoff_address)
        ? dropoffPoint
        : null;
    if (!partnerPoint) {
      try {
        const response = await fetch(
          `/api/geocode?q=${encodeURIComponent(form.sender_address.trim())}`,
        );
        const result = (await response.json()) as {
          results?: Array<{ lat: number; lng: number }>;
        };
        partnerPoint = response.ok ? result.results?.[0] || null : null;
      } catch {
        partnerPoint = null;
      }
    }
    if (!partnerPoint) {
      setPartnerSaving(false);
      setPartnerMessage(
        "Partnera adresei neizdevās noteikt kartes punktu. Pārbaudi adresi un mēģini vēlreiz.",
      );
      return;
    }

    let duplicateQuery = supabase.from("partners").select(partnerSelect);
    duplicateQuery = form.sender_type === "company"
      ? duplicateQuery.eq("registration_number", registrationNumber)
      : duplicateQuery
          .eq("partner_type", "private")
          .ilike("first_name", form.sender_first_name.trim())
          .ilike("last_name", form.sender_last_name.trim());
    const { data: existingPartner } = await duplicateQuery.maybeSingle();
    if (existingPartner) {
      const partner = existingPartner as Partner;
      setPartners((current) =>
        current.some((item) => item.id === partner.id)
          ? current
          : [...current, partner].sort((a, b) =>
              a.display_name.localeCompare(b.display_name, "lv"),
            ),
      );
      setSelectedPartnerId(String(partner.id));
      setPartnerSaving(false);
      setPartnerMessage("Šis partneris jau bija sarakstā un tagad ir izvēlēts.");
      return;
    }

    const { data: savedPartner, error: saveError } = await supabase
      .from("partners")
      .insert({
        display_name: displayName,
        partner_type: form.sender_type,
        first_name:
          form.sender_type === "private" ? form.sender_first_name.trim() : null,
        last_name:
          form.sender_type === "private"
            ? form.sender_last_name.trim() || null
            : null,
        company_name:
          form.sender_type === "company"
            ? form.sender_company_name.trim()
            : null,
        registration_number:
          form.sender_type === "company" ? registrationNumber : null,
        contact_name: displayName,
        address: form.sender_address.trim(),
        latitude: partnerPoint.lat,
        longitude: partnerPoint.lng,
        phone,
        email: form.sender_email.trim() || null,
        created_by: authData.user.id,
        updated_at: new Date().toISOString(),
      })
      .select(
        partnerSelect,
      )
      .single();
    if (saveError || !savedPartner) {
      setPartnerSaving(false);
      setPartnerMessage("Partneri neizdevās saglabāt.");
      return;
    }

    await supabase.from("partner_contacts").insert({
      partner_id: savedPartner.id,
      name: displayName,
      phone,
      sort_order: 0,
    });
    const partner = savedPartner as Partner;
    setPartners((current) =>
      [...current, partner].sort((a, b) =>
        a.display_name.localeCompare(b.display_name, "lv"),
      ),
    );
    setSelectedPartnerId(String(partner.id));
    setPartnerSaving(false);
    setPartnerMessage("Partneris pievienots partneru sarakstam.");
  };

  const useSenderAsRecipient = () => {
    setForm((current) => ({
      ...current,
      recipient_type: current.sender_type,
      recipient_first_name: current.sender_first_name,
      recipient_last_name: current.sender_last_name,
      recipient_company_name: current.sender_company_name,
      recipient_registration_number: current.sender_registration_number,
      recipient_phone_code: current.sender_phone_code,
      recipient_phone: current.sender_phone,
    }));
    setRecipientSameAsSender(false);
  };

  const editRecipient = () => {
    if (recipientSameAsSender) {
      setForm((current) => ({
        ...current,
        recipient_type: "private",
        recipient_first_name: "",
        recipient_last_name: "",
        recipient_company_name: "",
        recipient_registration_number: "",
        recipient_phone_code: "+371",
        recipient_phone: "",
      }));
    }
    setRecipientSameAsSender(false);
    setRecipientOpen(true);
  };

  const reverseRoute = () => {
    setForm((current) => ({
      ...current,
      // Pasūtītāja un saņēmēja rekvizīti paliek nemainīgi — mainās tikai maršruta punkti.
      pickup_address: current.dropoff_address, pickup_notes: current.dropoff_notes,
      dropoff_address: current.pickup_address, dropoff_notes: current.pickup_notes,
      pickup_contact_name: current.dropoff_contact_name, pickup_contact_phone_code: current.dropoff_contact_phone_code, pickup_contact_phone: current.dropoff_contact_phone,
      dropoff_contact_name: current.pickup_contact_name, dropoff_contact_phone_code: current.pickup_contact_phone_code, dropoff_contact_phone: current.pickup_contact_phone,
    }));
    setPickupPoint(dropoffPoint); setPickupFocus(dropoffPoint); setDropoffPoint(pickupPoint); setDropoffFocus(pickupPoint);
  };

  // Biežāk lietotie augšā, pārējie alfabētiski.
  const byUsage = <T extends { id: number; name: string }>(items: T[]) => [...items].sort((left, right) =>
    (cargoUsage[right.id] || 0) - (cargoUsage[left.id] || 0) || left.name.localeCompare(right.name, "lv"));
  const topCargoTypes = byUsage(cargoTypes.filter((item) => item.parent_id === null));
  const selectedCargoParent = topCargoTypes.find((item) => item.name === form.cargo_type);
  const cargoCategories = selectedCargoParent
    ? [
        ...byUsage(cargoTypes.filter((item) => item.parent_id === selectedCargoParent.id)),
        ...customCargoCategories
          .filter((item) => item.parent_id === selectedCargoParent.id)
          .map((item) => ({ id: item.temp_id, name: item.name, parent_id: item.parent_id })),
      ]
    : [];
  const resolvedCargoType = () => {
    if (form.cargo_type === "Cits") return customCargo.trim();
    return form.cargo_type.trim();
  };
  const effectiveCargoDetails = () => selectedCargoDetails.filter(Boolean);
  const resolvedAdditionalNotes = () => [
    effectiveCargoDetails().length ? `${cargoDetailsPrefix}${effectiveCargoDetails().join("; ")}` : "",
    form.additional_notes.trim(),
  ].filter(Boolean).join("\n");
  const cargoSelectionComplete = () => Boolean(
    resolvedCargoType() && (cargoCategories.length === 0 || effectiveCargoDetails().length > 0),
  );
  // Izvēlētā tehnika ir birkas augšā. Izvēloties tehniku, birka "Ekskavators"
  // parādās uzreiz; izvēloties svaru, tā kļūst par "Ekskavators 3.0T", un
  // izvēle sākas no jauna. Svars nav obligāts. Var pievienot vairākas, arī vienādas.
  const pickerCategory = cargoCategories.find((item) => String(item.id) === pickerCategoryId);
  const weightsForCategory = (category: CargoTypeOption) => [
    ...cargoTypes.filter((item) => item.parent_id === category.id).map((item) => item.name),
    ...customCargoWeights.filter((item) => item.category_id === category.id).map((item) => item.name),
  ];
  const resetCargoPicker = () => {
    setPickerCategoryId("");
    setPendingCargoIndex(null);
    setCustomWeightOpen(false);
    setCustomWeightInput("");
  };
  const pickCargoCategory = (categoryId: string, newCategory?: CargoTypeOption) => {
    if (categoryId === "__new__") {
      setCustomCategoryOpen(true);
      setCustomCategoryInput("");
      setPickerCategoryId("");
      setPendingCargoIndex(null);
      return;
    }
    setCustomCategoryOpen(false);
    const category = newCategory || cargoCategories.find((item) => String(item.id) === categoryId);
    setCustomWeightOpen(false);
    setCustomWeightInput("");
    if (!category) {
      setPickerCategoryId("");
      setPendingCargoIndex(null);
      return;
    }
    setPickerCategoryId(categoryId);
    // Katra tehnikas izvēle pievieno jaunu birku (iepriekšējā paliek bez svara).
    setPendingCargoIndex(selectedCargoDetails.length);
    setSelectedCargoDetails((current) => [...current, category.name]);
  };
  const addCargoDetail = (category: CargoTypeOption, weight: string) => {
    const label = `${category.name} ${weight}`;
    setSelectedCargoDetails((current) => pendingCargoIndex !== null && pendingCargoIndex < current.length
      ? current.map((item, index) => index === pendingCargoIndex ? label : item)
      : [...current, label]);
    resetCargoPicker();
  };
  const removeCargoDetail = (index: number) => {
    setSelectedCargoDetails((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (pendingCargoIndex === index) resetCargoPicker();
    else if (pendingCargoIndex !== null && index < pendingCargoIndex) setPendingCargoIndex(pendingCargoIndex - 1);
  };
  const addCustomCategory = () => {
    if (!selectedCargoParent) return;
    const name = customCategoryInput.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!name) return;
    const existing = cargoCategories.find((item) => item.name.toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"));
    if (existing) {
      pickCargoCategory(String(existing.id), existing);
      return;
    }
    const tempId = -1000 - customCargoCategories.length - 1;
    const created = { id: tempId, name: name.charAt(0).toLocaleUpperCase("lv") + name.slice(1), parent_id: selectedCargoParent.id };
    setCustomCargoCategories((current) => [...current, { temp_id: tempId, parent_id: selectedCargoParent.id, name: created.name }]);
    pickCargoCategory(String(tempId), created);
  };
  const addCustomWeight = (category: CargoTypeOption) => {
    const name = customWeightInput.trim().replace(/\s+/g, " ").replace(/(\d),(\d)/g, "$1.$2").slice(0, 30);
    if (!name) return;
    const existing = weightsForCategory(category).find((item) => item.toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"));
    if (!existing) {
      setCustomCargoWeights((current) => [...current, { category_id: category.id, category_name: category.name, name }]);
    }
    addCargoDetail(category, existing || name);
  };

  const identityComplete = (prefix: "sender" | "recipient") => {
    const type = form[`${prefix}_type`];
    return type === "company"
      ? Boolean(form[`${prefix}_company_name`].trim())
      : Boolean(form[`${prefix}_first_name`].trim());
  };

  // Atpakaļceļu piedāvā tur, kur viena saite der vairākiem pieteikumiem.
  const returnTripAvailable = internal || partnerPortal || Boolean(testPartnerId) || isPartnerRequest;

  const tripLastDate = () => {
    const dates = [
      { date: form.pickup_date, time: form.pickup_time },
      { date: form.dropoff_date, time: form.dropoff_time },
      ...additionalDropoffs.map((item) => ({ date: item.date, time: item.time })),
    ].filter((item) => item.date);
    return dates.reduce(
      (latest, item) => (item.date > latest.date || (item.date === latest.date && item.time > latest.time) ? item : latest),
      { date: "", time: "" },
    );
  };

  const returnNotBeforeTrip = (date: string, time: string) => {
    const last = tripLastDate();
    if (!last.date) return true;
    return dateTimeNotBefore(date, time, last);
  };

  const dropoffNotBeforePickup = () => {
    if (!form.pickup_date || !form.dropoff_date) return true;
    if (form.dropoff_date > form.pickup_date) return true;
    if (form.dropoff_date < form.pickup_date) return false;
    if (!form.pickup_time || !form.dropoff_time) return true;
    return form.dropoff_time >= form.pickup_time;
  };

  const currentMinimum = () => {
    const now = localDateTimeParts();
    return `${now.date}T${now.time}`;
  };

  const dropoffMinimum = () => {
    const now = currentMinimum();
    if (!form.pickup_date) return now;
    const pickup = `${form.pickup_date}T${form.pickup_time || "00:00"}`;
    return pickup > now ? pickup : now;
  };

  const stepValid = (targetStep: number): boolean => {
    if (targetStep === 1) {
      if (isPartnerRequest) {
        return cargoSelectionComplete();
      }
      return Boolean(
        identityComplete("sender") &&
          isValidPhone(form.sender_phone_code, form.sender_phone) &&
          (recipientSameAsSender ||
            (identityComplete("recipient") &&
              isValidPhone(
                form.recipient_phone_code,
                form.recipient_phone,
              ))) &&
          cargoSelectionComplete(),
      );
    }
    if (targetStep === 2) {
      return Boolean(
          form.pickup_contact_name.trim() &&
          isValidPhone(form.pickup_contact_phone_code, form.pickup_contact_phone) &&
          form.pickup_address.trim() &&
          pickupPoint &&
          form.pickup_date &&
          dateTimeNotBefore(form.pickup_date, form.pickup_time, formOpenedAtRef.current),
      );
    }
    return Boolean(
        form.dropoff_contact_name.trim() &&
          isValidPhone(form.dropoff_contact_phone_code, form.dropoff_contact_phone) &&
          form.dropoff_address.trim() &&
          dropoffPoint &&
          form.dropoff_date &&
          dateTimeNotBefore(form.dropoff_date, form.dropoff_time, formOpenedAtRef.current) &&
          dropoffNotBeforePickup() &&
          stepValid(1) &&
          stepValid(2),
    );
  };

  const validationIssues = (targetStep: number) => {
    const issues: string[] = [];
    if (targetStep >= 1) {
      if (!isPartnerRequest) {
        if (!identityComplete("sender")) issues.push("pasūtītājs");
        if (!isValidPhone(form.sender_phone_code, form.sender_phone)) issues.push("pasūtītāja tālrunis");
        if (!recipientSameAsSender && !identityComplete("recipient")) issues.push("saņēmējs");
        if (!recipientSameAsSender && !isValidPhone(form.recipient_phone_code, form.recipient_phone)) issues.push("saņēmēja tālrunis");
      }
      if (!cargoSelectionComplete()) issues.push(cargoCategories.length ? "tehnikas vienība" : "kravas veids");
    }
    if (targetStep >= 2) {
      if (!form.pickup_contact_name.trim()) issues.push("uzkraušanas kontaktpersona");
      if (!isValidPhone(form.pickup_contact_phone_code, form.pickup_contact_phone)) issues.push("uzkraušanas kontakttālrunis");
      if (!form.pickup_address.trim()) issues.push("uzkraušanas adrese");
      if (!pickupPoint) issues.push("precīzs uzkraušanas punkts kartē");
      if (!form.pickup_date) issues.push("uzkraušanas datums");
      else if (!dateTimeNotBefore(form.pickup_date, form.pickup_time, formOpenedAtRef.current)) issues.push("uzkraušanas datums nav nākotnē");
    }
    if (targetStep >= 3) {
      if (!form.dropoff_contact_name.trim()) issues.push("izkraušanas kontaktpersona");
      if (!isValidPhone(form.dropoff_contact_phone_code, form.dropoff_contact_phone)) issues.push("izkraušanas kontakttālrunis");
      if (!form.dropoff_address.trim()) issues.push("izkraušanas adrese");
      if (!dropoffPoint) issues.push("precīzs izkraušanas punkts kartē");
      if (!form.dropoff_date) issues.push("izkraušanas datums");
      else if (!dateTimeNotBefore(form.dropoff_date, form.dropoff_time, formOpenedAtRef.current)) issues.push("izkraušanas datums nav nākotnē");
      if (!dropoffNotBeforePickup()) issues.push("izkraušana nevar būt agrāka par uzkraušanu");
    }
    return [...new Set(issues)];
  };

  const moveToStep = (nextStep: number) => {
    setStep(nextStep);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        formTopRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    });
  };

  const nextStep = () => {
    if (!stepValid(step)) {
      const issues = validationIssues(step);
      setError(issues.length ? `Pārbaudi: ${issues.join(", ")}.` : "Pārbaudi obligātos laukus.");
      return;
    }
    setError("");
    moveToStep(Math.min(3, step + 1));
  };

  const focusPickupMap = useCallback(
    (point: Point) => {
      setPickupFocus(point);
      setPickupPoint(point);
    },
    [],
  );
  const focusDropoffMap = useCallback(
    (point: Point) => {
      setDropoffFocus(point);
      setDropoffPoint(point);
    },
    [],
  );

  const updatePointFromMap = useCallback(
    async (target: "pickup" | "dropoff", point: Point) => {
      const requestRef =
        target === "pickup" ? pickupReverseRequest : dropoffReverseRequest;
      const requestId = ++requestRef.current;

      if (target === "pickup") {
        setPickupPoint(point);
        setPickupFocus(point);
      } else {
        setDropoffPoint(point);
        setDropoffFocus(point);
      }

      try {
        const response = await fetch(
          `/api/geocode?lat=${encodeURIComponent(point.lat)}&lng=${encodeURIComponent(point.lng)}`,
        );
        const data = (await response.json()) as {
          result?: { label?: string } | null;
        };
        const label = data.result?.label?.trim();
        if (!response.ok || !label || requestId !== requestRef.current) return;

        setForm((current) => ({
          ...current,
          [target === "pickup" ? "pickup_address" : "dropoff_address"]:
            label,
        }));
      } catch {
        // Precīzās koordinātes saglabājas arī tad, ja adrese nav atrodama.
      }
    },
    [],
  );

  const updatePickupPointFromMap = useCallback(
    (point: Point) => updatePointFromMap("pickup", point),
    [updatePointFromMap],
  );
  const updateDropoffPointFromMap = useCallback(
    (point: Point) => updatePointFromMap("dropoff", point),
    [updatePointFromMap],
  );

  const addAdditionalDropoff = () => {
    setAdditionalDropoffs((current) => [
      ...current,
      {
        id: `${Date.now()}-${current.length}`,
        address: "",
        point: null,
        focusPoint: null,
        contactName: "",
        phoneCode: "+371",
        phone: "",
        date: form.dropoff_date,
        time: form.dropoff_time,
        notes: "",
      },
    ]);
  };

  const updateAdditionalDropoff = (id: string, changes: Partial<AdditionalDropoff>) => {
    setAdditionalDropoffs((current) =>
      current.map((item) => item.id === id ? { ...item, ...changes } : item),
    );
  };

  const moveDropoff = (fromIndex: number, toIndex: number) => {
    const allDropoffs: AdditionalDropoff[] = [
      {
        id: "primary-dropoff",
        address: form.dropoff_address,
        point: dropoffPoint,
        focusPoint: dropoffFocus,
        contactName: form.dropoff_contact_name,
        phoneCode: form.dropoff_contact_phone_code,
        phone: form.dropoff_contact_phone,
        date: form.dropoff_date,
        time: form.dropoff_time,
        notes: form.dropoff_notes,
      },
      ...additionalDropoffs,
    ];
    if (toIndex < 0 || toIndex >= allDropoffs.length) return;
    [allDropoffs[fromIndex], allDropoffs[toIndex]] = [
      allDropoffs[toIndex],
      allDropoffs[fromIndex],
    ];
    const [first, ...rest] = allDropoffs;
    update({
      dropoff_address: first.address,
      dropoff_contact_name: first.contactName,
      dropoff_contact_phone_code: first.phoneCode,
      dropoff_contact_phone: first.phone,
      dropoff_date: first.date,
      dropoff_time: first.time,
      dropoff_notes: first.notes,
    });
    setDropoffPoint(first.point);
    setDropoffFocus(first.focusPoint);
    setAdditionalDropoffs(rest);
  };

  const dropoffOrderButtons = (index: number, total: number) => (
    <div className="flex items-center gap-1" aria-label="Mainīt izkraušanas vietas secību">
      <button
        type="button"
        onClick={() => moveDropoff(index, index - 1)}
        disabled={index === 0}
        aria-label="Pārvietot izkraušanas vietu uz augšu"
        title="Pārvietot uz augšu"
        className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-600 disabled:invisible"
      >
        <ChevronUp size={20} />
      </button>
      <button
        type="button"
        onClick={() => moveDropoff(index, index + 1)}
        disabled={index === total - 1}
        aria-label="Pārvietot izkraušanas vietu uz leju"
        title="Pārvietot uz leju"
        className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-600 disabled:invisible"
      >
        <ChevronDown size={20} />
      </button>
    </div>
  );

  const updateAdditionalDropoffPoint = async (id: string, point: Point) => {
    updateAdditionalDropoff(id, { point, focusPoint: point });
    try {
      const response = await fetch(
        `/api/geocode?lat=${encodeURIComponent(point.lat)}&lng=${encodeURIComponent(point.lng)}`,
      );
      const data = await response.json() as { result?: { label?: string } | null };
      const label = data.result?.label?.trim();
      if (response.ok && label) updateAdditionalDropoff(id, { address: label });
    } catch {
      // Precīzās koordinātes saglabājas arī tad, ja adrese nav atrodama.
    }
  };

  const addImages = async (files: FileList | null) => {
    if (!files) return;
    const available = Math.max(0, 8 - images.length);
    const selected = Array.from(files).slice(0, available);
    const compressed = await Promise.all(
      selected.map(async (file) => {
        try {
          return await imageCompression(file, {
            maxSizeMB: 2,
            maxWidthOrHeight: 2200,
            useWebWorker: true,
          });
        } catch {
          return file;
        }
      }),
    );
    setImages((current) => [...current, ...compressed]);
  };

  const imageInputs = (
    <>
      <div className="grid grid-cols-2 gap-2">
        <label className="image-upload-button">
          <Camera size={22} />
          Uzņemt foto
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => { void addImages(event.target.files); event.target.value = ""; }} />
        </label>
        <label className="image-upload-button">
          <ImagePlus size={22} />
          Pievienot attēlus
          <input type="file" accept="image/*" multiple className="hidden" onChange={(event) => { void addImages(event.target.files); event.target.value = ""; }} />
        </label>
      </div>
      {previews.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {previews.map(({ url }, index) => (
            <div key={url} className="relative aspect-square overflow-hidden rounded-lg">
              <Image src={url} alt="" fill unoptimized className="object-cover" />
              <button type="button" onClick={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="absolute right-1 top-1 rounded-full bg-red-600 p-1 text-white" aria-label="Dzēst attēlu">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  const saveDraft = async () => {
    if (!partnerPortal) return;
    setDraftSaving(true);
    setError("");
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/partner-portal/drafts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session?.access_token || ""}`,
      },
      body: JSON.stringify({
        id: partnerDraftId,
        payload: {
          form,
          pickupPoint,
          dropoffPoint,
          additionalDropoffs,
          customCargo,
          selectedCargoDetails,
          customCargoWeights,
          customCargoCategories,
          recipientSameAsSender,
        },
      }),
    });
    const result = await response.json();
    setDraftSaving(false);
    if (!response.ok) {
      setError(result.error || "Melnrakstu neizdevās saglabāt.");
      return;
    }
    window.location.href = "/partner-portal";
  };

  const submit = async () => {
    if (!dropoffNotBeforePickup()) {
      setError("Izkraušanas datums un laiks nevar būt agrāks par uzkraušanu.");
      return;
    }
    if (!pickupPoint || !dropoffPoint || !stepValid(3)) {
      const issues = validationIssues(3);
      setError(issues.length ? `Pārbaudi: ${issues.join(", ")}.` : "Pārbaudi obligātos laukus.");
      return;
    }
    const invalidAdditionalDropoff = additionalDropoffs.find((item) =>
      !item.address.trim() ||
      !item.point ||
      !item.date ||
      (item.phone.length > 0 && !isValidPhone(item.phoneCode, item.phone)),
    );
    if (invalidAdditionalDropoff) {
      setError("Papildu izkraušanas vietai norādi adresi, precīzu punktu kartē un datumu. Ja ievadi tālruni, pārbaudi tā formātu.");
      return;
    }
    if (returnTripAvailable && returnTrip) {
      if (!returnDate) {
        setError("Norādi atpakaļceļa datumu un laiku.");
        return;
      }
      if (!returnNotBeforeTrip(returnDate, returnTime)) {
        setError("Atpakaļceļš nevar būt agrāks par izkraušanu.");
        return;
      }
    }

    setSubmitting(true);
    setError("");
    const payload = {
      ...form,
      partner_id: selectedPartnerId || null,
      recipient_same_as_sender: recipientSameAsSender,
      sender_phone: `${form.sender_phone_code}${phoneDigits(form.sender_phone)}`,
      recipient_type: recipientSameAsSender
        ? form.sender_type
        : form.recipient_type,
      recipient_first_name: recipientSameAsSender
        ? form.sender_first_name
        : form.recipient_first_name,
      recipient_last_name: recipientSameAsSender
        ? form.sender_last_name
        : form.recipient_last_name,
      recipient_company_name: recipientSameAsSender
        ? form.sender_company_name
        : form.recipient_company_name,
      recipient_registration_number: recipientSameAsSender
        ? form.sender_registration_number
        : form.recipient_registration_number,
      recipient_phone: recipientSameAsSender
        ? `${form.sender_phone_code}${phoneDigits(form.sender_phone)}`
        : `${form.recipient_phone_code}${phoneDigits(form.recipient_phone)}`,
      pickup_contact_phone: `${form.pickup_contact_phone_code}${phoneDigits(form.pickup_contact_phone)}`,
      dropoff_contact_phone: `${form.dropoff_contact_phone_code}${phoneDigits(form.dropoff_contact_phone)}`,
      cargo_type: resolvedCargoType(),
      additional_notes: resolvedAdditionalNotes(),
      // Jaunie svari, kurus lietotājs ierakstīja laukā "Cits" un kas joprojām ir
      // izvēlēti: serveris tos saglabā, lai nākamreiz tos var izvēlēties sarakstā.
      custom_cargo_categories: customCargoCategories
        .filter((item) => selectedCargoDetails.some((detail) => detail === item.name || detail.startsWith(`${item.name} `)))
        .map(({ temp_id, parent_id, name }) => ({ temp_id, parent_id, name })),
      custom_cargo_weights: customCargoWeights
        .filter((item) => selectedCargoDetails.includes(`${item.category_name} ${item.name}`))
        .map(({ category_id, name }) => ({ category_id, name })),
      pickup_lat: pickupPoint.lat,
      pickup_lng: pickupPoint.lng,
      dropoff_lat: dropoffPoint.lat,
      dropoff_lng: dropoffPoint.lng,
      additional_dropoffs: additionalDropoffs.map((item) => ({
        address: item.address.trim(),
        lat: item.point?.lat,
        lng: item.point?.lng,
        contact_name: item.contactName.trim(),
        contact_phone: item.phone
          ? `${item.phoneCode}${phoneDigits(item.phone)}`
          : "",
        date: item.date,
        time: item.time,
        notes: item.notes.trim(),
      })),
    };
    const buildBody = (data: Record<string, unknown>) => {
    const body = new FormData();
    if (testPartnerId) {
      body.set("test_partner_id", String(testPartnerId));
    } else if (internal) {
      body.set("mode", "internal");
    } else if (partnerPortal) {
      body.set("mode", "partner_portal");
    } else if (isPartnerRequest) {
      body.set("partner_token", token);
    } else {
      body.set("token", token);
    }
    body.set("payload", JSON.stringify(data));
    images.forEach((file) => body.append("images", file));
    return body;
    };

    const send = async (data: Record<string, unknown>) => {
    const { data: sessionData } = internal || testPartnerId || partnerPortal
      ? await supabase.auth.getSession()
      : { data: { session: null } };
    const response = await fetch(
      testPartnerId ? "/api/admin/partner-portal/test-requests" : "/api/transport-requests",
      {
      method: "POST",
      headers: internal || testPartnerId || partnerPortal
        ? {
            Authorization: `Bearer ${sessionData.session?.access_token || ""}`,
          }
        : undefined,
      body: buildBody(data),
      },
    );
    const result = await response.json().catch(() => ({}));
    return { ok: response.ok, error: String(result.error || "") };
    };

    const first = await send(payload);
    if (!first.ok) {
      setSubmitting(false);
      setError(first.error || "Pieteikumu neizdevās nosūtīt.");
      return;
    }
    if (returnTripAvailable && returnTrip) {
      // Maršruts no beigām uz sākumu: pēdējā izkraušanas vieta kļūst par uzkraušanu.
      type RoutePoint = { address: string; lat?: number; lng?: number; contact_name: string; contact_phone: string; notes: string };
      const route: RoutePoint[] = [
        { address: payload.pickup_address, lat: payload.pickup_lat, lng: payload.pickup_lng, contact_name: payload.pickup_contact_name, contact_phone: payload.pickup_contact_phone, notes: payload.pickup_notes },
        { address: payload.dropoff_address, lat: payload.dropoff_lat, lng: payload.dropoff_lng, contact_name: payload.dropoff_contact_name, contact_phone: payload.dropoff_contact_phone, notes: payload.dropoff_notes },
        ...payload.additional_dropoffs.map((item) => ({ address: item.address, lat: item.lat, lng: item.lng, contact_name: item.contact_name, contact_phone: item.contact_phone, notes: item.notes })),
      ].reverse();
      const [backPickup, backDropoff, ...backMore] = route;
      const returnPayload = {
        ...payload,
        pickup_address: backPickup.address,
        pickup_lat: backPickup.lat,
        pickup_lng: backPickup.lng,
        pickup_contact_name: backPickup.contact_name,
        pickup_contact_phone: backPickup.contact_phone,
        pickup_notes: backPickup.notes,
        pickup_date: returnDate,
        pickup_time: returnTime,
        dropoff_address: backDropoff.address,
        dropoff_lat: backDropoff.lat,
        dropoff_lng: backDropoff.lng,
        dropoff_contact_name: backDropoff.contact_name,
        dropoff_contact_phone: backDropoff.contact_phone,
        dropoff_notes: backDropoff.notes,
        dropoff_date: returnDate,
        dropoff_time: "",
        additional_dropoffs: backMore.map((item) => ({ ...item, date: returnDate, time: "" })),
        // Jaunos kravas veidus/svarus jau saglabāja pirmais pieteikums.
        custom_cargo_categories: [],
        custom_cargo_weights: [],
      };
      const second = await send(returnPayload);
      setReturnResult(second.ok ? "created" : "failed");
    }
    setSubmitting(false);
    if (partnerPortal && partnerDraftId) {
      const { data } = await supabase.auth.getSession();
      await fetch(`/api/partner-portal/drafts/${partnerDraftId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${data.session?.access_token || ""}` },
      });
    }
    setSubmitted(true);
  };

  if (internalAccess === "checking") {
    return (
      <div className="mx-auto max-w-lg rounded-2xl bg-white p-8 text-center shadow">
        <p className="text-slate-600">Pārbauda piekļuvi...</p>
      </div>
    );
  }

  if (internalAccess === "denied") {
    return (
      <div className="mx-auto max-w-lg rounded-2xl bg-white p-8 text-center shadow">
        <h1 className="text-2xl font-bold">Nav pieejas</h1>
        <p className="mt-3 text-slate-600">
          Šo formu var izmantot lietotāji ar pieeju plānotajiem uzdevumiem.
        </p>
      </div>
    );
  }

  if (!internal && !initiallyValid) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl bg-white p-8 text-center shadow">
        <h1 className="text-2xl font-bold">Pieteikuma saite nav derīga</h1>
        <p className="mt-3 text-slate-600">
          Saite ir izmantota vai tai beidzies derīguma termiņš.
        </p>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className={partnerPortal ? "fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-4" : ""}>
      <div ref={successTopRef} className="mx-auto w-full max-w-lg scroll-mt-4 rounded-2xl bg-white p-8 text-center shadow-xl">
        <CheckCircle2 className="mx-auto text-green-600" size={56} />
        <h1 className="mt-4 text-2xl font-bold">
          {returnResult === "created" ? "Paldies, abi pieteikumi saņemti!" : "Paldies, pieteikums saņemts!"}
        </h1>
        {returnResult === "created" && (
          <p className="mt-2 text-slate-600">Izveidots arī atpakaļceļš: {dateTimeLabel(returnDate, returnTime, "")}</p>
        )}
        {returnResult === "failed" && (
          <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">Atpakaļceļa pieteikumu neizdevās izveidot. Pirmais pieteikums ir saņemts; atpakaļceļu izveido atsevišķi.</p>
        )}
        {(internal || testPartnerId) && (
          <Link
            href={testPartnerId ? `/partner-portal/test?partnerId=${testPartnerId}` : "/planned-tasks"}
            className="mt-5 inline-flex rounded-xl bg-blue-800 px-5 py-3 font-semibold text-white"
          >
            Atgriezties
          </Link>
        )}
      </div>
      </div>
    );
  }

  const sectionClass = (targetStep: number) =>
    step === targetStep ? "block" : "hidden md:block";

  return (
    <div ref={formTopRef} className="mx-auto max-w-6xl scroll-mt-4">
      <header className="relative mb-5 flex items-start gap-3 pr-12">
        <div className={`rounded-xl bg-blue-100 p-3 text-blue-700 ${step === 1 ? "" : "hidden md:block"}`}>
          <Truck size={30} />
        </div>
        <div className={step === 1 ? "" : "hidden md:block"}>
          <h1 className="text-2xl font-bold text-slate-950 sm:text-3xl">
            Pieteikums
          </h1>
        </div>
        {(internal || isPartnerRequest || testPartnerId) && (
          <div className="absolute right-0 top-0 flex gap-2">
          <button type="button" onClick={reverseRoute} aria-label="Samainīt uzkraušanas un izkraušanas vietas" title="Samainīt uzkraušanas un izkraušanas vietas" className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-sm"><Repeat2 size={23}/></button>
          {(internal || testPartnerId || partnerPortal) && <Link
            href={partnerPortal ? "/partner-portal" : testPartnerId ? `/partner-portal/test?partnerId=${testPartnerId}` : "/planned-tasks"}
            aria-label="Aizvērt formu bez saglabāšanas"
            title="Aizvērt"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-sm transition hover:bg-slate-100"
          >
            <X size={24} />
          </Link>}
          </div>
        )}
      </header>

      <div className="mb-5 md:hidden">
        <div className="mb-2 flex justify-end text-sm font-semibold text-slate-700">
          <span>{step}. no 3</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full bg-blue-600 transition-all"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className={`order-2 space-y-4 ${sectionClass(2)}`}>
          <FormCard title="No kurienes">
            <div className="space-y-4">
              <div>
                <label htmlFor="pickup_address">
                  <FieldLabel required>Adrese</FieldLabel>
                </label>
                <AddressField
                  id="pickup_address"
                  value={form.pickup_address}
                  onChange={(value) => update({ pickup_address: value })}
                  onMapFocus={focusPickupMap}
                  onLocationImport={updatePickupPointFromMap}
                />
              </div>
              <div>
                <FieldLabel required>Precīza vieta kartē</FieldLabel>
                <LocationPicker
                  point={pickupPoint}
                  focusPoint={pickupFocus}
                  onChange={updatePickupPointFromMap}
                  markerColor="blue"
                  active={step === 2}
                />
              </div>
              <ContactFields prefix="pickup" form={form} update={update} />
              <DateTimeField
                label="Uzkraušanas datums un laiks"
                date={form.pickup_date}
                time={form.pickup_time}
                min={currentMinimum()}
                onChange={(pickupDate, pickupTime) => {
                  if (!dateTimeNotInPast(pickupDate, pickupTime)) {
                    setError("Datums un laiks nevar būt senāks par pašreizējo laiku.");
                    return;
                  }
                  setError("");
                  setForm((current) => ({
                    ...current,
                    pickup_date: pickupDate,
                    pickup_time: pickupTime,
                    dropoff_date: pickupDate,
                  }));
                }}
              />
              <label>
                <FieldLabel>Piezīmes par uzkraušanu</FieldLabel>
                <textarea
                  value={form.pickup_notes}
                  onChange={(event) =>
                    update({ pickup_notes: event.target.value })
                  }
                  className="form-input min-h-24 resize-y"
                  maxLength={500}
                />
              </label>
            </div>
          </FormCard>
        </div>

        <div className={`order-3 space-y-4 ${sectionClass(3)}`}>
          <FormCard
            title="Uz kurieni"
            actions={additionalDropoffs.length > 0 ? dropoffOrderButtons(0, additionalDropoffs.length + 1) : null}
          >
            <div className="space-y-4">
              <div>
                <label htmlFor="dropoff_address">
                  <FieldLabel required>Adrese</FieldLabel>
                </label>
                <AddressField
                  id="dropoff_address"
                  value={form.dropoff_address}
                  onChange={(value) => update({ dropoff_address: value })}
                  onMapFocus={focusDropoffMap}
                  onLocationImport={updateDropoffPointFromMap}
                />
              </div>
              <div>
                <FieldLabel required>Precīza vieta kartē</FieldLabel>
                <LocationPicker
                  point={dropoffPoint}
                  focusPoint={dropoffFocus}
                  onChange={updateDropoffPointFromMap}
                  markerColor="red"
                  active={step === 3}
                />
              </div>
              <ContactFields prefix="dropoff" form={form} update={update} />
              <DateTimeField
                label="Izkraušanas datums un laiks"
                date={form.dropoff_date}
                time={form.dropoff_time}
                min={
                  dropoffMinimum()
                }
                onChange={(dropoffDate, dropoffTime) => {
                  if (!dateTimeNotInPast(dropoffDate, dropoffTime)) {
                    setError("Datums un laiks nevar būt senāks par pašreizējo laiku.");
                    return;
                  }
                  if (
                    form.pickup_date &&
                    (dropoffDate < form.pickup_date ||
                      (dropoffDate === form.pickup_date &&
                        form.pickup_time &&
                        dropoffTime &&
                        dropoffTime < form.pickup_time))
                  ) {
                    setError("Izkraušanas datums un laiks nevar būt agrāks par uzkraušanu.");
                    return;
                  }
                  setError("");
                  update({
                    dropoff_date: dropoffDate,
                    dropoff_time: dropoffTime,
                  });
                }}
              />
              <label>
                <FieldLabel>Piezīmes par izkraušanu</FieldLabel>
                <textarea
                  value={form.dropoff_notes}
                  onChange={(event) =>
                    update({ dropoff_notes: event.target.value })
                  }
                  className="form-input min-h-24 resize-y"
                  maxLength={500}
                />
              </label>
              {additionalDropoffs.length === 0 && (
                <button
                  type="button"
                  onClick={addAdditionalDropoff}
                  className="text-left text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline"
                >
                  + Pievienot vēl vienu adresi
                </button>
              )}
            </div>
          </FormCard>

          {additionalDropoffs.map((item, index) => {
            const phoneInvalid = item.phone.length > 0 && !isValidPhone(item.phoneCode, item.phone);
            return (
              <FormCard
                key={item.id}
                title={`Uz kurieni ${index + 2}`}
                actions={dropoffOrderButtons(index + 1, additionalDropoffs.length + 1)}
              >
                <div className="space-y-4">
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setAdditionalDropoffs((current) => current.filter((entry) => entry.id !== item.id))} className="text-sm text-slate-500 hover:text-red-600">
                      Noņemt adresi
                    </button>
                  </div>
                  <div>
                    <FieldLabel required>Adrese</FieldLabel>
                    <AddressField
                      id={`additional_dropoff_${item.id}`}
                      value={item.address}
                      onChange={(address) => updateAdditionalDropoff(item.id, { address })}
                      onMapFocus={(point) => updateAdditionalDropoff(item.id, { point, focusPoint: point })}
                      onLocationImport={(point) => void updateAdditionalDropoffPoint(item.id, point)}
                    />
                  </div>
                  <div>
                    <FieldLabel required>Precīza vieta kartē</FieldLabel>
                    <LocationPicker point={item.point} focusPoint={item.focusPoint} onChange={(point) => void updateAdditionalDropoffPoint(item.id, point)} markerColor="red" active={step === 3}/>
                  </div>
                  <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
                    <label><FieldLabel>Kontaktpersona</FieldLabel><input value={item.contactName} onChange={(event) => updateAdditionalDropoff(item.id, { contactName: event.target.value })} className="form-input" maxLength={120}/></label>
                    <div>
                      <FieldLabel>Kontakttālrunis</FieldLabel>
                      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                        <select value={item.phoneCode} onChange={(event) => updateAdditionalDropoff(item.id, { phoneCode: event.target.value })} className="form-input">{countryCodes.map(([code]) => <option key={code} value={code}>{code}</option>)}</select>
                        <input type="tel" inputMode="numeric" value={item.phone} onChange={(event) => { const normalized = normalizePhoneInput(event.target.value, item.phoneCode); updateAdditionalDropoff(item.id, { phoneCode: normalized.code, phone: normalized.subscriber }); }} onPaste={(event) => { const pasted = event.clipboardData.getData("text"); if (!pasted) return; event.preventDefault(); const normalized = normalizePhoneInput(pasted, item.phoneCode); updateAdditionalDropoff(item.id, { phoneCode: normalized.code, phone: normalized.subscriber }); }} className="form-input" maxLength={30} aria-invalid={phoneInvalid}/>
                      </div>
                      {phoneInvalid && <span className="mt-1 block text-sm text-red-600">{item.phoneCode === "+371" ? "Ievadiet tieši 8 tālruņa numura ciparus." : "Ievadiet korektu tālruņa numuru."}</span>}
                    </div>
                  </div>
                  <DateTimeField label="Izkraušanas datums un laiks" date={item.date} time={item.time} min={dropoffMinimum()} onChange={(date, time) => updateAdditionalDropoff(item.id, { date, time })}/>
                  <label><FieldLabel>Piezīmes par izkraušanu</FieldLabel><textarea value={item.notes} onChange={(event) => updateAdditionalDropoff(item.id, { notes: event.target.value })} className="form-input min-h-24 resize-y" maxLength={500}/></label>
                  {index === additionalDropoffs.length - 1 && (
                    <button
                      type="button"
                      onClick={addAdditionalDropoff}
                      className="text-left text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      + Pievienot vēl vienu adresi
                    </button>
                  )}
                </div>
              </FormCard>
            );
          })}

          {returnTripAvailable && (
            <FormCard title="Atpakaļceļš">
              <div className="space-y-4">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="font-medium text-slate-800">Būs arī atpakaļceļš</span>
                  <input
                    type="checkbox"
                    checked={returnTrip}
                    onChange={(event) => setReturnTrip(event.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="relative h-7 w-12 shrink-0 rounded-full bg-slate-300 transition after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-blue-600 peer-checked:after:translate-x-5" aria-hidden="true" />
                </label>
                {returnTrip && (
                  <>
                    <DateTimeField
                      label="Atpakaļceļa datums un laiks"
                      date={returnDate}
                      time={returnTime}
                      min={(() => { const last = tripLastDate(); return last.date ? `${last.date}T${last.time || "00:00"}` : currentMinimum(); })()}
                      onChange={(date, time) => {
                        if (!dateTimeNotInPast(date, time)) {
                          setError("Datums un laiks nevar būt senāks par pašreizējo laiku.");
                          return;
                        }
                        if (!returnNotBeforeTrip(date, time)) {
                          setError("Atpakaļceļš nevar būt agrāks par izkraušanu.");
                          return;
                        }
                        setError("");
                        setReturnDate(date);
                        setReturnTime(time);
                      }}
                    />
                    <p className="text-sm text-slate-500">Tiks izveidots otrs pieteikums ar to pašu kravu un kontaktiem, bet uzkraušanas un izkraušanas vietas samainītas.</p>
                  </>
                )}
              </div>
            </FormCard>
          )}
        </div>

        <div className={`order-1 space-y-4 md:col-span-2 ${sectionClass(1)}`}>
          {!isPartnerRequest && (
            <>
          <FormCard title="Pasūtītājs">
            {internalCanManagePartners && (
              <div className={newCustomerOpen ? "mb-4 grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2"}>
                <select
                  value={selectedPartnerId}
                  onChange={(event) => selectPartner(event.target.value)}
                  className="form-input"
                  aria-label="Izvēlēties no partneriem"
                >
                  <option value="">Izvēlēties no partneriem</option>
                  {partners.map((partner) => (
                    <option key={partner.id} value={partner.id}>
                      {partner.display_name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={startNewCustomer}
                  className={`min-h-12 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                    newCustomerOpen
                      ? "border-blue-600 bg-blue-50 text-blue-800"
                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  Jauns klients
                </button>
              </div>
            )}
            {(!internalCanManagePartners || newCustomerOpen) && (
              <PartyFields prefix="sender" form={form} update={update} />
            )}
            {internalCanManagePartners && newCustomerOpen && !selectedPartnerId && !matchingPartner && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => void addSenderToPartners()}
                  disabled={partnerSaving}
                  className="inline-flex items-center gap-2 rounded-xl border border-green-600 px-4 py-2.5 text-sm font-semibold text-green-700 disabled:opacity-50"
                >
                  <UserPlus size={18} />
                  {partnerSaving ? "Pievieno..." : "Pievienot partneriem"}
                </button>
                {partnerMessage && (
                  <p className="mt-2 text-sm text-slate-600">{partnerMessage}</p>
                )}
              </div>
            )}
            {internalCanManagePartners && newCustomerOpen && !selectedPartnerId && matchingPartner && (
              <p className="mt-3 text-sm text-slate-600">
                Šis klients jau ir partneru sarakstā.
              </p>
            )}
            {internalCanManagePartners && selectedPartnerId && partnerMessage && (
              <p className="mt-3 text-sm text-green-700">{partnerMessage}</p>
            )}
          </FormCard>
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <button
              type="button"
              onClick={() =>
                recipientOpen ? setRecipientOpen(false) : editRecipient()
              }
              className="flex w-full items-center justify-between gap-3 text-left"
              aria-expanded={recipientOpen}
            >
              <span>
                <span className="block text-xl font-bold text-slate-900">
                  Saņēmējs
                </span>
                {!recipientOpen && (
                  <span className="mt-1 block text-sm text-slate-500">
                    {recipientSameAsSender
                      ? "Tāds pats kā pasūtītājs"
                      : form.recipient_type === "company"
                        ? form.recipient_company_name || "Nav norādīts"
                        : [form.recipient_first_name, form.recipient_last_name]
                            .filter(Boolean)
                            .join(" ") || "Nav norādīts"}
                  </span>
                )}
              </span>
              {recipientOpen ? (
                <ChevronUp className="h-5 w-5 shrink-0" />
              ) : (
                <ChevronDown className="h-5 w-5 shrink-0" />
              )}
            </button>
            {recipientOpen && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <PartyFields prefix="recipient" form={form} update={update} />
                <button
                  type="button"
                  onClick={useSenderAsRecipient}
                  className="mt-4 rounded-xl border border-blue-600 px-4 py-2 text-sm font-semibold text-blue-700"
                >
                  Izmantot pasūtītāja datus
                </button>
              </div>
            )}
          </section>
            </>
          )}
          <FormCard title={isPartnerRequest ? "Krava" : "Kas jāved"}>
            <div className="space-y-3">
              <FieldLabel required>Kravas veids</FieldLabel>
              <select value={form.cargo_type} onChange={(event) => { update({ cargo_type: event.target.value }); setSelectedCargoDetails([]); setCustomCargo(""); setCustomCargoWeights([]); setCustomCargoCategories([]); setCustomCategoryOpen(false); resetCargoPicker(); }} className="form-input">
                <option value="">Izvēlieties</option>
                {topCargoTypes.map((type) => <option key={type.id} value={type.name}>{type.name}</option>)}
                <option value="Cits">Cits...</option>
              </select>
              {cargoCategories.length > 0 && <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                {selectedCargoDetails.some(Boolean) && <div className="flex flex-wrap gap-2">{selectedCargoDetails.map((detail, index) => detail && <button key={`${detail}-${index}`} type="button" onClick={() => removeCargoDetail(index)} className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800" aria-label={`Noņemt ${detail}`}>{detail} ×</button>)}</div>}
                <label><span className="mb-1 block text-sm font-semibold text-slate-700">{selectedCargoDetails.some(Boolean) && pendingCargoIndex === null ? "Pievienot vēl tehniku" : "Tehnikas vienība"}</span><select value={customCategoryOpen ? "__new__" : pickerCategoryId} onChange={(event) => pickCargoCategory(event.target.value)} className="form-input"><option value="">Izvēlieties</option>{cargoCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="__new__">Cits...</option></select></label>
                {customCategoryOpen && <div className="flex gap-2"><input value={customCategoryInput} onChange={(event) => setCustomCategoryInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomCategory(); } }} className="form-input flex-1" placeholder="Ierakstiet tehnikas veidu, piem., Teleskopiskais iekrāvējs" maxLength={60} autoFocus /><button type="button" onClick={addCustomCategory} disabled={!customCategoryInput.trim()} className="rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Pievienot</button></div>}
                {pickerCategory && <fieldset><div className="mb-1 flex items-center justify-between gap-2"><legend className="text-sm font-semibold text-slate-700">Precīzs svars <span className="font-normal text-slate-500">(nav obligāts)</span></legend><button type="button" onClick={resetCargoPicker} className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100">Gatavs</button></div><div className="grid gap-1 sm:grid-cols-2">{weightsForCategory(pickerCategory).map((option) => <label key={option} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" checked={false} onChange={() => addCargoDetail(pickerCategory, option)} className="h-5 w-5 rounded border-slate-300 text-blue-600" /><span className="text-sm">{option}</span></label>)}<label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" checked={customWeightOpen} onChange={() => { setCustomWeightOpen((open) => !open); setCustomWeightInput(""); }} className="h-5 w-5 rounded border-slate-300 text-blue-600" /><span className="text-sm">Cits</span></label></div>{customWeightOpen && <div className="mt-2 flex gap-2"><input value={customWeightInput} onChange={(event) => setCustomWeightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomWeight(pickerCategory); } }} className="form-input flex-1" placeholder="Ierakstiet svaru, piem., 4T" maxLength={30} autoFocus /><button type="button" onClick={() => addCustomWeight(pickerCategory)} disabled={!customWeightInput.trim()} className="rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Pievienot</button></div>}</fieldset>}
              </div>}
              {form.cargo_type === "Cits" && <input value={customCargo} onChange={(event) => setCustomCargo(event.target.value)} className="form-input" placeholder="Ierakstiet kravas veidu" maxLength={200} />}
            </div>
            {isPartnerRequest && (
              <>
              <label className="mt-4 block">
                <FieldLabel>Papildu piezīmes</FieldLabel>
                <textarea
                  value={form.additional_notes}
                  onChange={(event) =>
                    update({ additional_notes: event.target.value })
                  }
                  className="form-input min-h-36 resize-y"
                  maxLength={500}
                />
              </label>
              <div className="mt-4 border-t border-slate-200 pt-4">
                <FieldLabel>Attēli</FieldLabel>
                {imageInputs}
              </div>
              </>
            )}
          </FormCard>

          <div className="grid gap-4 md:grid-cols-2">
            {!isPartnerRequest && (
            <FormCard title="Papildinformācija">
              <label>
                <FieldLabel>Papildu piezīmes</FieldLabel>
                <textarea
                  value={form.additional_notes}
                  onChange={(event) =>
                    update({ additional_notes: event.target.value })
                  }
                  className="form-input min-h-36 resize-y"
                  maxLength={500}
                />
              </label>
            </FormCard>
            )}

            {!isPartnerRequest && <FormCard title="Attēli">{imageInputs}</FormCard>}
          </div>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-5 flex gap-3">
        {partnerPortal && (
          <button
            type="button"
            disabled={submitting || draftSaving}
            onClick={() => void saveDraft()}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 font-semibold text-slate-800 disabled:opacity-60"
          >
            <Save size={18} />
            {draftSaving ? "Saglabā..." : "Saglabāt melnrakstu"}
          </button>
        )}
        {step > 1 && (
          <button
            type="button"
            onClick={() => moveToStep(Math.max(1, step - 1))}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 font-semibold md:hidden"
          >
            <ArrowLeft size={18} />
            Atpakaļ
          </button>
        )}
        {step < 3 ? (
          <button
            type="button"
            onClick={nextStep}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 font-semibold text-white md:hidden"
          >
            Turpināt
            <ArrowRight size={18} />
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={submit}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-800 px-5 py-3 font-semibold text-white disabled:opacity-60 md:hidden"
          >
            <Send size={18} />
            {submitting
              ? "Saglabā..."
              : testPartnerId
                ? "Nosūtīt testa pieteikumu"
                : internal
                ? "Izveidot braucienu"
                : "Nosūtīt pieprasījumu"}
          </button>
        )}
        <button
          type="button"
          disabled={submitting}
          onClick={submit}
          className="hidden flex-1 items-center justify-center gap-2 rounded-xl bg-blue-800 px-5 py-3 font-semibold text-white disabled:opacity-60 md:flex"
        >
          <Send size={18} />
          {submitting
            ? "Saglabā..."
            : testPartnerId
              ? "Nosūtīt testa pieteikumu"
              : internal
              ? "Izveidot braucienu"
              : "Nosūtīt pieprasījumu"}
        </button>
      </div>
    </div>
  );
}
