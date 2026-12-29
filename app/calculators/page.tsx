"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  summarizeDailyWorkHours,
  calculateWorkHours,
  resolveWorkSchedule,
  type WorkSchedulePeriod,
} from "@/app/summary/utils";
import { hasSectionAccess } from "@/lib/access";
import { monthlyNormHours } from "@/app/summary/workCalendar";

type SummaryUser = {
  id: string;
  display_name: string;
  email: string | null;
};

type WorkLog = {
  start_time: string;
  end_time: string | null;
};

type MonthHours = {
  regular: number;
  overtime: number;
  workdays: number;
};

type RatePeriod = {
  effective_from: string;
  hourly_rate: number;
  official_hourly_rate: number;
};

const DEFAULT_RATES = { hourly_rate: 10, official_hourly_rate: 8.5 };
function monthKey(year: number, month: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

function resolveRates(periods: RatePeriod[], year: number, month: number) {
  const key = monthKey(year, month);
  return periods.find((period) => period.effective_from <= key) ?? DEFAULT_RATES;
}

const MONTHS = [
  "Janvāris",
  "Februāris",
  "Marts",
  "Aprīlis",
  "Maijs",
  "Jūnijs",
  "Jūlijs",
  "Augusts",
  "Septembris",
  "Oktobris",
  "Novembris",
  "Decembris",
];

const SCENARIOS = [
  { key: "fullyOfficialB", label: "Visa oficiālā alga · 1,5×" },
  { key: "fullyOfficialA", label: "Visa oficiālā alga · 2×" },
  { key: "officialPlusExtraB", label: "Saliktā alga · 1,5×" },
  { key: "officialPlusExtraA", label: "Saliktā alga · 2×" },
] as const;
type SalaryScenario = (typeof SCENARIOS)[number]["key"];

const MIN_YEAR = 2026;
const MAX_YEAR = Math.max(MIN_YEAR, new Date().getFullYear()) + 10;
const YEARS = Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, index) => MIN_YEAR + index);
const EMPTY_MONTHS = () => MONTHS.map(() => ({ regular: 0, overtime: 0, workdays: 0 }));

function getNonTaxableMinimum(year: number) {
  // 2026 and 2027: published VID amounts. Later years use the last
  // verified value as an estimate until tax parameters are updated.
  return year === 2026 ? 550 : 570;
}

// The month column is outside the scrolling region, so it cannot move
// with the numeric columns (including mobile Safari).
const tableFrame = "grid w-full min-w-0 max-w-full grid-cols-[6.5rem_minmax(0,1fr)] items-start overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 sm:grid-cols-[7rem_minmax(0,1fr)]";
const scrollFrame = "min-w-0 max-w-full overflow-x-auto overscroll-x-contain snap-x snap-mandatory lg:snap-none";
const monthHeader = "h-11 whitespace-nowrap border-b border-r border-zinc-300 bg-zinc-100 px-2 text-left dark:border-zinc-700 dark:bg-zinc-800";
const monthCell = "h-11 whitespace-nowrap border-r border-zinc-200 px-2 text-left font-medium dark:border-zinc-800";
const columnHeader = "h-11 snap-start snap-always whitespace-nowrap border-b border-r border-zinc-300 bg-zinc-100 px-2 text-right dark:border-zinc-700 dark:bg-zinc-800";
const groupHeader = "h-9 whitespace-nowrap border-b border-r border-zinc-300 bg-zinc-100 px-2 text-center dark:border-zinc-700 dark:bg-zinc-800";
const dataCell = "h-11 whitespace-nowrap border-r border-zinc-200 px-2 text-right tabular-nums dark:border-zinc-800";
const rowStyle = "odd:bg-white even:bg-zinc-50 dark:odd:bg-zinc-950 dark:even:bg-zinc-900";

function FixedMonthColumn({ grouped = false }: { grouped?: boolean }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-sm" aria-label="Mēneši">
      <thead><tr><th scope="col" className={monthHeader + (grouped ? " !h-[4.5rem]" : "")}>Mēnesis</th></tr></thead>
      <tbody>{MONTHS.map((month) => (
        <tr key={month} className={rowStyle}><th scope="row" className={monthCell}>{month}</th></tr>
      ))}</tbody>
    </table>
  );
}

