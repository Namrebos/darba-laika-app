"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { addPhotoTimestamp } from "@/lib/addPhotoTimestamp";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import Image from "next/image";
import TaskCard from "../components/TaskCard";
import UnifiedTransportRequestForm from "@/app/components/UnifiedTransportRequestForm";
import { ExternalLink } from "lucide-react";
import {
  getCachedAccess,
  getOfflineWorkday,
  newOfflineId,
  saveOfflineWorkday,
  type OfflineWorkdayRecord,
} from "@/lib/offlineStore";
import { syncOfflineWorkday } from "@/lib/offlineSync";

type Task = {
  id: string;
  title: string;
  notes: string;
  tags: string[];
  images: File[];
  uploadedImageUrls: string[];
  status: "starting" | "active" | "finished" | "review";
  startTime?: Date;
  endTime?: Date;
  supabaseTaskId?: number;
  plannedTaskId?: number;
  transportRequestId?: number;
  offlineId: string;
  deleted?: boolean;
};

type PlannedTask = {
  id: number;
  title: string;
  note: string;
  scheduled_time: string | null;
  position: number;
  imageUrls: string[];
  transport_request_id: number | null;
};

type DictionaryWord = {
  name: string;
  usageCount: number;
};

function HatGlassesIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 18a2 2 0 0 0-4 0" />
      <path d="m19 11-2.11-6.657a2 2 0 0 0-2.752-1.148l-1.276.61A2 2 0 0 1 12 4H8.5a2 2 0 0 0-1.925 1.456L5 11" />
      <path d="M2 11h20" />
      <circle cx="17" cy="18" r="3" />
      <circle cx="7" cy="18" r="3" />
    </svg>
  );
}

