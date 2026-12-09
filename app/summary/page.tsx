"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { format } from "date-fns";
import { Search, X } from "lucide-react";
import { matchesSearch } from "@/lib/searchMatch";
import Calendar from "./Calendar";
import DayModal from "./DayModal";
import MonthlySummary from "./MonthlySummary";
import {
  calculateWorkHours,
  calculateTaskHoursByDate,
  resolveWorkSchedule,
  roundToQuarterHour,
  type WorkSchedulePeriod,
} from "./utils";

type WorkSegment = {
  startHour: number;
  endHour: number;
};

type DayEntry = {
  baseHours: number;
  overtimeHours: number;
  taskHours?: number;
  workSegments: WorkSegment[];
  plannedCount?: number;
};

type MonthOption = {
  year: number;
  month: number;
};

type WorkLogRow = {
  start_time: string;
  end_time: string;
};

type TaskLogRow = {
  id?: number;
  title?: string | null;
  note?: string | null;
  start_time: string;
  end_time: string | null;
  session_id?: string | null;
  transport_request_id?: number | null;
};

function ensureDayEntry(map: Record<string, DayEntry>, date: string): DayEntry {
  if (!map[date]) {
    map[date] = {
      baseHours: 0,
      overtimeHours: 0,
      workSegments: [],
    };
  }

  return map[date];
}

function getHourDecimal(date: Date) {
  return (
    date.getHours() +
    date.getMinutes() / 60 +
    date.getSeconds() / 3600 +
    date.getMilliseconds() / 3600000
  );
}

function addWorkSegmentsByDate(
  map: Record<string, DayEntry>,
  start: Date,
  end: Date,
) {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
  if (end <= start) return;

  let currentStart = new Date(start);

  while (currentStart < end) {
    const dayKey = format(currentStart, "yyyy-MM-dd");

    const nextDayStart = new Date(currentStart);
    nextDayStart.setHours(0, 0, 0, 0);
    nextDayStart.setDate(nextDayStart.getDate() + 1);

    const currentEnd = end < nextDayStart ? end : nextDayStart;

    const startHour = getHourDecimal(currentStart);
    const endHour =
      currentEnd.getTime() === nextDayStart.getTime()
        ? 24
        : getHourDecimal(currentEnd);

    ensureDayEntry(map, dayKey).workSegments.push({
      startHour,
      endHour,
    });

    currentStart = currentEnd;
  }
}

