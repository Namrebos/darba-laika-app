"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Phone } from "lucide-react";
import { countryCodes, isValidPhone, normalizePhoneInput } from "@/lib/phoneInput";

/**
 * 2. bloks "Pasūtītājs" (un tie paši lauki 3. blokam "Saņēmējs").
 * Kopīgs jaunajai formai un labošanas logam.
 */
type PartyType = "private" | "company";

type CompanySuggestion = {
  name: string;
  registrationNumber: string;
  address: string;
};

export type PartyForm = {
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
};

export function FieldLabel({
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

export function FormCard({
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

export function PartyFields({
  prefix,
  form,
  update,
}: {
  prefix: "sender" | "recipient";
  form: PartyForm;
  update: (changes: Partial<PartyForm>) => void;
}) {
  const typeKey = `${prefix}_type` as const;
  const partyType = form[typeKey];
  const field = (name: string) =>
    `${prefix}_${name}` as keyof PartyForm;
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

type CallContact = { id: number; name: string; phone: string };

function ViewValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <div className="form-input flex min-h-12 items-center bg-slate-50">{value}</div>
    </div>
  );
}

/**
 * Tā paša bloka skatīšanās režīms (Jāņa izvēle): tikai nosaukums/vārds un
 * tālrunis ar pogu "Zvanīt" (kontaktpersonas izvēle, ja partnerim tādas ir).
 */
export function PartyView({
  prefix,
  form,
  contacts = [],
}: {
  prefix: "sender" | "recipient";
  form: PartyForm;
  contacts?: CallContact[];
}) {
  const type = form[`${prefix}_type`];
  const phone = `${form[`${prefix}_phone_code`]}${form[`${prefix}_phone`]}`.replace(/\s/g, "");
  const options = useMemo(() => {
    const rows = contacts
      .filter((contact) => contact.phone?.trim())
      .filter((contact, index, all) => all.findIndex((item) => item.phone.replace(/\D/g, "") === contact.phone.replace(/\D/g, "")) === index);
    return rows.length > 0 ? rows : [{ id: 0, name: "", phone }];
  }, [contacts, phone]);
  const [selected, setSelected] = useState(options[0]?.phone || phone);
  useEffect(() => setSelected(options[0]?.phone || phone), [options, phone]);
  const text = (name: "first_name" | "last_name" | "company_name" | "registration_number") => String(form[`${prefix}_${name}`] || "").trim();

  const lastName = text("last_name");
  return (
    <div className="space-y-4">
      {type === "company" ? (
        <ViewValue label="Uzņēmuma nosaukums" value={text("company_name")} />
      ) : (
        <div className={`grid gap-3 ${lastName ? "sm:grid-cols-2" : ""}`}>
          <ViewValue label="Vārds" value={text("first_name")} />
          {lastName && <ViewValue label="Uzvārds" value={lastName} />}
        </div>
      )}
      <div>
        <FieldLabel>{options.length > 1 ? "Izvēlies kontaktpersonu" : "Tālrunis"}</FieldLabel>
        <div className="flex gap-2">
          {options.length > 1 ? (
            <select value={selected} onChange={(event) => setSelected(event.target.value)} className="form-input min-w-0 flex-1 bg-slate-50">
              {options.map((contact) => (
                <option key={contact.id} value={contact.phone}>
                  {contact.name} · {contact.phone}
                </option>
              ))}
            </select>
          ) : (
            <div className="form-input flex min-h-12 min-w-0 flex-1 items-center bg-slate-50">{selected}</div>
          )}
          {selected && (
            <a
              href={`tel:${selected.replace(/\s/g, "")}`}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-green-600 px-4 font-semibold text-white"
              aria-label={`Zvanīt ${selected}`}
            >
              <Phone size={18} />
              Zvanīt
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** Sadala pilnu tālruni ("+37120000000") kodā un numurā, kā to rāda forma. */
export function splitPhone(value: string | null | undefined) {
  const compact = String(value || "").replace(/\D/g, "");
  const match = countryCodes.find(([code]) => compact.startsWith(code.slice(1)));
  const code = match?.[0] || "+371";
  return { code, number: compact ? compact.slice(code.length - 1) : "" };
}

/**
 * 3. bloks "Saņēmējs": saliekama kartīte. Aizvērtā redz kopsavilkumu
 * ("Tāds pats kā pasūtītājs" vai saņēmēja vārdu); atvērtā tie paši lauki kā pasūtītājam.
 */
export function RecipientBlock({
  form,
  update,
  sameAsSender,
  onSameAsSenderChange,
  clearOnOpen = true,
}: {
  form: PartyForm;
  update: (changes: Partial<PartyForm>) => void;
  sameAsSender: boolean;
  onSameAsSenderChange: (value: boolean) => void;
  clearOnOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const openEditor = () => {
    if (sameAsSender && clearOnOpen) {
      update({
        recipient_type: "private",
        recipient_first_name: "",
        recipient_last_name: "",
        recipient_company_name: "",
        recipient_registration_number: "",
        recipient_phone_code: "+371",
        recipient_phone: "",
      });
    }
    onSameAsSenderChange(false);
    setOpen(true);
  };

  const copySender = () => {
    update({
      recipient_type: form.sender_type,
      recipient_first_name: form.sender_first_name,
      recipient_last_name: form.sender_last_name,
      recipient_company_name: form.sender_company_name,
      recipient_registration_number: form.sender_registration_number,
      recipient_phone_code: form.sender_phone_code,
      recipient_phone: form.sender_phone,
    });
    onSameAsSenderChange(false);
  };

  const summary = sameAsSender
    ? "Tāds pats kā pasūtītājs"
    : form.recipient_type === "company"
      ? form.recipient_company_name || "Nav norādīts"
      : [form.recipient_first_name, form.recipient_last_name].filter(Boolean).join(" ") || "Nav norādīts";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openEditor())}
        className="flex w-full items-center justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span>
          <span className="block text-xl font-bold text-slate-900">Saņēmējs</span>
          {!open && <span className="mt-1 block text-sm text-slate-500">{summary}</span>}
        </span>
        {open ? <ChevronUp className="h-5 w-5 shrink-0" /> : <ChevronDown className="h-5 w-5 shrink-0" />}
      </button>
      {open && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <PartyFields prefix="recipient" form={form} update={update} />
          <button
            type="button"
            onClick={copySender}
            className="mt-4 rounded-xl border border-blue-600 px-4 py-2 text-sm font-semibold text-blue-700"
          >
            Izmantot pasūtītāja datus
          </button>
        </div>
      )}
    </section>
  );
}