function makeLocalId() {
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function WorkdayPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [workdayState, setWorkdayState] = useState<"inactive" | "active">(
    "inactive",
  );
  const [tasks, setTasks] = useState<Task[]>([]);
  const [dictionaryWords, setDictionaryWords] = useState<DictionaryWord[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [sessionOfflineId, setSessionOfflineId] = useState<string | null>(null);
  const [sessionStartTime, setSessionStartTime] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [testModeEnabled, setTestModeEnabled] = useState(false);
  const [isTestWorkday, setIsTestWorkday] = useState(false);
  const [testActionPending, setTestActionPending] = useState(false);
  const [savingTasks, setSavingTasks] = useState<Record<string, boolean>>({});
  const [plannedTasks, setPlannedTasks] = useState<PlannedTask[]>([]);
  const [openedRequestId, setOpenedRequestId] = useState<number | null>(null);
  const [startingPlannedTaskIds, setStartingPlannedTaskIds] = useState<
    Record<number, boolean>
  >({});
  const deletingTaskIds = useRef(new Set<string>());

  useEffect(() => {
    const getUser = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user ?? null;

      if (!user) {
        router.push("/login");
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("role, can_access_workday, test_mode_enabled")
        .eq("id", user.id)
        .single();
      const cachedAccess = !profile
        ? await getCachedAccess<{ role?: string; permissions?: { can_access_workday?: boolean } }>(user.id)
        : undefined;
      if (profile?.role !== "admin" && profile?.can_access_workday !== true && cachedAccess?.role !== "admin" && cachedAccess?.permissions?.can_access_workday !== true) {
        router.replace("/summary");
        return;
      }

      setIsAdmin(profile?.role === "admin" || cachedAccess?.role === "admin");
      setTestModeEnabled(profile?.role === "admin" && profile.test_mode_enabled === true);
      setUser(user);
      await checkSession(user);
      await loadDictionary(user.id);
      await loadTodayPlannedTasks(user.id);
      await supabase.rpc("purge_expired_own_deleted_tasks");
      setLoading(false);
    };

    getUser();
  }, [router]);

  useEffect(() => {
    if (!user || isTestWorkday || !sessionOfflineId || !sessionStartTime || workdayState !== "active") return;
    const timeout = window.setTimeout(async () => {
      const previous = await getOfflineWorkday(user.id);
      const visibleIds = new Set(tasks.map((task) => task.offlineId));
      const deletedTasks = (previous?.tasks || []).filter(
        (task) => task.deleted && !visibleIds.has(task.localId),
      );
      const record: OfflineWorkdayRecord = {
        userId: user.id,
        localId: sessionOfflineId,
        serverId: sessionId ?? undefined,
        startTime: sessionStartTime,
        endTime: null,
        needsSync: true,
        updatedAt: new Date().toISOString(),
        tasks: [...tasks.map((task) => ({
          localId: task.offlineId,
          serverId: task.supabaseTaskId,
          plannedTaskId: task.plannedTaskId,
          transportRequestId: task.transportRequestId,
          title: task.title,
          notes: task.notes,
          startTime: (task.startTime || new Date()).toISOString(),
          endTime: task.endTime?.toISOString() || null,
          deleted: task.deleted === true,
          images: task.images,
          uploadedImageUrls: task.uploadedImageUrls,
        })), ...deletedTasks],
      };
      void saveOfflineWorkday(record, { needsSync: true });
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [user, isTestWorkday, sessionOfflineId, sessionStartTime, sessionId, workdayState, tasks]);

  useEffect(() => {
    if (!user || isTestWorkday || workdayState !== "active") return;
    const timeout = window.setTimeout(() => {
      if (navigator.onLine) void syncOfflineWorkday(user.id);
    }, 3000);
    return () => window.clearTimeout(timeout);
  }, [user, isTestWorkday, workdayState, tasks]);

  useEffect(() => {
    const handleSynced = async () => {
      if (!user) return;
      const record = await getOfflineWorkday(user.id);
      if (!record) return;
      setSessionId(record.serverId ?? null);
      setTasks((current) => {
        let changed = false;
        const next = current.map((task) => {
          const synced = record.tasks.find((item) => item.localId === task.offlineId);
          if (!synced) return task;
          const urlsChanged =
            synced.uploadedImageUrls.length !== task.uploadedImageUrls.length ||
            synced.uploadedImageUrls.some((url, index) => url !== task.uploadedImageUrls[index]);
          const taskChanged =
            task.supabaseTaskId !== synced.serverId ||
            task.images.length !== synced.images.length ||
            urlsChanged;
          if (!taskChanged) return task;
          changed = true;
          return { ...task, supabaseTaskId: synced.serverId, images: synced.images as File[], uploadedImageUrls: synced.uploadedImageUrls };
        });
        return changed ? next : current;
      });
    };
    window.addEventListener("offline-sync-complete", handleSynced);
    return () => window.removeEventListener("offline-sync-complete", handleSynced);
  }, [user]);

  useEffect(() => {
    if (user && sessionId) {
      loadSavedTasks(user.id, sessionId);
    }
  }, [user, sessionId]);

  useEffect(() => {
    const autoSave = async () => {
      for (const task of tasks) {
        const title = task.title.trim();
        const notes = task.notes.trim();

        if (!title || !notes || task.supabaseTaskId || savingTasks[task.id])
          continue;

        await saveTaskToDB(task);
      }
    };

    const timeout = setTimeout(autoSave, 1000);
    return () => clearTimeout(timeout);
  }, [tasks, savingTasks]);

  const normalizeDictionaryWord = (value: string) => {
    return value.trim().replace(/^#+/, "").replace(/\s+/g, "_");
  };

  const loadSavedTasks = async (userId: string, activeSessionId: number) => {
    const { data: logs } = await supabase
      .from("task_logs")
      .select("*")
      .eq("user_id", userId)
      .eq("session_id", activeSessionId)
      .is("deleted_at", null)
      .order("start_time", { ascending: true });

    if (!logs || logs.length === 0) {
      setTasks([]);
      return;
    }

    const taskLogIds = logs.map((log: any) => log.id);

    // Ielādējam tikai šīs darbadienas uzdevumu bildes un abus pieprasījumus vienlaikus.
    const [{ data: images }, { data: linkedPlannedTasks }] = await Promise.all([
      supabase
        .from("task_images")
        .select("task_log_id, url")
        .eq("user_id", userId)
        .in("task_log_id", taskLogIds),
      supabase
        .from("planned_tasks")
        .select("id, task_log_id, transport_request_id")
        .in("task_log_id", taskLogIds),
    ]);

    const restoredTasks: Task[] = logs.map((log: any) => {
      const uploaded =
        images
          ?.filter((img: any) => img.task_log_id === log.id)
          .map((img: any) => img.url) || [];

      const status: Task["status"] = log.end_time
        ? "finished"
        : log.start_time
          ? "active"
          : "starting";

      return {
        id: `task-log-${log.id}`,
        title: log.title ?? "",
        notes: log.note ?? "",
        tags: [],
        images: [],
        uploadedImageUrls: uploaded,
        status,
        startTime: log.start_time ? new Date(log.start_time) : undefined,
        endTime: log.end_time ? new Date(log.end_time) : undefined,
        supabaseTaskId: log.id,
        plannedTaskId: linkedPlannedTasks?.find(
          (planned: any) => planned.task_log_id === log.id,
        )?.id,
        transportRequestId: linkedPlannedTasks?.find(
          (planned: any) => planned.task_log_id === log.id,
        )?.transport_request_id,
        offlineId: log.offline_id || newOfflineId(),
      };
    });

    setTasks(restoredTasks);
  };

  const loadTodayPlannedTasks = async (userId: string) => {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Riga",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const { data: plannedRows } = await supabase
      .from("planned_tasks")
      .select("id, title, note, scheduled_time, position, transport_request_id")
      .eq("assignee_id", userId)
      .eq("scheduled_date", today)
      .eq("status", "planned")
      .order("position", { ascending: true });

    if (!plannedRows || plannedRows.length === 0) {
      setPlannedTasks([]);
      return;
    }

    const plannedIds = plannedRows.map((task) => task.id);
    const { data: plannedImages } = await supabase
      .from("planned_task_images")
      .select("planned_task_id, url")
      .in("planned_task_id", plannedIds);

    setPlannedTasks(
      plannedRows.map((task) => ({
        ...task,
        imageUrls:
          plannedImages
            ?.filter((image) => image.planned_task_id === task.id)
            .map((image) => image.url) || [],
      })),
    );
  };

  const checkSession = async (currentUser: User) => {
    const { data, error } = await supabase
      .from("work_logs")
      .select("*")
      .eq("user_id", currentUser.id)
      .is("end_time", null)
      .order("start_time", { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      setSessionId(data[0].id);
      setSessionOfflineId(data[0].created_at);
      setSessionStartTime(data[0].start_time);
      setIsTestWorkday(data[0].is_test === true);
      setWorkdayState("active");
      return;
    }

    if (error || !navigator.onLine) {
      const offline = await getOfflineWorkday(currentUser.id);
      if (offline && !offline.endTime) {
        setSessionId(offline.serverId ?? null);
        setSessionOfflineId(offline.localId);
        setSessionStartTime(offline.startTime);
        setWorkdayState("active");
        setTasks(
          offline.tasks
            .filter((task) => !task.deleted)
            .map((task) => ({
              id: `offline-${task.localId}`,
              offlineId: task.localId,
              title: task.title,
              notes: task.notes,
              tags: [],
              images: task.images as File[],
              uploadedImageUrls: task.uploadedImageUrls,
              status: task.endTime ? "finished" : "active",
              startTime: new Date(task.startTime),
              endTime: task.endTime ? new Date(task.endTime) : undefined,
              supabaseTaskId: task.serverId,
              plannedTaskId: task.plannedTaskId,
              transportRequestId: task.transportRequestId,
            })),
        );
      }
    }
  };

  const loadDictionary = async (userId: string) => {
    const { data } = await supabase
      .from("tags")
      .select("name, usage_count")
      .eq("user_id", userId);

    if (!data) {
      setDictionaryWords([]);
      return;
    }

    const mapped: DictionaryWord[] = data.map((row: any) => ({
      name: row.name,
      usageCount: row.usage_count ?? 0,
    }));

    setDictionaryWords(mapped);
  };

  const saveDictionaryWord = async (userId: string, rawWord: string) => {
    const cleanWord = normalizeDictionaryWord(rawWord);
    if (!cleanWord) return;

    const { data: existingWords } = await supabase
      .from("tags")
      .select("id, name, usage_count")
      .eq("user_id", userId);

    const existing = existingWords?.find(
      (row: any) => String(row.name).toLowerCase() === cleanWord.toLowerCase(),
    );

    if (existing) {
      await supabase
        .from("tags")
        .update({ usage_count: (existing.usage_count ?? 0) + 1 })
        .eq("id", existing.id);
    } else {
      await supabase.from("tags").insert({
        name: cleanWord,
        usage_count: 1,
        user_id: userId,
      });
    }

    await loadDictionary(userId);
  };

  const saveDictionaryWords = async (userId: string, rawWords: string[]) => {
    const uniqueWords = [
      ...new Set(rawWords.map(normalizeDictionaryWord).filter(Boolean)),
    ];
    if (uniqueWords.length === 0) return;

    const { data: existingWords } = await supabase
      .from("tags")
      .select("id, name, usage_count")
      .eq("user_id", userId);

    for (const cleanWord of uniqueWords) {
      const existing = existingWords?.find(
        (row: any) =>
          String(row.name).toLowerCase() === cleanWord.toLowerCase(),
      );

      if (existing) {
        await supabase
          .from("tags")
          .update({ usage_count: (existing.usage_count ?? 0) + 1 })
          .eq("id", existing.id);
      } else {
        await supabase.from("tags").insert({
          name: cleanWord,
          usage_count: 1,
          user_id: userId,
        });
      }
    }

    await loadDictionary(userId);
  };

  const uploadImages = async (
    task: Task,
    taskLogId: number,
  ): Promise<string[]> => {
    if (!user) return [];

    const urls: string[] = [];

    for (const image of task.images) {
      const fileName = `${user.id}/${taskLogId}/${Date.now()}-${image.name}`;

      let fileToUpload = image;
      try {
        fileToUpload = await addPhotoTimestamp(image);
      } catch (error) {
        console.error("Kļūda pievienojot foto laiku:", error);
      }

      const { error: uploadError } = await supabase.storage
        .from("task-images")
        .upload(fileName, fileToUpload, { contentType: fileToUpload.type });

      if (!uploadError) {
        const publicUrl = supabase.storage
          .from("task-images")
          .getPublicUrl(fileName).data.publicUrl;

        urls.push(publicUrl);

        await supabase.from("task_images").insert({
          user_id: user.id,
          task_log_id: taskLogId,
          url: publicUrl,
        });
      }
    }

    return urls;
  };

  const saveTaskToDB = async (task: Task) => {
    if (!user) return;
    if (task.supabaseTaskId || savingTasks[task.id]) return;

    setSavingTasks((prev) => ({ ...prev, [task.id]: true }));

    try {
      const startISO = (
        task.startTime ? new Date(task.startTime) : new Date()
      ).toISOString();
      const endISO =
        task.status === "finished"
          ? (task.endTime ? new Date(task.endTime) : new Date()).toISOString()
          : null;

      if (isTestWorkday) {
        if (!sessionId) return;
        const { data: savedTask, error } = await supabase
          .from("task_logs")
          .insert({
            session_id: sessionId,
            title: task.title.trim(),
            note: task.notes.trim(),
            start_time: startISO,
            end_time: endISO,
            user_id: user.id,
          })
          .select("id")
          .single();
        if (error || !savedTask) throw error || new Error("Testa uzdevumu neizdevās saglabāt.");
        const uploadedImageUrls = await uploadImages(task, savedTask.id);
        setTasks((current) =>
          current.map((item) =>
            item.id === task.id
              ? { ...item, supabaseTaskId: savedTask.id, uploadedImageUrls }
              : item,
          ),
        );
        return;
      }

      updateTask(task.id, { startTime: new Date(startISO), endTime: endISO ? new Date(endISO) : undefined });
      await new Promise((resolve) => setTimeout(resolve, 400));
      await syncOfflineWorkday(user.id);
    } finally {
      setSavingTasks((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }
  };

  const startWorkday = async () => {
    if (!user) return;

    const localId = newOfflineId();
    const startTime = new Date().toISOString();
    const record: OfflineWorkdayRecord = { userId: user.id, localId, startTime, endTime: null, tasks: [], updatedAt: startTime, needsSync: true };
    await saveOfflineWorkday(record);
    setSessionOfflineId(localId);
    setSessionStartTime(startTime);
    setWorkdayState("active");
    if (navigator.onLine) {
      await syncOfflineWorkday(user.id);
      const synced = await getOfflineWorkday(user.id);
      setSessionId(synced?.serverId ?? null);
    }
  };

  const startTestWorkday = async () => {
    if (!user || !isAdmin || !navigator.onLine || testActionPending) {
      if (!navigator.onLine) alert("Testa darbadienu var sākt tikai ar interneta savienojumu.");
      return;
    }

    setTestActionPending(true);
    const { data, error } = await supabase.rpc("start_own_test_workday");
    setTestActionPending(false);
    if (error || !data) {
      alert(`Testa darbadienu neizdevās sākt: ${error?.message || "nezināma kļūda"}`);
      return;
    }

    const workday = Array.isArray(data) ? data[0] : data;
    setSessionId(workday.id);
    setSessionOfflineId(null);
    setSessionStartTime(workday.start_time);
    setIsTestWorkday(true);
    setTasks([]);
    setWorkdayState("active");
  };

  const deleteTestWorkday = async () => {
    if (!user || !sessionId || !isTestWorkday || testActionPending) return;
    if (!navigator.onLine) {
      alert("Testa darbadienu var izdzēst tikai ar interneta savienojumu.");
      return;
    }
    if (!window.confirm("Vai dzēst visu testa darbadienu un tajā izveidotos testa datus?")) return;

    setTestActionPending(true);
    const taskIds = tasks.flatMap((task) => task.supabaseTaskId ? [task.supabaseTaskId] : []);
    if (taskIds.length > 0) {
      const { data: imageRows } = await supabase
        .from("task_images")
        .select("url")
        .in("task_log_id", taskIds);
      const paths = (imageRows || []).flatMap(({ url }) => {
        const marker = "/task-images/";
        const index = url.indexOf(marker);
        if (index < 0) return [];
        const path = decodeURIComponent(url.slice(index + marker.length));
        return taskIds.some((taskId) => path.startsWith(`${user.id}/${taskId}/`))
          ? [path]
          : [];
      });
      if (paths.length > 0) await supabase.storage.from("task-images").remove(paths);
    }

    const { data, error } = await supabase.rpc("delete_own_test_workday", {
      target_session_id: sessionId,
    });
    setTestActionPending(false);
    if (error || data !== true) {
      alert(`Testa darbadienu neizdevās izdzēst: ${error?.message || "nezināma kļūda"}`);
      return;
    }

    setWorkdayState("inactive");
    setIsTestWorkday(false);
    setTasks([]);
    setSessionId(null);
    setSessionOfflineId(null);
    setSessionStartTime(null);
    await loadTodayPlannedTasks(user.id);
  };

  const endWorkday = async () => {
    if (!user) return;

    if (tasks.some((task) => task.status !== "finished" && !task.deleted)) {
      alert("Vispirms pabeidz visus uzdevumus!");
      return;
    }

    if (sessionOfflineId && sessionStartTime) {
      const endTime = new Date().toISOString();
      const previous = await getOfflineWorkday(user.id);
      const visibleIds = new Set(tasks.map((task) => task.offlineId));
      const deletedTasks = (previous?.tasks || []).filter(
        (task) => task.deleted && !visibleIds.has(task.localId),
      );
      await saveOfflineWorkday({
        userId: user.id, localId: sessionOfflineId, serverId: sessionId ?? undefined,
        startTime: sessionStartTime, endTime, updatedAt: endTime, needsSync: true,
        tasks: [...tasks.map((task) => ({ localId: task.offlineId, serverId: task.supabaseTaskId, plannedTaskId: task.plannedTaskId, transportRequestId: task.transportRequestId, title: task.title, notes: task.notes, startTime: (task.startTime || new Date()).toISOString(), endTime: task.endTime?.toISOString() || null, deleted: task.deleted === true, images: task.images, uploadedImageUrls: task.uploadedImageUrls })), ...deletedTasks],
      });
      if (navigator.onLine) await syncOfflineWorkday(user.id);
      setWorkdayState("inactive");
      setTasks([]);
      setSessionId(null);
      setSessionOfflineId(null);
      setSessionStartTime(null);
    }
  };

  const addNewTask = () => {
    const newTask: Task = {
      id: makeLocalId(),
      title: "",
      notes: "",
      tags: [],
      images: [],
      uploadedImageUrls: [],
      status: "starting",
      offlineId: newOfflineId(),
    };

    setTasks((prev) => [...prev, newTask]);
  };

  const startPlannedTask = async (plannedTask: PlannedTask) => {
    if (
      workdayState !== "active" ||
      !sessionId ||
      startingPlannedTaskIds[plannedTask.id]
    ) {
      return;
    }

    setStartingPlannedTaskIds((current) => ({
      ...current,
      [plannedTask.id]: true,
    }));
    try {
      if (!navigator.onLine) {
        const now = new Date();
        setTasks((current) => [
          ...current,
          {
            id: `offline-${plannedTask.id}-${Date.now()}`,
            offlineId: newOfflineId(),
            title: plannedTask.title,
            notes: plannedTask.note,
            tags: [],
            images: [],
            uploadedImageUrls: plannedTask.imageUrls,
            status: "active",
            startTime: now,
            plannedTaskId: plannedTask.id,
            transportRequestId: plannedTask.transport_request_id ?? undefined,
          },
        ]);
        setPlannedTasks((current) => current.filter((item) => item.id !== plannedTask.id));
        return;
      }
      const { error } = await supabase.rpc("start_assigned_planned_task", {
        target_id: plannedTask.id,
        target_session_id: sessionId,
      });
      if (error) {
        alert(
          error.message.includes("already been started")
            ? "Šis uzdevums jau ir sākts."
            : `Uzdevumu neizdevās sākt: ${error.message}`,
        );
        await loadTodayPlannedTasks(user!.id);
        await loadSavedTasks(user!.id, sessionId);
        return;
      }

      setPlannedTasks((current) =>
        current.filter((item) => item.id !== plannedTask.id),
      );
      await loadSavedTasks(user!.id, sessionId);
    } finally {
      setStartingPlannedTaskIds((current) => {
        const next = { ...current };
        delete next[plannedTask.id];
        return next;
      });
    }
  };

  const updateTask = async (id: string, updated: Partial<Task>) => {
    const existing = tasks.find((task) => task.id === id);

    setTasks((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...updated } : task)),
    );

    if (!existing?.supabaseTaskId) return;

    const updates: any = {};

    if (typeof updated.title === "string") updates.title = updated.title.trim();
    if (typeof updated.notes === "string") updates.note = updated.notes.trim();

    if (updated.status === "finished" && updated.endTime) {
      updates.end_time = new Date(updated.endTime).toISOString();
      if (existing.plannedTaskId) {
        await supabase.rpc("update_assigned_planned_task_status", {
          target_id: existing.plannedTaskId,
          target_status: "completed",
          linked_task_log_id: existing.supabaseTaskId,
        });
      }
    }

    if (Object.keys(updates).length > 0) {
      await supabase
        .from("task_logs")
        .update(updates)
        .eq("id", existing.supabaseTaskId);
    }
  };

  const deleteTask = async (id: string) => {
    if (deletingTaskIds.current.has(id)) return;
    const taskToDelete = tasks.find((task) => task.id === id);
    if (!taskToDelete) return;

    const confirmed = window.confirm(
      taskToDelete.plannedTaskId
        ? `Vai tiešām pārvietot uzdevumu “${taskToDelete.title || "Bez nosaukuma"}” uz Miskasti?\n\nTo varēs atjaunot 7 dienu laikā sadaļā “Plānotie uzdevumi”.`
        : `Vai tiešām neatgriezeniski dzēst uzdevumu “${taskToDelete.title || "Bez nosaukuma"}”?`,
    );
    if (!confirmed) return;

    deletingTaskIds.current.add(id);
    setSavingTasks((current) => ({ ...current, [id]: true }));
    setTasks((current) => current.filter((task) => task.id !== id));

    try {
      if (!navigator.onLine || !taskToDelete.supabaseTaskId) {
        const offline = await getOfflineWorkday(user!.id);
        if (offline) {
          const stored = offline.tasks.find((task) => task.localId === taskToDelete.offlineId);
          if (stored) stored.deleted = true;
          await saveOfflineWorkday(offline);
        }
      } else if (taskToDelete.supabaseTaskId) {
        const { data, error } = await supabase.rpc("soft_delete_own_task", {
          target_task_log_id: taskToDelete.supabaseTaskId,
        });
        if (error || data !== true) {
          alert(
            taskToDelete.plannedTaskId
              ? "Uzdevumu neizdevās pārvietot uz Miskasti."
              : "Uzdevumu neizdevās izdzēst.",
          );
          setTasks((current) => {
            if (current.some((task) => task.id === taskToDelete.id)) {
              return current;
            }
            return [...current, taskToDelete].sort((a, b) => {
              const aTime = a.startTime?.getTime() ?? Number.MAX_SAFE_INTEGER;
              const bTime = b.startTime?.getTime() ?? Number.MAX_SAFE_INTEGER;
              return aTime - bTime;
            });
          });
          return;
        }
      }

    } finally {
      deletingTaskIds.current.delete(id);
      setSavingTasks((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  };

  if (loading) {
    return <div className="p-10 text-center">Notiek ielāde...</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="space-y-4 rounded border p-4">
        {isTestWorkday && (
          <div className="rounded-lg border-2 border-amber-500 bg-amber-100 px-4 py-3 text-center font-bold text-amber-950">
            TESTA REŽĪMS — šī darbadiena netiks ieskaitīta darba laikā
          </div>
        )}
        <div className="flex flex-nowrap gap-2">
          <button
            onClick={startWorkday}
            disabled={workdayState === "active"}
            className={`min-w-0 flex-1 rounded px-3 py-2 text-sm text-white ${workdayState === "active" ? "bg-gray-400" : "bg-green-600 hover:bg-green-700"}`}
          >
            Sākt darbadienu
          </button>

          {isAdmin && testModeEnabled && workdayState === "inactive" && (
            <button
              type="button"
              onClick={startTestWorkday}
              disabled={testActionPending}
              aria-label="Sākt testa darbadienu"
              title="Sākt testa darbadienu"
              className="inline-flex shrink-0 items-center justify-center rounded bg-amber-500 p-2 text-amber-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <HatGlassesIcon size={22} />
            </button>
          )}

          {isTestWorkday ? (
            <button
              type="button"
              onClick={deleteTestWorkday}
              disabled={testActionPending}
              className="rounded bg-red-700 px-4 py-2 text-white hover:bg-red-800 disabled:opacity-50"
            >
              {testActionPending ? "Dzēš..." : "Dzēst testa darbadienu"}
            </button>
          ) : (
            <button
              onClick={endWorkday}
              disabled={workdayState === "inactive"}
              className={`min-w-0 flex-1 rounded px-3 py-2 text-sm text-white ${workdayState === "inactive" ? "bg-gray-400" : "bg-red-600 hover:bg-red-700"}`}
            >
              Pabeigt darbadienu
            </button>
          )}
        </div>
      </div>

      {workdayState === "active" && (
        <div className="space-y-6">
          {plannedTasks.length > 0 && (
            <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/40">
              <div>
                <h2 className="font-semibold">Šodien plānotie uzdevumi</h2>
                <p className="text-sm text-zinc-500">
                  Uzdevumi parādīti plānotajā secībā.
                </p>
              </div>
              {plannedTasks.map((plannedTask, index) => (
                <article
                  key={plannedTask.id}
                  className="rounded-lg border border-blue-200 bg-white p-3 dark:border-blue-900 dark:bg-zinc-900"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-blue-600">
                        {index + 1}.
                        {plannedTask.scheduled_time
                          ? ` · ${plannedTask.scheduled_time.slice(0, 5)}`
                          : ""}
                      </p>
                      <h3 className="font-semibold">{plannedTask.title}</h3>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600 dark:text-zinc-300">
                        {plannedTask.note}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => startPlannedTask(plannedTask)}
                        disabled={startingPlannedTaskIds[plannedTask.id] === true}
                        className="rounded-lg bg-green-600 px-3 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-zinc-500"
                      >
                        {startingPlannedTaskIds[plannedTask.id]
                          ? "Sāk..."
                          : "Sākt"}
                      </button>
                      {plannedTask.transport_request_id && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenedRequestId(
                              plannedTask.transport_request_id,
                            )
                          }
                          className="flex items-center justify-center gap-1 rounded-lg border border-violet-300 px-2 py-2 text-xs font-semibold text-violet-700 dark:border-violet-800 dark:text-violet-300"
                        >
                          <ExternalLink size={14} />
                          Pieteikums
                        </button>
                      )}
                    </div>
                  </div>
                  {plannedTask.imageUrls.length > 0 && (
                    <div className="mt-3 flex gap-2 overflow-x-auto">
                      {plannedTask.imageUrls.map((url) => (
                        <Image
                          key={url}
                          src={url}
                          alt=""
                          width={56}
                          height={56}
                          unoptimized
                          className="h-14 w-14 shrink-0 rounded object-cover"
                        />
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </section>
          )}

          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              user={user}
              sessionId={sessionId}
              updateTask={updateTask}
              deleteTask={deleteTask}
              dictionaryWords={dictionaryWords}
              onAddDictionaryWord={async (word) => {
                if (!user) return;
                await saveDictionaryWord(user.id, word);
              }}
              onSaveDictionaryWords={async (words) => {
                if (!user) return;
                await saveDictionaryWords(user.id, words);
              }}
              setSavingTasks={setSavingTasks}
              savingTasks={savingTasks}
            />
          ))}
          <UnifiedTransportRequestForm
            mode="readonly"
            requestId={openedRequestId}
            onClose={() => setOpenedRequestId(null)}
          />

          {(() => {
            const last = tasks[tasks.length - 1];

            const canAdd =
              tasks.length === 0 ||
              (last &&
                (last.status === "active" || last.status === "finished") &&
                last.title.trim().length > 0 &&
                last.notes.trim().length > 0);

            return canAdd ? (
              <div>
                <button
                  onClick={addNewTask}
                  className="rounded bg-green-600 px-4 py-2 text-white"
                >
                  Sākt uzdevumu
                </button>
              </div>
            ) : null;
          })()}
        </div>
      )}
    </div>
  );
}