export default function SummaryPage() {
  const [entries, setEntries] = useState<Record<string, DayEntry>>({});
  const [availableMonths, setAvailableMonths] = useState<MonthOption[]>([]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMonth, setSearchMonth] = useState("all");
  const [searchableTasks, setSearchableTasks] = useState<TaskLogRow[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [selectedPlannedTaskId, setSelectedPlannedTaskId] = useState<number | null>(null);
  const [ownerId, setOwnerId] = useState("");
  const [showWorkTime, setShowWorkTime] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [eightHourWorkday, setEightHourWorkday] = useState(true);
  const [regularWorkStart, setRegularWorkStart] = useState("09:00");
  const [regularWorkEnd, setRegularWorkEnd] = useState("18:00");
  const [workSchedulePeriods, setWorkSchedulePeriods] = useState<WorkSchedulePeriod[]>([]);
  const [workScheduleReady, setWorkScheduleReady] = useState(false);

  useEffect(() => {
    async function resolveOwner() {
      const { data: authData } = await supabase.auth.getUser();
      if (authData.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", authData.user.id)
          .single();
        setShowWorkTime(profile?.role !== "viewer");
        setIsAdmin(profile?.role === "admin");
      }
      const { data } = await supabase.rpc("get_accessible_summary_users");
      const users = (data || []) as { id: string; email: string | null }[];
      const parameters = new URLSearchParams(window.location.search);
      const requested = parameters.get("user") || "";
      const requestedDate = parameters.get("date") || "";
      const requestedPlannedTaskId = Number(parameters.get("plannedTask")) || null;
      const storageKey = authData.user
        ? `summary-selected-user:${authData.user.id}`
        : "";
      const saved = storageKey ? localStorage.getItem(storageKey) || "" : "";
      const selected = users.some((item) => item.id === requested)
        ? requested
        : users.some((item) => item.id === saved)
          ? saved
          : users[0]?.id || "";
      if (selected && storageKey) localStorage.setItem(storageKey, selected);
      setOwnerId(selected);
      if (selected) {
        const [
          { data: financeSettings },
          { data: workSchedule },
          { data: schedulePeriods },
        ] =
          await Promise.all([
            supabase
              .from("user_finance_settings")
              .select("eight_hour_workday")
              .eq("user_id", selected)
              .maybeSingle(),
            supabase
              .from("user_work_schedule_settings")
              .select("regular_start, regular_end")
              .eq("user_id", selected)
              .maybeSingle(),
            supabase
              .from("user_work_schedule_periods")
              .select("valid_from, valid_until, regular_start, regular_end")
              .eq("user_id", selected)
              .order("valid_from", { ascending: false }),
          ]);
        setEightHourWorkday(financeSettings?.eight_hour_workday ?? true);
        setRegularWorkStart(workSchedule?.regular_start?.slice(0, 5) || "09:00");
        setRegularWorkEnd(workSchedule?.regular_end?.slice(0, 5) || "18:00");
        setWorkSchedulePeriods((schedulePeriods || []) as WorkSchedulePeriod[]);
        setWorkScheduleReady(true);
      }
      if (selected) await loadAvailableMonths(selected);
      else setLoading(false);
      if (/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
        const [year, month] = requestedDate.split("-").map(Number);
        setSelectedYear(year);
        setSelectedMonth(month - 1);
        setSelectedDate(requestedDate);
        setSelectedPlannedTaskId(requestedPlannedTaskId);
      }
    }
    resolveOwner();
  }, []);

  useEffect(() => {
    if (availableMonths.length > 0 && workScheduleReady) {
      loadData(ownerId);
    }
  }, [selectedYear, selectedMonth, availableMonths, ownerId, workScheduleReady]);

  async function loadAvailableMonths(selectedOwnerId: string) {
    const { data: workLogs, error: workError } = await supabase
      .from("work_logs")
      .select("id, start_time")
      .eq("user_id", selectedOwnerId)
      .eq("is_test", false);

    const [
      { data: taskLogs, error: taskError },
      { data: plannedTasks, error: plannedError },
    ] = await Promise.all([
      supabase
        .from("task_logs")
        .select("id, title, note, start_time, end_time, session_id")
        .eq("user_id", selectedOwnerId)
        .is("deleted_at", null)
        .order("start_time", { ascending: false }),
      supabase
        .from("planned_tasks")
        .select("scheduled_date")
        .eq("assignee_id", selectedOwnerId)
        .in("status", ["planned", "started"])
        .not("scheduled_date", "is", null),
    ]);

    if (workError || taskError || plannedError) {
      console.error("Summary month load error:", {
        workError,
        taskError,
        plannedError,
      });
      setAvailableMonths([]);
      setSearchableTasks([]);
      setLoading(false);
      return;
    }

    const regularSessionIds = new Set((workLogs || []).map((log) => log.id));
    const taskRows = ((taskLogs || []) as TaskLogRow[]).filter(
      (task) => task.session_id === null || regularSessionIds.has(task.session_id),
    );
    const taskIds = taskRows.flatMap((task) => task.id ? [task.id] : []);
    const { data: linkedRequests } = taskIds.length
      ? await supabase.from("planned_tasks").select("task_log_id, transport_request_id").in("task_log_id", taskIds).not("transport_request_id", "is", null)
      : { data: [] as { task_log_id: number; transport_request_id: number }[] };
    const requestByTask = new Map((linkedRequests || []).map((item) => [item.task_log_id, item.transport_request_id]));
    setSearchableTasks(taskRows.map((task) => ({ ...task, transport_request_id: task.id ? requestByTask.get(task.id) || null : null })));

    const allDates = [
      ...((workLogs || []) as { start_time: string }[]).map(
        (w) => new Date(w.start_time),
      ),
      ...taskRows.map((t) => new Date(t.start_time)),
      ...((plannedTasks || []) as { scheduled_date: string }[]).map(
        (task) => new Date(`${task.scheduled_date}T12:00:00`),
      ),
    ];

    const monthSet = new Set<string>();

    allDates.forEach((date) => {
      if (Number.isNaN(date.getTime())) return;
      monthSet.add(`${date.getFullYear()}-${date.getMonth()}`);
    });

    const sorted = Array.from(monthSet)
      .map((key) => {
        const [year, month] = key.split("-").map(Number);
        return { year, month };
      })
      .sort((a, b) => a.year - b.year || a.month - b.month);

    setAvailableMonths(sorted);

    const today = new Date();
    const todayMatch = sorted.find(
      (m) => m.year === today.getFullYear() && m.month === today.getMonth(),
    );

    if (todayMatch) {
      setSelectedYear(todayMatch.year);
      setSelectedMonth(todayMatch.month);
    } else if (sorted.length > 0) {
      const latest = sorted[sorted.length - 1];
      setSelectedYear(latest.year);
      setSelectedMonth(latest.month);
    } else {
      setSelectedYear(today.getFullYear());
      setSelectedMonth(today.getMonth());
    }
  }

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("lv-LV");
    if (!query && searchMonth === "all") return [];

    return searchableTasks.filter((task) => {
      const date = new Date(task.start_time);
      if (Number.isNaN(date.getTime())) return false;
      const taskMonth = `${date.getFullYear()}-${date.getMonth()}`;
      if (searchMonth !== "all" && taskMonth !== searchMonth) return false;
      const dateText = Number.isNaN(date.getTime())
        ? ""
        : format(date, "yyyy-MM-dd");
      const searchableText = [task.title, task.note, dateText]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("lv-LV");

      return !query || matchesSearch(searchableText, query);
    });
  }, [searchMonth, searchQuery, searchableTasks]);

  const searchActive = searchQuery.trim().length > 0 || searchMonth !== "all";
  const monthSchedule = resolveWorkSchedule(
    new Date(selectedYear, selectedMonth, 1),
    regularWorkStart,
    regularWorkEnd,
    workSchedulePeriods,
  );
  const selectedDaySchedule = selectedDate
    ? resolveWorkSchedule(
        new Date(`${selectedDate}T12:00:00`),
        regularWorkStart,
        regularWorkEnd,
        workSchedulePeriods,
      )
    : monthSchedule;

  async function loadData(selectedOwnerId: string) {
    setLoading(true);

    const from = new Date(selectedYear, selectedMonth, 1);
    const nextMonthStart = new Date(selectedYear, selectedMonth + 1, 1);

    const { data: workLogs, error: workError } = await supabase
      .from("work_logs")
      .select("id, start_time, end_time")
      .eq("user_id", selectedOwnerId)
      .eq("is_test", false)
      .gte("start_time", from.toISOString())
      .lt("start_time", nextMonthStart.toISOString());

    const { data: taskLogs, error: taskError } = await supabase
      .from("task_logs")
      .select("start_time, end_time, session_id")
      .eq("user_id", selectedOwnerId)
      .is("deleted_at", null)
      .gte("start_time", from.toISOString())
      .lt("start_time", nextMonthStart.toISOString());

    const fromDate = format(from, "yyyy-MM-dd");
    const nextMonthDate = format(nextMonthStart, "yyyy-MM-dd");
    const { data: plannedTasks, error: plannedError } = await supabase
      .from("planned_tasks")
      .select("scheduled_date, status")
      .eq("assignee_id", selectedOwnerId)
      .gte("scheduled_date", fromDate)
      .lt("scheduled_date", nextMonthDate)
      .in("status", ["planned", "started"]);

    if (workError || taskError || plannedError) {
      console.error("Summary data load error:", {
        workError,
        taskError,
        plannedError,
      });
      setEntries({});
      setLoading(false);
      return;
    }

    const dataMap: Record<string, DayEntry> = {};

    ((workLogs || []) as WorkLogRow[]).forEach((log) => {
      if (!log.start_time || !log.end_time) return;

      const start = new Date(log.start_time);
      const end = new Date(log.end_time);
      const date = format(start, "yyyy-MM-dd");
      const schedule = resolveWorkSchedule(
        start,
        regularWorkStart,
        regularWorkEnd,
        workSchedulePeriods,
      );

      const { baseHours, overtimeHours } = calculateWorkHours(
        start,
        end,
        schedule.regularStart,
        schedule.regularEnd,
      );
      const entry = ensureDayEntry(dataMap, date);

      entry.baseHours += baseHours;
      entry.overtimeHours += overtimeHours;

      addWorkSegmentsByDate(dataMap, start, end);
    });

    const regularSessionIds = new Set((workLogs || []).map((log) => log.id));
    const allTasks = ((taskLogs || []) as TaskLogRow[]).filter(
      (task) => task.session_id === null || regularSessionIds.has(task.session_id),
    );
    const taskByDate = calculateTaskHoursByDate(allTasks);

    Object.entries(taskByDate).forEach(([date, hours]) => {
      const entry = ensureDayEntry(dataMap, date);
      entry.taskHours = (entry.taskHours || 0) + hours;
    });

    ((plannedTasks || []) as {
      scheduled_date: string;
      status: string;
    }[]).forEach((task) => {
      const entry = ensureDayEntry(dataMap, task.scheduled_date);
      entry.plannedCount = (entry.plannedCount || 0) + 1;
    });

    setEntries(dataMap);
    setLoading(false);
  }

  return (
    <div className="min-h-screen bg-background px-4 py-6 text-foreground">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-2xl font-bold">
            {new Date(selectedYear, selectedMonth).toLocaleString("lv-LV", {
              year: "numeric",
              month: "long",
            })}
          </h1>

          <select
            value={`${selectedYear}-${selectedMonth}`}
            onChange={(e) => {
              const [y, m] = e.target.value.split("-").map(Number);
              setSelectedYear(y);
              setSelectedMonth(m);
            }}
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-black shadow-sm outline-none sm:w-auto dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
          >
            {availableMonths.map(({ year, month }) => (
              <option
                key={`${year}-${month}`}
                value={`${year}-${month}`}
                className="bg-white text-black dark:bg-zinc-900 dark:text-white"
              >
                {new Date(year, month).toLocaleString("lv-LV", {
                  year: "numeric",
                  month: "long",
                })}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                size={20}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Meklēt pēc darba nosaukuma, piezīmēm vai datuma..."
                aria-label="Meklēt veiktajos darbos"
                className="w-full rounded-xl border border-zinc-300 bg-white py-3 pl-11 pr-11 text-black shadow-sm outline-none placeholder:text-zinc-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Notīrīt meklēšanu"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                  <X size={18} />
                </button>
              )}
            </div>
            <select
              value={searchMonth}
              onChange={(event) => setSearchMonth(event.target.value)}
              aria-label="Meklēšanas mēnesis"
              className="rounded-xl border border-zinc-300 bg-white px-3 py-3 text-black shadow-sm outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
            >
              <option value="all">Visi mēneši</option>
              {availableMonths.map(({ year, month }) => (
                <option key={`${year}-${month}`} value={`${year}-${month}`}>
                  {new Date(year, month).toLocaleString("lv-LV", {
                    year: "numeric",
                    month: "long",
                  })}
                </option>
              ))}
            </select>
          </div>

          {searchActive && (
            <div className="overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
              <div className="border-b border-zinc-200 px-4 py-2 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                Atrasti ieraksti: {searchResults.length}
              </div>

              {searchResults.length === 0 ? (
                <p className="px-4 py-5 text-sm text-zinc-600 dark:text-zinc-300">
                  Neviens veiktais darbs neatbilst meklējumam.
                </p>
              ) : (
                <div className="max-h-80 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-700">
                  {searchResults.map((task) => {
                    const taskDate = new Date(task.start_time);
                    const dateKey = format(taskDate, "yyyy-MM-dd");

                    return (
                      <div
                        key={task.id ?? `${task.start_time}-${task.title}`}
                        className="block w-full px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <button type="button" className="w-full text-left" onClick={() => { setSelectedTaskId(task.id ?? null); setSelectedDate(dateKey); }}>
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-medium">
                            {task.title || "Bez nosaukuma"}
                          </span>
                          <span className="shrink-0 text-sm text-zinc-500 dark:text-zinc-400">
                            {dateKey} · {format(taskDate, "HH:mm")}
                          </span>
                        </div>
                        {task.note && (
                          <p className="mt-1 line-clamp-2 text-sm text-zinc-600 dark:text-zinc-300">
                            {task.note}
                          </p>
                        )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <MonthlySummary
          data={entries}
          deductWeekdayLunch={eightHourWorkday}
        />

        {loading ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm">
            Ielādē kalendāru...
          </div>
        ) : (
          <Calendar
            year={selectedYear}
            month={selectedMonth}
            data={entries}
            regularWorkStart={monthSchedule.regularStart}
            regularWorkEnd={monthSchedule.regularEnd}
            onDayClick={(date) => {
              setSelectedTaskId(null);
              setSelectedDate(date);
            }}
          />
        )}

        {selectedDate && ownerId && (
          <DayModal
            date={selectedDate}
            ownerId={ownerId}
            showWorkTime={showWorkTime}
            isAdmin={isAdmin}
            regularWorkStart={selectedDaySchedule.regularStart}
            regularWorkEnd={selectedDaySchedule.regularEnd}
            deductWeekdayLunch={eightHourWorkday}
            initialTaskId={selectedTaskId}
            initialPlannedTaskId={selectedPlannedTaskId}
            onWorkTimeChanged={() => loadData(ownerId)}
            onClose={() => {
              setSelectedTaskId(null);
              setSelectedPlannedTaskId(null);
              setSelectedDate(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