const money = new Intl.NumberFormat("lv-LV", {
  style: "currency",
  currency: "EUR",
});

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateNetSalary(
  gross: number,
  taxBookSubmitted: boolean,
  dependants: number,
  year: number,
) {
  const socialTax = roundMoney(gross * 0.105);
  const nonTaxableMinimum = taxBookSubmitted ? getNonTaxableMinimum(year) : 0;
  const dependantRelief = taxBookSubmitted ? dependants * 250 : 0;
  const taxableIncome = Math.max(
    0,
    gross - socialTax - nonTaxableMinimum - dependantRelief,
  );
  const incomeTax = roundMoney(taxableIncome * 0.255);

  return roundMoney(gross - socialTax - incomeTax);
}

function formatHours(value: number) {
  return `${value.toLocaleString("lv-LV", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} h`;
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function CalculatorsPage() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<SummaryUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [authUserId, setAuthUserId] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [ratePeriods, setRatePeriods] = useState<RatePeriod[]>([]);
  const [ratesLoadedFor, setRatesLoadedFor] = useState("");
  const [rateError, setRateError] = useState("");
  const [rateNotice, setRateNotice] = useState("");
  const [rateMonth, setRateMonth] = useState(new Date().getMonth());
  const [hourlyRate, setHourlyRate] = useState("10");
  const [officialHourlyRate, setOfficialHourlyRate] = useState("8.5");
  const [savingRates, setSavingRates] = useState(false);
  const [selectedYear, setSelectedYear] = useState(Math.max(MIN_YEAR, new Date().getFullYear()));
  const [salaryScenario, setSalaryScenario] = useState<SalaryScenario>("officialPlusExtraB");
  const [loadedKey, setLoadedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const multiplierA = 2;
  const multiplierB = 1.5;
  const [taxBookSubmitted, setTaxBookSubmitted] = useState(true);
  const [dependants, setDependants] = useState(0);
  const [paidMeals, setPaidMeals] = useState(false);
  const [mealRate, setMealRate] = useState(6);
  const [hoursByMonth, setHoursByMonth] = useState<MonthHours[]>(
    EMPTY_MONTHS(),
  );

  useEffect(() => {
    async function initialise() {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) {
        router.replace("/login");
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("role, can_access_calculators")
        .eq("id", authData.user.id)
        .single();

      if (
        !profile ||
        !hasSectionAccess(
          {
            role: profile.role,
            can_access_calculators:
              profile.can_access_calculators === true,
          },
          "can_access_calculators",
        )
      ) {
        router.replace("/summary");
        return;
      }

      const { data } = await supabase.rpc("get_accessible_summary_users");
      const availableUsers = (data || []) as SummaryUser[];
      setAuthUserId(authData.user.id);
      setIsAdmin(profile.role === "admin");
      setUsers(availableUsers);
      const storageKey = `calculators-selected-user:${authData.user.id}`;
      let savedUserId = "";
      try {
        savedUserId = window.localStorage.getItem(storageKey) || "";
      } catch {
        // The calculator remains usable when browser storage is unavailable.
      }
      const initialUserId = availableUsers.some((user) => user.id === savedUserId)
        ? savedUserId
        : availableUsers.some((user) => user.id === authData.user.id)
          ? authData.user.id
          : availableUsers[0]?.id || "";
      setSelectedUserId(initialUserId);
      setAllowed(true);
    }

    initialise();
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedUserId) {
      setLoading(false);
      return;
    }
    const key = `${selectedUserId}:${selectedYear}`;
    async function fetchWorkLogs() {
      const logs: WorkLog[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase
          .from("work_logs")
          .select("id, start_time, end_time")
          .eq("user_id", selectedUserId)
          .eq("is_test", false)
          .gte("start_time", new Date(selectedYear, 0, 1).toISOString())
          .lt("start_time", new Date(selectedYear + 1, 0, 1).toISOString())
          .order("start_time", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        logs.push(...((data || []) as WorkLog[]));
        if (cancelled || (data || []).length < pageSize) return logs;
      }
    }
    async function loadHours() {
      setLoading(true);
      setLoadError("");
      setLoadedKey("");
      try {
        const [logs, workSchedule, financeSettings, schedulePeriods] = await Promise.all([
          fetchWorkLogs(),
          supabase.from("user_work_schedule_settings")
            .select("regular_start, regular_end").eq("user_id", selectedUserId).maybeSingle(),
          supabase.from("user_finance_settings")
            .select("eight_hour_workday").eq("user_id", selectedUserId).maybeSingle(),
          supabase.from("user_work_schedule_periods")
            .select("valid_from, valid_until, regular_start, regular_end")
            .eq("user_id", selectedUserId).order("valid_from", { ascending: false }),
        ]);
        if (cancelled) return;
        if (workSchedule.error || financeSettings.error || schedulePeriods.error) {
          throw workSchedule.error || financeSettings.error || schedulePeriods.error;
        }
        const totals = MONTHS.map(() => new Map<string, { date: Date; baseHours: number; overtimeHours: number }>());
        const regularStart = workSchedule.data?.regular_start?.slice(0, 5) || "09:00";
        const regularEnd = workSchedule.data?.regular_end?.slice(0, 5) || "18:00";
        const periods = (schedulePeriods.data || []) as WorkSchedulePeriod[];
        for (const log of logs) {
          const start = new Date(log.start_time);
          if (Number.isNaN(start.getTime())) continue;
          const days = totals[start.getMonth()];
          const dateKey = localDateKey(start);
          const workedDay = days.get(dateKey) || { date: start, baseHours: 0, overtimeHours: 0 };
          days.set(dateKey, workedDay);
          // Keep the existing meal-day rule, but only completed sessions add working hours.
          if (!log.end_time) continue;
          const end = new Date(log.end_time);
          if (Number.isNaN(end.getTime())) continue;
          const schedule = resolveWorkSchedule(start, regularStart, regularEnd, periods);
          const calculated = calculateWorkHours(start, end, schedule.regularStart, schedule.regularEnd);
          workedDay.baseHours += calculated.baseHours;
          workedDay.overtimeHours += calculated.overtimeHours;
        }
        const deductLunch = financeSettings.data?.eight_hour_workday ?? true;
        setHoursByMonth(totals.map((hours) => {
          const days = Array.from(hours.values());
          const summary = summarizeDailyWorkHours(days, deductLunch);
          return {
            regular: summary.baseHours,
            overtime: summary.overtimeHours,
            workdays: days.filter((day) => {
              const weekday = day.date.getDay() >= 1 && day.date.getDay() <= 5;
              return weekday || day.baseHours + day.overtimeHours >= 4;
            }).length,
          };
        }));
        setLoadedKey(key);
      } catch (error) {
        if (cancelled) return;
        console.error("Calculator data load error:", error);
        setHoursByMonth(EMPTY_MONTHS());
        setLoadError("Neizdevās ielādēt stundu datus.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadHours();
    return () => { cancelled = true; };
  }, [selectedUserId, selectedYear]);

  useEffect(() => {
    let cancelled = false;
    setRatePeriods([]);
    setRatesLoadedFor("");
    setRateError("");
    setRateNotice("");
    if (!selectedUserId) return;
    async function loadRatePeriods() {
      const { data, error } = await supabase
        .from("user_salary_rate_periods")
        .select("effective_from, hourly_rate, official_hourly_rate")
        .eq("user_id", selectedUserId)
        .order("effective_from", { ascending: false });
      if (cancelled) return;
      if (error) {
        setRateError("Neizdevās ielādēt likmju vēsturi. Algu summas netiek rādītas.");
        return;
      }
      setRatePeriods((data || []).map((period) => ({
        effective_from: period.effective_from,
        hourly_rate: Number(period.hourly_rate),
        official_hourly_rate: Number(period.official_hourly_rate),
      })));
      setRatesLoadedFor(selectedUserId);
    }
    void loadRatePeriods();
    return () => { cancelled = true; };
  }, [selectedUserId]);

  useEffect(() => {
    const currentRates = resolveRates(ratePeriods, selectedYear, rateMonth);
    setHourlyRate(String(currentRates.hourly_rate));
    setOfficialHourlyRate(String(currentRates.official_hourly_rate));
  }, [ratePeriods, selectedYear, rateMonth]);

  const ratesReady = Boolean(selectedUserId) && ratesLoadedFor === selectedUserId;
  const canEditRates = Boolean(selectedUserId) && (selectedUserId === authUserId || isAdmin);

  async function saveRates() {
    if (!ratesReady || !canEditRates || savingRates) return;
    const rate = Number(hourlyRate);
    const officialRate = Number(officialHourlyRate);
    if (!hourlyRate.trim() || !officialHourlyRate.trim() || !Number.isFinite(rate) || !Number.isFinite(officialRate) || rate < 0 || officialRate < 0 || rate > 10000 || officialRate > 10000) {
      setRateNotice("Ievadi derīgas likmes no 0 līdz 10 000 €.");
      return;
    }
    const effectiveFrom = monthKey(selectedYear, rateMonth);
    const entry = { effective_from: effectiveFrom, hourly_rate: roundMoney(rate), official_hourly_rate: roundMoney(officialRate) };
    setSavingRates(true);
    setRateNotice("");
    try {
      const { error } = await supabase.from("user_salary_rate_periods").upsert(
        { user_id: selectedUserId, ...entry },
        { onConflict: "user_id,effective_from" },
      );
      if (error) throw error;
      setRatePeriods((previous) => [
        ...previous.filter((period) => period.effective_from !== effectiveFrom),
        entry,
      ].sort((a, b) => b.effective_from.localeCompare(a.effective_from)));
      setRateNotice(`Likmes saglabātas no ${MONTHS[rateMonth]} ${selectedYear}.`);
    } catch (error) {
      console.error("Salary rate save error:", error);
      setRateNotice("Neizdevās saglabāt likmes.");
    } finally {
      setSavingRates(false);
    }
  }

  const dataReady = !loading && loadedKey === `${selectedUserId}:${selectedYear}`;
  const salaryReady = dataReady && ratesReady;

  const rows = useMemo(
    () =>
      MONTHS.map((month, index) => {
        const regularHours = hoursByMonth[index].regular;
        const overtimeHours = hoursByMonth[index].overtime;
        const normHours = monthlyNormHours(selectedYear, index);
        const rates = resolveRates(ratePeriods, selectedYear, index);
        const hourlyRate = rates.hourly_rate;
        const officialHourlyRate = rates.official_hourly_rate;
        const worked = regularHours !== 0 || overtimeHours !== 0;
        const mealAllowance = paidMeals
          ? roundMoney(hoursByMonth[index].workdays * mealRate)
          : 0;

        const fullGross = (multiplier: number) =>
          regularHours * hourlyRate + overtimeHours * hourlyRate * multiplier;
        const fullyOfficialNet = (multiplier: number) =>
          calculateNetSalary(fullGross(multiplier), taxBookSubmitted, dependants, selectedYear);
        const fullyOfficial = (multiplier: number) =>
          roundMoney(fullyOfficialNet(multiplier) + mealAllowance);
        const officialGross = worked ? normHours * officialHourlyRate : 0;
        const mixedOfficialNet = calculateNetSalary(officialGross, taxBookSubmitted, dependants, selectedYear);
        const extraPart = (multiplier: number) =>
          worked ? roundMoney(fullGross(multiplier) - officialGross) : 0;
        const officialPlusExtra = (multiplier: number) =>
          roundMoney(mixedOfficialNet + extraPart(multiplier) + mealAllowance);

        return {
          month,
          normHours,
          regularHours,
          overtimeHours,
          fullyOfficialA: fullyOfficial(multiplierA),
          fullyOfficialB: fullyOfficial(multiplierB),
          officialPlusExtraA: officialPlusExtra(multiplierA),
          officialPlusExtraB: officialPlusExtra(multiplierB),
          netByScenario: {
            fullyOfficialA: fullyOfficialNet(multiplierA),
            fullyOfficialB: fullyOfficialNet(multiplierB),
            officialPlusExtraA: mixedOfficialNet,
            officialPlusExtraB: mixedOfficialNet,
          },
          payoutByScenario: {
            fullyOfficialA: 0,
            fullyOfficialB: 0,
            officialPlusExtraA: extraPart(multiplierA),
            officialPlusExtraB: extraPart(multiplierB),
          },
        };
      }),
    [
      dependants,
      ratePeriods,
      hoursByMonth,
      multiplierA,
      multiplierB,
      mealRate,
      paidMeals,
      taxBookSubmitted,
      selectedYear,
    ],
  );

  if (!allowed) {
    return <p className="p-6 text-sm text-zinc-500">Pārbauda piekļuvi...</p>;
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1500px] space-y-4 sm:space-y-6 sm:p-4">
      <div>
        <h1 className="text-2xl font-bold">Algu kalkulatori</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {selectedYear}. gada kopsavilkums
        </p>
      </div>

      <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700 lg:grid-cols-6 lg:gap-4 lg:p-4">
        <label className="col-span-2 min-w-0 space-y-1">
          <span className="text-sm font-medium">Lietotājs</span>
          <select
            value={selectedUserId}
            disabled={savingRates}
            onChange={(event) => {
              const userId = event.target.value;
              if (!users.some((user) => user.id === userId)) return;
              setSelectedUserId(userId);
              if (authUserId) {
                try {
                  window.localStorage.setItem(`calculators-selected-user:${authUserId}`, userId);
                } catch {
                  // Selection still works for the current page.
                }
              }
            }}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3"
          >
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.display_name || user.email || user.id}
              </option>
            ))}
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span className="text-sm font-medium">Stundas likme</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={hourlyRate}
            disabled={!ratesReady || !canEditRates || savingRates}
            onChange={(event) => setHourlyRate(event.target.value)}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3"
          />
        </label>

        <label className="min-w-0 space-y-1">
          <span className="text-sm font-medium">Ofic. likme</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={officialHourlyRate}
            disabled={!ratesReady || !canEditRates || savingRates}
            onChange={(event) => setOfficialHourlyRate(event.target.value)}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3"
          />
        </label>

        <label className="min-w-0 space-y-1">
          <span className="text-sm font-medium">Gads</span>
          <select value={selectedYear} disabled={savingRates} onChange={(event) => { setSelectedYear(Number(event.target.value)); setRateNotice(""); }}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3">
            {YEARS.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1">
          <span className="text-sm font-medium">Likmes spēkā no</span>
          <select value={rateMonth} disabled={savingRates} onChange={(event) => { setRateMonth(Number(event.target.value)); setRateNotice(""); }}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800">
            {MONTHS.map((month, index) => <option key={month} value={index}>{month} {selectedYear}</option>)}
          </select>
        </label>
        <div className="col-span-2 min-w-0">
          <button type="button" onClick={saveRates} disabled={!ratesReady || !canEditRates || savingRates}
            className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
            {savingRates ? "Saglabā..." : "Saglabāt likmes"}
          </button>
          <p className="mt-1 text-xs text-zinc-500">Likmes sākas izvēlētajā mēnesī un ir spēkā līdz nākamajām izmaiņām. Iepriekšējie mēneši nemainās.</p>
          {rateNotice && <p role="status" className={`mt-1 text-sm ${rateNotice.startsWith("Likmes saglabātas") ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>{rateNotice}</p>}
          {rateError && <p role="alert" className="mt-1 text-sm text-red-600">{rateError}</p>}
        </div>
        <label className="col-span-2 min-w-0 space-y-1">
          <span className="text-sm font-medium">Algas scenārijs</span>
          <select value={salaryScenario} onChange={(event) => setSalaryScenario(event.target.value as SalaryScenario)}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3">
            {SCENARIOS.map((scenario) => <option key={scenario.key} value={scenario.key}>{scenario.label}</option>)}
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span className="text-sm font-medium">Apgādājamie</span>
          <input
            type="number"
            min="0"
            step="1"
            value={dependants}
            onChange={(event) => setDependants(Math.max(0, Math.floor(Number(event.target.value))))}
            className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3"
          />
        </label>

        <label className="col-span-2 flex min-w-0 items-center gap-2">
          <input
            type="checkbox"
            checked={taxBookSubmitted}
            onChange={(event) => setTaxBookSubmitted(event.target.checked)}
          />
          <span className="text-sm">Algas nodokļa grāmatiņa ir iesniegta</span>
        </label>
      </div>

      <details className="w-full min-w-0 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
        <summary className="cursor-pointer font-semibold">Likmju vēsture</summary>
        <div className="mt-2 space-y-2 text-sm">
          {!ratesReady ? <p className="text-zinc-500">Likmes vēl nav ielādētas.</p> : <>
            <div className="text-zinc-500">Sākotnējās likmes: {money.format(DEFAULT_RATES.hourly_rate)}/h · ofic. {money.format(DEFAULT_RATES.official_hourly_rate)}/h</div>
            {ratePeriods.slice().reverse().map((period) => (
              <div key={period.effective_from} className="flex flex-wrap items-center justify-between gap-1 border-t border-zinc-200 pt-2 dark:border-zinc-700">
                <span>{period.effective_from.slice(0, 7)}</span>
                <span>{money.format(period.hourly_rate)}/h · ofic. {money.format(period.official_hourly_rate)}/h</span>
              </div>
            ))}
          </>}
        </div>
      </details>

      <div className={tableFrame}>
        <FixedMonthColumn />
        <div className={scrollFrame} tabIndex={0} aria-label="Mēnešu algu tabulas vērtības" role="region">
          <table className="w-full min-w-[48rem] table-fixed border-separate border-spacing-0 text-sm lg:min-w-0">
            <thead>
              <tr>
                {["Norma", "Pamatstundas", "Virsstundas", "Alga (Neto)", "Ofic. Neto", "Izmaksa"].map((heading) => (
                  <th scope="col" key={heading} className={columnHeader}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.month} aria-label={row.month} className={rowStyle}>
                  <td className={dataCell}>{formatHours(row.normHours)}</td>
                  <td className={dataCell}>{dataReady ? formatHours(row.regularHours) : "—"}</td>
                  <td className={dataCell}>{dataReady ? formatHours(row.overtimeHours) : "—"}</td>
                  <td className={dataCell + " font-semibold"}>{salaryReady ? money.format(row[salaryScenario]) : "—"}</td>
                  <td className={dataCell}>{salaryReady ? money.format(row.netByScenario[salaryScenario]) : "—"}</td>
                  <td className={dataCell}>{salaryReady ? money.format(row.payoutByScenario[salaryScenario]) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-zinc-500 lg:hidden">Pavelc tabulas vērtības uz sāniem, lai redzētu pārējās kolonnas.</p>

      <details className="w-full min-w-0 max-w-full rounded-xl border border-zinc-200 p-2 dark:border-zinc-700 sm:p-3">
        <summary className="cursor-pointer rounded p-1 text-lg font-semibold">Salīdzini algas</summary>
        <div className={tableFrame + " mt-3"}>
          <FixedMonthColumn grouped />
          <div className={scrollFrame} tabIndex={0} role="region" aria-label="Algu scenāriju salīdzinājums">
            <table className="w-full min-w-[28rem] table-fixed border-separate border-spacing-0 text-sm lg:min-w-0">
              <colgroup span={2} /><colgroup span={2} />
              <thead>
                <tr>
                  <th scope="colgroup" colSpan={2} className={groupHeader}>Visa oficiāli</th>
                  <th scope="colgroup" colSpan={2} className={groupHeader}>Saliktā</th>
                </tr>
                <tr>
                  {SCENARIOS.map((scenario, index) => (
                    <th scope="col" key={scenario.key} className={columnHeader + " !h-9 text-center"}>{index % 2 === 0 ? "1,5×" : "2×"}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.month} aria-label={row.month} className={rowStyle}>
                    {SCENARIOS.map((scenario) => (
                      <td key={scenario.key} className={dataCell + " font-semibold"}>{salaryReady ? money.format(row[scenario.key]) : "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Pusdienas</h2>
        <div className="grid w-full min-w-0 max-w-full grid-cols-1 items-end gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700 sm:grid-cols-2">
          <label className="flex min-h-10 items-center gap-2">
            <input
              type="checkbox"
              checked={paidMeals}
              onChange={(event) => setPaidMeals(event.target.checked)}
              className="h-5 w-5"
            />
            <span className="text-sm font-medium">Apmaksātas pusdienas</span>
          </label>

          <label className="min-w-0 space-y-1">
            <span className="block text-sm font-medium">Likme dienā</span>
            <input
              type="number"
              min="0"
              step="0.5"
              value={mealRate}
              onChange={(event) =>
                setMealRate(Math.max(0, Number(event.target.value)))
              }
              className="block w-full min-w-0 max-w-full rounded border border-zinc-300 bg-white px-2 py-2 text-base dark:border-zinc-600 dark:bg-zinc-800 sm:px-3"
            />
          </label>
        </div>
      </section>

      {loading && <p className="text-sm text-zinc-500">Atjauno stundu datus...</p>}
      {loadError && <p role="alert" className="text-sm text-red-600">{loadError}</p>}
      {selectedYear > 2027 && <p className="text-sm text-amber-700 dark:text-amber-400">Nākotnes nodokļu aprēķins ir prognoze pēc 2027. gada parametriem.</p>}

      <div className="space-y-1 text-xs text-zinc-500">
        <p>
          Oficiālajai neto algai izmantots: darbinieka VSAOI 10,5%, IIN 25,5%,
          neapliekamais minimums {getNonTaxableMinimum(selectedYear)} € un 250 € atvieglojums par apgādājamo.
        </p>
        <p>
          Aprēķins ir informatīvs un neaizstāj grāmatvedības algas aprēķinu. Saliktās algas scenārijs saglabāts tikai salīdzināšanai; tas nav nodokļu atbrīvojuma pamatojums. Izmaksa rāda aprēķināto starpību starp kopējo un oficiālo bruto daļu, nevis reģistrētu maksājumu.
        </p>
        <p>Norma: standarta 5 dienu darba nedēļa ar Latvijas svētku dienām un pirmssvētku saīsinājumiem; individuāli pārceltās darba dienas un vēl neizziņotās svētku dienas nav iekļautas.</p>
      </div>
    </div>
  );
}
