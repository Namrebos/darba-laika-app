"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import imageCompression from "browser-image-compression";
import {
  CirclePlay,
  Clock3,
  ExternalLink,
  FileText,
  OctagonX,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { MdAddAPhoto, MdMic, MdMicOff } from "react-icons/md";
import { FaTimeline } from "react-icons/fa6";
import { RxLapTimer } from "react-icons/rx";
import { supabase } from "@/lib/supabaseClient";
import {
  getSpeechRecognitionConstructor,
  type SpeechRecognitionInstance,
} from "@/lib/speechRecognition";
import ImageGalleryModal from "@/app/components/ImageGalleryModal";
import TaskPreviewCard from "@/app/components/TaskPreviewCard";
import TaskDetailsCard from "@/app/components/TaskDetailsCard";
import TaskNavigationButton from "@/app/components/TaskNavigationButton";
import { addPhotoTimestamp } from "@/lib/addPhotoTimestamp";
import UnifiedTransportRequestForm from "@/app/components/UnifiedTransportRequestForm";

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
  transportRequestId?: number;
};

type TimerEntry = {
  id: string;
  label: string;
  startedAt: Date;
  endedAt: Date;
  durationSeconds: number;
};

type TimelineEntry = {
  id: string;
  label: string;
  createdAt: Date;
};

type DictionaryWord = {
  name: string;
  usageCount: number;
};

type Props = {
  task: Task;
  user: User | null;
  sessionId: number | null;
  updateTask: (id: string, updated: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  dictionaryWords: DictionaryWord[];
  onAddDictionaryWord: (word: string) => Promise<void>;
  onSaveDictionaryWords: (words: string[]) => Promise<void>;
  setSavingTasks: (
    s: (prev: Record<string, boolean>) => Record<string, boolean>,
  ) => void;
  savingTasks: Record<string, boolean>;
};

type ActiveField = "title" | "notes" | "timer" | null;
type TrackingTab = "timeline" | "timer";

type CaretPosition = {
  top: number;
  left: number;
  lineHeight: number;
  fieldWidth: number;
};

const CARET_STYLE_PROPERTIES = [
  "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize",
  "fontFamily", "lineHeight", "letterSpacing", "textAlign", "textTransform",
  "textIndent", "textDecoration", "wordSpacing", "tabSize",
] as const;

function getCaretPosition(
  element: HTMLInputElement | HTMLTextAreaElement,
): CaretPosition {
  const computedStyle = window.getComputedStyle(element);
  const mirror = document.createElement("div");

  CARET_STYLE_PROPERTIES.forEach((property) => {
    mirror.style.setProperty(
      property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
      computedStyle[property],
    );
  });

  mirror.style.position = "fixed";
  mirror.style.top = "0";
  mirror.style.left = "0";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.overflow = "hidden";
  mirror.style.whiteSpace =
    element instanceof HTMLInputElement ? "pre" : "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.textContent = element.value.slice(
    0,
    element.selectionStart ?? element.value.length,
  );

  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  mirror.scrollTop = element.scrollTop;
  mirror.scrollLeft = element.scrollLeft;

  const mirrorRect = mirror.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  const parsedLineHeight = Number.parseFloat(computedStyle.lineHeight);
  const lineHeight = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : Number.parseFloat(computedStyle.fontSize) * 1.2;

  mirror.remove();

  return {
    top: markerRect.top - mirrorRect.top,
    left: markerRect.left - mirrorRect.left,
    lineHeight,
    fieldWidth: element.clientWidth,
  };
}

export default function TaskCard({
  task,
  user,
  sessionId,
  updateTask,
  deleteTask,
  dictionaryWords,
  onAddDictionaryWord,
  onSaveDictionaryWords,
  setSavingTasks,
  savingTasks,
}: Props) {
  const isSaving = savingTasks[task.id] === true;
  const dictionaryNames = useMemo(
    () => dictionaryWords.map((word) => word.name),
    [dictionaryWords],
  );

  const [selectedImages, setSelectedImages] = useState<string[] | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [localPreviewUrls, setLocalPreviewUrls] = useState<string[]>([]);

  const [timerLabel, setTimerLabel] = useState("");
  const [activeTimerStartedAt, setActiveTimerStartedAt] = useState<Date | null>(
    null,
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerEntries, setTimerEntries] = useState<TimerEntry[]>([]);
  const [timelineLabel, setTimelineLabel] = useState("");
  const [timelineEntries, setTimelineEntries] = useState<TimelineEntry[]>([]);
  const [isSavingTimeline, setIsSavingTimeline] = useState(false);
  const [activeTrackingTab, setActiveTrackingTab] =
    useState<TrackingTab>("timeline");

  const [requestOpen, setRequestOpen] = useState(false);
  const [activeField, setActiveField] = useState<ActiveField>(null);
  const [titleCursor, setTitleCursor] = useState(0);
  const [notesCursor, setNotesCursor] = useState(0);
  const [timerCursor, setTimerCursor] = useState(0);
  const [caretPosition, setCaretPosition] = useState<CaretPosition | null>(null);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [isListeningToNotes, setIsListeningToNotes] = useState(false);
  const [speechMessage, setSpeechMessage] = useState("Sākt balss ievadi");

  const titleRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);
  const timerRef = useRef<HTMLInputElement | null>(null);
  const isUploadingImagesRef = useRef(false);
  const caretAnimationFrameRef = useRef<number | null>(null);
  const speechRecognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechNotesRef = useRef("");

  const isTimerRunning = activeTimerStartedAt !== null;

  const updateCaretPosition = (
    element: HTMLInputElement | HTMLTextAreaElement,
  ) => {
    if (caretAnimationFrameRef.current !== null) {
      cancelAnimationFrame(caretAnimationFrameRef.current);
    }

    caretAnimationFrameRef.current = requestAnimationFrame(() => {
      if (document.activeElement === element) {
        setCaretPosition(getCaretPosition(element));
      }
      caretAnimationFrameRef.current = null;
    });
  };

  useEffect(() => {
    return () => {
      if (caretAnimationFrameRef.current !== null) {
        cancelAnimationFrame(caretAnimationFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionConstructor()));

    return () => {
      speechRecognitionRef.current?.abort();
      speechRecognitionRef.current = null;
    };
  }, []);

  const toggleNotesSpeechInput = () => {
    if (isListeningToNotes) {
      speechRecognitionRef.current?.stop();
      return;
    }

    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) return;

    const recognition = new Recognition();
    recognition.lang = "lv-LV";
    recognition.continuous = true;
    recognition.interimResults = false;
    speechNotesRef.current = task.notes;

    recognition.onstart = () => {
      setIsListeningToNotes(true);
      setSpeechMessage("Apturēt balss ievadi");
    };

    recognition.onresult = (event) => {
      let finalText = "";

      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      ) {
        if (event.results[index].isFinal) {
          finalText += event.results[index][0].transcript;
        }
      }

      const cleanText = finalText.trim();
      if (!cleanText) return;

      const nextNotes = `${speechNotesRef.current}${
        speechNotesRef.current.trim() ? " " : ""
      }${cleanText}`;
      speechNotesRef.current = nextNotes;
      updateTask(task.id, { notes: nextNotes });
    };

    recognition.onerror = (event) => {
      const messages: Record<string, string> = {
        "not-allowed": "Nav dota mikrofona atļauja",
        "no-speech": "Runa netika sadzirdēta",
        network: "Balss atpazīšanai nav tīkla savienojuma",
        "audio-capture": "Mikrofons nav pieejams",
      };
      setSpeechMessage(messages[event.error] || "Balss ievades kļūda");
    };

    recognition.onend = () => {
      setIsListeningToNotes(false);
      setSpeechMessage("Sākt balss ievadi");
      speechRecognitionRef.current = null;
    };

    speechRecognitionRef.current = recognition;

    try {
      recognition.start();
    } catch (error) {
      console.error("Balss ievades palaišanas kļūda:", error);
      setSpeechMessage("Neizdevās sākt balss ievadi");
    }
  };

  useEffect(() => {
    const urls = task.images.map((file) => URL.createObjectURL(file));
    setLocalPreviewUrls(urls);

    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [task.images]);

  useEffect(() => {
    if (!activeTimerStartedAt) {
      setElapsedSeconds(0);
      return;
    }

    const updateElapsed = () => {
      const diffSeconds = Math.max(
        0,
        Math.floor((Date.now() - activeTimerStartedAt.getTime()) / 1000),
      );
      setElapsedSeconds(diffSeconds);
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);

    return () => clearInterval(interval);
  }, [activeTimerStartedAt]);

  const loadTaskTimers = useCallback(async () => {
    if (!task.supabaseTaskId) return;

    const { data, error } = await supabase
      .from("task_timers")
      .select("*")
      .eq("task_log_id", task.supabaseTaskId)
      .order("started_at", { ascending: true });

    if (error) {
      console.error("Kļūda ielādējot taimerus:", error.message);
      return;
    }

    if (!data) return;

    const finishedEntries: TimerEntry[] = data
      .filter((row: any) => row.ended_at && row.duration_seconds !== null)
      .map((row: any) => ({
        id: String(row.id),
        label: row.label,
        startedAt: new Date(row.started_at),
        endedAt: new Date(row.ended_at),
        durationSeconds: row.duration_seconds,
      }));

    setTimerEntries(finishedEntries);

    const activeEntry = data.find((row: any) => row.ended_at === null);

    if (activeEntry) {
      setTimerLabel(activeEntry.label);
      setActiveTimerStartedAt(new Date(activeEntry.started_at));
    } else {
      setTimerLabel("");
      setActiveTimerStartedAt(null);
      setElapsedSeconds(0);
    }
  }, [task.supabaseTaskId]);

  useEffect(() => {
    loadTaskTimers();
  }, [loadTaskTimers]);

  const loadTimelineEntries = useCallback(async () => {
    if (!task.supabaseTaskId) return;

    const { data, error } = await supabase
      .from("task_timeline_events")
      .select("id, label, created_at")
      .eq("task_log_id", task.supabaseTaskId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Timeline ielādes kļūda:", error.message);
      return;
    }

    setTimelineEntries(
      (data || []).map((row: any) => ({
        id: String(row.id),
        label: row.label,
        createdAt: new Date(row.created_at),
      })),
    );
  }, [task.supabaseTaskId]);

  useEffect(() => {
    loadTimelineEntries();
  }, [loadTimelineEntries]);

  useEffect(() => {
    const uploadImages = async () => {
      if (!user || !task.supabaseTaskId || !sessionId) return;
      if (task.images.length === 0) return;
      if (isUploadingImagesRef.current) return;

      isUploadingImagesRef.current = true;

      const pendingImages = [...task.images];
      const uploadedUrls: string[] = [];
      const successfulImages = new Set<File>();

      for (const image of pendingImages) {
        const basePath = `${user.id}/${task.supabaseTaskId}`;

        const safeFileName = image.name.replace(/\s+/g, "-");
        const uniqueName =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? `${Date.now()}-${crypto.randomUUID()}-${safeFileName}`
            : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${safeFileName}`;

        const filePath = `${basePath}/${uniqueName}`;

        let fileToUpload: File = image;

        try {
          fileToUpload = await imageCompression(image, {
            maxSizeMB: 1.5,
            maxWidthOrHeight: 1600,
            initialQuality: 0.9,
            useWebWorker: true,
          });
          fileToUpload = await addPhotoTimestamp(fileToUpload);
        } catch (compressionError) {
          console.error("Kļūda apstrādājot attēlu:", compressionError);
        }

        const { error: uploadError } = await supabase.storage
          .from("task-images")
          .upload(filePath, fileToUpload, {
            contentType: fileToUpload.type,
            upsert: false,
          });

        if (uploadError) {
          console.error("Kļūda augšupielādējot attēlu:", uploadError.message);
          continue;
        }

        const { data: publicUrlData } = supabase.storage
          .from("task-images")
          .getPublicUrl(filePath);

        const publicUrl = publicUrlData?.publicUrl;

        if (!publicUrl) {
          console.error("Neizdevās iegūt public URL attēlam.");
          continue;
        }

        const { error: dbError } = await supabase.from("task_images").insert({
          task_log_id: task.supabaseTaskId,
          user_id: user.id,
          url: publicUrl,
        });

        if (dbError) {
          console.error("Kļūda saglabājot attēlu DB:", dbError.message);
          continue;
        }

        uploadedUrls.push(publicUrl);
        successfulImages.add(image);
      }

      const remainingImages = pendingImages.filter(
        (image) => !successfulImages.has(image),
      );

      updateTask(task.id, {
        uploadedImageUrls: [...task.uploadedImageUrls, ...uploadedUrls],
        images: remainingImages,
      });

      isUploadingImagesRef.current = false;
    };

    uploadImages();
  }, [
    task.images,
    task.supabaseTaskId,
    task.uploadedImageUrls,
    task.id,
    sessionId,
    updateTask,
    user,
  ]);

  const closeImageModal = () => {
    setSelectedImages(null);
    setSelectedIndex(0);
  };

  const allGalleryImages = useMemo(() => {
    return [...localPreviewUrls, ...task.uploadedImageUrls];
  }, [localPreviewUrls, task.uploadedImageUrls]);

  const openGallery = (index: number) => {
    if (allGalleryImages.length === 0) return;
    setSelectedImages(allGalleryImages);
    setSelectedIndex(index);
  };

  const formatRunningTimer = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  };

  const formatSavedTimer = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  };

  const sortedTimerEntries = useMemo(() => {
    return [...timerEntries].sort(
      (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
    );
  }, [timerEntries]);

  const buildTimeRangeText = () => {
    const start = task.startTime ? new Date(task.startTime) : null;
    const end = task.endTime ? new Date(task.endTime) : null;

    if (!start || !end) return "Nav pilna laika informācija";

    const duration = Math.floor((end.getTime() - start.getTime()) / 60000);
    const hours = Math.floor(duration / 60);
    const minutes = duration % 60;
    const durationText = `${hours}h ${minutes}min`;

    return `${start.toLocaleTimeString("lv-LV", {
      hour: "2-digit",
      minute: "2-digit",
    })}-${end.toLocaleTimeString("lv-LV", {
      hour: "2-digit",
      minute: "2-digit",
    })} (${durationText})`;
  };

  const buildTimerItems = () =>
    sortedTimerEntries.map((entry) => ({
      id: entry.id,
      label: entry.label,
      durationText: formatSavedTimer(entry.durationSeconds),
    }));

  const getActiveValue = () => {
    if (activeField === "title") return task.title;
    if (activeField === "notes") return task.notes;
    if (activeField === "timer") return timerLabel;
    return "";
  };

  const getActiveCursor = () => {
    if (activeField === "title") return titleCursor;
    if (activeField === "notes") return notesCursor;
    if (activeField === "timer") return timerCursor;
    return 0;
  };

  const getCurrentWordPrefix = (value: string, cursor: number) => {
    const safeCursor = Math.max(0, Math.min(cursor, value.length));
    const before = value.slice(0, safeCursor);
    const match = before.match(/(^|\s)([^\s]+)$/);
    return match?.[2] ?? "";
  };

  const currentPrefix = useMemo(() => {
    if (!activeField) return "";
    return getCurrentWordPrefix(getActiveValue(), getActiveCursor());
  }, [
    activeField,
    titleCursor,
    notesCursor,
    timerCursor,
    task.title,
    task.notes,
    timerLabel,
  ]);

  const suggestions = useMemo(() => {
    const prefix = currentPrefix.trim().toLowerCase();

    if (!prefix) return [];

    return dictionaryNames
      .filter((word) => word.toLowerCase().startsWith(prefix))
      .filter((word) => word.toLowerCase() !== prefix)
      .slice(0, 6);
  }, [dictionaryNames, currentPrefix]);

  const replaceWordAtCursor = (
    value: string,
    cursor: number,
    selectedWord: string,
  ) => {
    const safeCursor = Math.max(0, Math.min(cursor, value.length));

    let start = safeCursor;
    while (start > 0 && !/\s/.test(value[start - 1])) {
      start -= 1;
    }

    let end = safeCursor;
    while (end < value.length && !/\s/.test(value[end])) {
      end += 1;
    }

    const before = value.slice(0, start);
    const after = value.slice(end);
    const needsSpaceAfter = after.length === 0 || !after.startsWith(" ");
    const nextValue = `${before}${selectedWord}${needsSpaceAfter ? " " : ""}${after}`;
    const nextCursor =
      before.length + selectedWord.length + (needsSpaceAfter ? 1 : 0);

    return { nextValue, nextCursor };
  };

  const focusFieldAfterInsert = (field: ActiveField, nextCursor: number) => {
    requestAnimationFrame(() => {
      if (field === "title" && titleRef.current) {
        titleRef.current.focus();
        titleRef.current.setSelectionRange(nextCursor, nextCursor);
        setTitleCursor(nextCursor);
      }

      if (field === "notes" && notesRef.current) {
        notesRef.current.focus();
        notesRef.current.setSelectionRange(nextCursor, nextCursor);
        setNotesCursor(nextCursor);
      }

      if (field === "timer" && timerRef.current) {
        timerRef.current.focus();
        timerRef.current.setSelectionRange(nextCursor, nextCursor);
        setTimerCursor(nextCursor);
      }
    });
  };

  const applySuggestion = async (selectedWord: string) => {
    if (!activeField) return;

    const insertionText = selectedWord.replace(/_/g, " ");

    if (activeField === "title") {
      const { nextValue, nextCursor } = replaceWordAtCursor(
        task.title,
        titleCursor,
        insertionText,
      );
      updateTask(task.id, { title: nextValue });
      focusFieldAfterInsert("title", nextCursor);
    }

    if (activeField === "notes") {
      const { nextValue, nextCursor } = replaceWordAtCursor(
        task.notes,
        notesCursor,
        insertionText,
      );
      updateTask(task.id, { notes: nextValue });
      focusFieldAfterInsert("notes", nextCursor);
    }

    if (activeField === "timer") {
      const { nextValue, nextCursor } = replaceWordAtCursor(
        timerLabel,
        timerCursor,
        insertionText,
      );
      setTimerLabel(nextValue);
      focusFieldAfterInsert("timer", nextCursor);
    }

    if (user) {
      await onAddDictionaryWord(selectedWord);
    }
  };

  const extractHashtagWords = (...texts: string[]) => {
    const matches = texts.flatMap(
      (text) => text.match(/#([A-Za-zĀ-ž0-9_-]+)/g) || [],
    );

    return [
      ...new Set(matches.map((item) => item.slice(1).trim()).filter(Boolean)),
    ];
  };

  const handleStartTimer = async () => {
    const cleanLabel = timerLabel.trim();

    if (!cleanLabel) {
      alert("Lūdzu ievadi taimera nosaukumu!");
      return;
    }

    if (!task.supabaseTaskId) {
      alert(
        "Vispirms aizpildi uzdevuma nosaukumu un piezīmes, lai uzdevums tiktu saglabāts.",
      );
      return;
    }

    if (isTimerRunning) return;

    const now = new Date();

    const { error } = await supabase.from("task_timers").insert({
      task_log_id: task.supabaseTaskId,
      label: cleanLabel,
      started_at: now.toISOString(),
    });

    if (error) {
      console.error("Timer start error:", error.message);
      return;
    }

    setActiveTimerStartedAt(now);
    setElapsedSeconds(0);
  };

  const handleStopTimer = async () => {
    if (!activeTimerStartedAt || !task.supabaseTaskId) return;

    const endedAt = new Date();
    const durationSeconds = Math.max(
      0,
      Math.floor((endedAt.getTime() - activeTimerStartedAt.getTime()) / 1000),
    );

    const currentStartedAt = activeTimerStartedAt;
    const currentLabel = timerLabel;

    setActiveTimerStartedAt(null);
    setElapsedSeconds(0);
    setTimerLabel("");

    const { error } = await supabase
      .from("task_timers")
      .update({
        ended_at: endedAt.toISOString(),
        duration_seconds: durationSeconds,
      })
      .eq("task_log_id", task.supabaseTaskId)
      .is("ended_at", null);

    if (error) {
      console.error("Timer stop error:", error.message);
      setActiveTimerStartedAt(currentStartedAt);
      setTimerLabel(currentLabel);
      setElapsedSeconds(
        Math.max(
          0,
          Math.floor((Date.now() - currentStartedAt.getTime()) / 1000),
        ),
      );
      return;
    }

    await loadTaskTimers();
  };

  const handleDeleteTimer = async (timerId: string) => {
    const timerToDelete = timerEntries.find((entry) => entry.id === timerId);
    if (!timerToDelete) return;

    setTimerEntries((prev) => prev.filter((entry) => entry.id !== timerId));

    const { error } = await supabase
      .from("task_timers")
      .delete()
      .eq("id", timerId);

    if (error) {
      console.error("Timer delete error:", error.message);
      setTimerEntries((prev) =>
        [...prev, timerToDelete].sort(
          (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
        ),
      );
    }
  };

  const handleAddTimelineEntry = async () => {
    const cleanLabel = timelineLabel.trim();
    if (!cleanLabel || !task.supabaseTaskId || !user || isSavingTimeline) return;

    setIsSavingTimeline(true);
    const createdAt = new Date();
    const { data, error } = await supabase
      .from("task_timeline_events")
      .insert({
        task_log_id: task.supabaseTaskId,
        user_id: user.id,
        label: cleanLabel,
        created_at: createdAt.toISOString(),
      })
      .select("id, label, created_at")
      .single();

    setIsSavingTimeline(false);
    if (error) {
      console.error("Timeline punkta saglabāšanas kļūda:", error.message);
      alert("Neizdevās saglabāt Timeline punktu.");
      return;
    }

    setTimelineEntries((prev) => [
      ...prev,
      { id: String(data.id), label: data.label, createdAt: new Date(data.created_at) },
    ]);
    setTimelineLabel("");
  };

  const handleEditTimelineEntry = async (entry: TimelineEntry) => {
    const nextLabel = window.prompt("Timeline punkta nosaukums", entry.label)?.trim();
    if (!nextLabel || nextLabel === entry.label) return;

    const { error } = await supabase
      .from("task_timeline_events")
      .update({ label: nextLabel })
      .eq("id", entry.id);

    if (error) {
      console.error("Timeline punkta labošanas kļūda:", error.message);
      return;
    }

    setTimelineEntries((prev) =>
      prev.map((item) => item.id === entry.id ? { ...item, label: nextLabel } : item),
    );
  };

  const handleDeleteTimelineEntry = async (entry: TimelineEntry) => {
    const previous = timelineEntries;
    setTimelineEntries((prev) => prev.filter((item) => item.id !== entry.id));

    const { error } = await supabase
      .from("task_timeline_events")
      .delete()
      .eq("id", entry.id);

    if (error) {
      console.error("Timeline punkta dzēšanas kļūda:", error.message);
      setTimelineEntries(previous);
    }
  };

  const handleRemoveUploadedImage = async (urlToDelete: string) => {
    if (!user || !task.supabaseTaskId || !sessionId) return;

    const fileName = urlToDelete.split("/").pop()?.split("?")[0];

    if (fileName) {
      const storagePath = `${user.id}/${task.supabaseTaskId}/${fileName}`;

      const { error: storageError } = await supabase.storage
        .from("task-images")
        .remove([storagePath]);

      if (storageError) {
        console.error("Kļūda dzēšot attēlu no storage:", storageError.message);
      }
    }

    const { error: dbError } = await supabase
      .from("task_images")
      .delete()
      .eq("task_log_id", task.supabaseTaskId)
      .eq("url", urlToDelete);

    if (dbError) {
      console.error("Kļūda dzēšot attēlu no DB:", dbError.message);
    }

    const updated = task.uploadedImageUrls.filter((url) => url !== urlToDelete);
    updateTask(task.id, { uploadedImageUrls: updated });
  };

  const handleSelectedImages = (files: FileList | null) => {
    if (!files) return;

    const newFiles = Array.from(files);
    const total = task.images.length + task.uploadedImageUrls.length;
    const available = 5 - total;

    if (available <= 0) {
      alert("Maksimālais attēlu skaits ir 5!");
      return;
    }

    const allowed = newFiles.slice(0, available);
    if (allowed.length < newFiles.length) {
      alert(`Var pievienot tikai vēl ${available} attēlu(s)!`);
    }

    updateTask(task.id, { images: [...task.images, ...allowed] });
  };

  const handleFinish = async () => {
    const titleFilled = task.title.trim().length > 0;
    const notesFilled = task.notes.trim().length > 0;

    if (!titleFilled && !notesFilled) {
      const shouldDelete = window.confirm(
        "Uzdevums netiks saglabāts.\n\nVai dzēst šo uzdevumu?",
      );
      if (shouldDelete) deleteTask(task.id);
      return;
    }

    if (!titleFilled || !notesFilled) {
      alert("Lūdzu aizpildi gan uzdevuma nosaukumu, gan piezīmes!");
      return;
    }

    if (isTimerRunning) {
      alert("Vispirms apturi aktīvo taimeri!");
      return;
    }

    setSavingTasks((prev) => ({ ...prev, [task.id]: true }));

    try {
      const endTime = new Date();
      updateTask(task.id, { status: "finished", endTime });

      if (user) {
        const timerLabels = timerEntries.map((timer) => timer.label);
        const timelineLabels = timelineEntries.map((entry) => entry.label);
        const hashtagWords = extractHashtagWords(
          task.title,
          task.notes,
          ...timerLabels,
          ...timelineLabels,
        );

        if (hashtagWords.length > 0) {
          await onSaveDictionaryWords(hashtagWords);
        }
      }
    } finally {
      setSavingTasks((prev) => ({ ...prev, [task.id]: false }));
    }
  };

  const renderSuggestions = () => {
    if (suggestions.length === 0 || !activeField || !caretPosition) return null;

    const dropdownWidth = Math.min(256, caretPosition.fieldWidth);
    const left = Math.min(
      Math.max(0, caretPosition.left),
      Math.max(0, caretPosition.fieldWidth - dropdownWidth),
    );

    return (
      <div
        style={{
          top: caretPosition.top + caretPosition.lineHeight + 4,
          left,
          width: dropdownWidth,
        }}
        className="absolute z-[90] max-h-48 overflow-y-auto rounded border bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
      >
        {suggestions.map((word) => (
          <button
            key={word}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applySuggestion(word)}
            className="block w-full px-3 py-2 text-left text-sm text-black hover:bg-cyan-50 dark:text-white dark:hover:bg-zinc-800"
          >
            {word.replace(/_/g, " ")}
          </button>
        ))}
      </div>
    );
  };

  const renderGhostSuggestion = (field: Exclude<ActiveField, null>) => {
    if (
      activeField !== field ||
      !caretPosition ||
      suggestions.length === 0 ||
      !currentPrefix
    ) {
      return null;
    }

    const suggestionText = suggestions[0].replace(/_/g, " ");
    if (!suggestionText.toLowerCase().startsWith(currentPrefix.toLowerCase())) {
      return null;
    }

    const suffix = suggestionText.slice(currentPrefix.length);
    if (!suffix) return null;

    return (
      <button
        type="button"
        aria-label={`Ievietot ieteikumu “${suggestionText}”`}
        title="Pieskaries, lai ievietotu ieteikumu"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => void applySuggestion(suggestions[0])}
        style={{
          top: caretPosition.top,
          left: caretPosition.left,
          lineHeight: `${caretPosition.lineHeight}px`,
          maxWidth: `calc(100% - ${caretPosition.left}px)`,
        }}
        className="absolute z-10 cursor-pointer overflow-hidden whitespace-pre border-0 bg-transparent p-0 text-gray-400 hover:underline dark:text-gray-500"
      >
        {suffix}
      </button>
    );
  };

  const handleSuggestionKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    if (event.key !== "Tab" || suggestions.length === 0) return;
    event.preventDefault();
    void applySuggestion(suggestions[0]);
  };

  if (task.status === "starting") {
    return (
      <button
        onClick={() =>
          updateTask(task.id, { status: "active", startTime: new Date() })
        }
        className="rounded bg-green-600 px-4 py-2 text-white"
      >
        Sākt uzdevumu
      </button>
    );
  }

  const renderTimerBlock = (readonly: boolean) => (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-3">
        {!readonly && (
          <button
            type="button"
            onClick={isTimerRunning ? handleStopTimer : handleStartTimer}
            disabled={!task.supabaseTaskId}
            className={`flex h-9 w-9 min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full text-white touch-manipulation ${
              isTimerRunning
                ? "bg-red-600 hover:bg-red-700"
                : "bg-green-500 hover:bg-green-600"
            } ${!task.supabaseTaskId ? "cursor-not-allowed opacity-40" : ""}`}
            title={
              !task.supabaseTaskId
                ? "Vispirms aizpildi nosaukumu un piezīmes"
                : ""
            }
          >
            {isTimerRunning ? <OctagonX size={17} /> : <CirclePlay size={17} />}
          </button>
        )}

        <div className="min-w-0">
          <div className="font-mono text-xl font-semibold text-black dark:text-white">
            {formatRunningTimer(elapsedSeconds)}
          </div>
          {isTimerRunning && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Aktīvs taimeris: {timerLabel}
            </p>
          )}
        </div>
      </div>

      {!readonly && (
        <div className="relative">
          <input
            ref={timerRef}
            type="text"
            placeholder="Taimera nosaukums"
            value={timerLabel}
            onChange={(e) => {
              setTimerLabel(e.target.value);
              setTimerCursor(e.target.selectionStart ?? e.target.value.length);
              updateCaretPosition(e.target);
            }}
            onFocus={(e) => {
              setActiveField("timer");
              setCaretPosition(null);
              setTimerCursor(e.target.selectionStart ?? e.target.value.length);
              updateCaretPosition(e.target);
            }}
            onClick={(e) => {
              setTimerCursor(e.currentTarget.selectionStart ?? 0);
              updateCaretPosition(e.currentTarget);
            }}
            onKeyUp={(e) => {
              setTimerCursor(e.currentTarget.selectionStart ?? 0);
              updateCaretPosition(e.currentTarget);
            }}
            onKeyDown={handleSuggestionKeyDown}
            onScroll={(e) => updateCaretPosition(e.currentTarget)}
            readOnly={isTimerRunning}
            className="w-full rounded border p-2 bg-white text-black dark:bg-zinc-800 dark:text-white"
          />
          {renderGhostSuggestion("timer")}
          {activeField === "timer" && renderSuggestions()}
        </div>
      )}

      {sortedTimerEntries.length > 0 && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 text-sm text-gray-800 dark:text-gray-200">
          <div className="font-semibold">Taimeri</div>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pl-1 pr-1">
            {sortedTimerEntries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-base leading-none">○</span>
                  <span className="font-mono">
                    {formatSavedTimer(entry.durationSeconds)}
                  </span>
                  <span className="truncate text-gray-500 dark:text-gray-400">
                    {entry.label}
                  </span>
                </div>

                {!readonly && (
                  <button
                    type="button"
                    onClick={() => handleDeleteTimer(entry.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-gray-200 text-black hover:bg-gray-300 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600"
                    title="Dzēst taimeri"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const formatTimelineGap = (from: Date, to: Date) => {
    const totalSeconds = Math.max(0, Math.floor((to.getTime() - from.getTime()) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}h ${minutes}min`;
    if (minutes > 0) return `${minutes}min ${seconds}s`;
    return `${seconds}s`;
  };

  const buildTimelineItems = () => {
    const points = [
      ...(task.startTime
        ? [{ id: "task-start", label: "Uzdevums sākts", createdAt: new Date(task.startTime) }]
        : []),
      ...timelineEntries,
      ...(task.endTime
        ? [{ id: "task-end", label: "Uzdevums pabeigts", createdAt: new Date(task.endTime) }]
        : []),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    return points.map((point, index) => ({
      id: point.id,
      label: point.label,
      timeText: point.createdAt.toLocaleTimeString("lv-LV", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      durationFromPrevious:
        index > 0
          ? formatTimelineGap(points[index - 1].createdAt, point.createdAt)
          : undefined,
    }));
  };

  const handleOpenTaskDetails = async () => {
    await Promise.all([loadTaskTimers(), loadTimelineEntries()]);
    updateTask(task.id, { status: "review" });
  };

  const renderTimelineBlock = (readonly: boolean) => {
    const start = task.startTime ? new Date(task.startTime) : null;
    const points = [
      ...(start ? [{ id: "task-start", label: "Uzdevums sākts", createdAt: start, fixed: true }] : []),
      ...timelineEntries.map((entry) => ({ ...entry, fixed: false })),
      ...(task.endTime ? [{ id: "task-end", label: "Uzdevums pabeigts", createdAt: new Date(task.endTime), fixed: true }] : []),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="flex items-center gap-2 font-semibold text-gray-800 dark:text-gray-200">
          <Clock3 size={17} />
          Timeline
        </div>

        {!readonly && (
          <div className="flex gap-2">
            <input
              type="text"
              value={timelineLabel}
              maxLength={120}
              placeholder="Jauna punkta nosaukums"
              onChange={(e) => setTimelineLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTimelineEntry();
                }
              }}
              disabled={!task.supabaseTaskId || isSavingTimeline}
              className="min-w-0 flex-1 rounded border bg-white p-2 text-black dark:bg-zinc-800 dark:text-white"
            />
            <button
              type="button"
              onClick={handleAddTimelineEntry}
              disabled={!timelineLabel.trim() || !task.supabaseTaskId || isSavingTimeline}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-cyan-600 text-white hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-40"
              title="Pievienot Timeline punktu"
            >
              <Plus size={19} />
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto pl-1 pr-1">
          {points.map((point, index) => {
            const previous = points[index - 1];
            return (
              <div key={point.id}>
                {previous && (
                  <div className="ml-[6px] border-l-2 border-zinc-300 py-2 pl-5 text-xs text-gray-500 dark:border-zinc-600 dark:text-gray-400">
                    {formatTimelineGap(previous.createdAt, point.createdAt)}
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-cyan-600 bg-white dark:bg-zinc-900" />
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm text-gray-800 dark:text-gray-200">{point.label}</div>
                    <div className="text-xs font-mono text-gray-500 dark:text-gray-400">
                      {point.createdAt.toLocaleTimeString("lv-LV", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </div>
                  </div>
                  {!readonly && !point.fixed && (
                    <div className="flex shrink-0 gap-1">
                      <button type="button" onClick={() => handleEditTimelineEntry(point)} className="flex h-8 w-8 items-center justify-center rounded bg-gray-200 hover:bg-gray-300 dark:bg-zinc-700 dark:hover:bg-zinc-600" title="Labot punktu"><Pencil size={14} /></button>
                      <button type="button" onClick={() => handleDeleteTimelineEntry(point)} className="flex h-8 w-8 items-center justify-center rounded bg-gray-200 hover:bg-gray-300 dark:bg-zinc-700 dark:hover:bg-zinc-600" title="Dzēst punktu"><Trash2 size={14} /></button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderTrackingTabs = (readonly: boolean) => {
    const totalTimelinePoints =
      (task.startTime ? 1 : 0) +
      timelineEntries.length +
      (task.endTime ? 1 : 0);
    const visibleTimelinePoints = Math.max(
      1,
      Math.min(3, totalTimelinePoints),
    );
    const visibleTimerEntries = Math.min(3, sortedTimerEntries.length);
    const timelinePanelHeight = readonly
      ? 74 + (visibleTimelinePoints - 1) * 66
      : 124 + (visibleTimelinePoints - 1) * 66;
    const timerPanelHeight = readonly
      ? Math.max(42, 28 + visibleTimerEntries * 34)
      : 98 + visibleTimerEntries * 40;
    const panelHeight =
      activeTrackingTab === "timeline"
        ? timelinePanelHeight
        : timerPanelHeight;

    return (
    <div className="border-t pt-4 dark:border-zinc-700">
      <div
        className="mb-3 grid grid-cols-2 rounded-lg bg-gray-100 p-1 dark:bg-zinc-800"
        role="tablist"
        aria-label="Laika uzskaite"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTrackingTab === "timeline"}
          onClick={() => setActiveTrackingTab("timeline")}
          className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
            activeTrackingTab === "timeline"
              ? "bg-white text-black shadow-sm dark:bg-zinc-700 dark:text-white"
              : "text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white"
          }`}
        >
          <FaTimeline size={16} />
          Timeline
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTrackingTab === "timer"}
          onClick={() => setActiveTrackingTab("timer")}
          className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
            activeTrackingTab === "timer"
              ? "bg-white text-black shadow-sm dark:bg-zinc-700 dark:text-white"
              : "text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white"
          }`}
        >
          <RxLapTimer size={18} />
          Timer
        </button>
      </div>

      <div
        className="overflow-hidden pr-1 transition-[height] duration-200"
        style={{ height: `${panelHeight}px` }}
        role="tabpanel"
      >
        {activeTrackingTab === "timeline"
          ? renderTimelineBlock(readonly)
          : <div className="h-full overflow-y-auto">{renderTimerBlock(readonly)}</div>}
      </div>
    </div>
    );
  };

  const renderTaskForm = (readonly: boolean) => (
    <>
      <div className="space-y-4 overflow-x-hidden rounded border p-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="relative min-w-[12rem] flex-1">
            <input
              ref={titleRef}
              type="text"
              placeholder="Uzdevuma nosaukums"
              className="w-full rounded border p-2 bg-white text-black dark:bg-zinc-800 dark:text-white"
              value={task.title}
              onChange={(e) => {
                if (!readonly) {
                  updateTask(task.id, { title: e.target.value });
                  setTitleCursor(
                    e.target.selectionStart ?? e.target.value.length,
                  );
                  updateCaretPosition(e.target);
                }
              }}
              onFocus={(e) => {
                setActiveField("title");
                setCaretPosition(null);
                setTitleCursor(
                  e.target.selectionStart ?? e.target.value.length,
                );
                updateCaretPosition(e.target);
              }}
              onClick={(e) => {
                setTitleCursor(e.currentTarget.selectionStart ?? 0);
                updateCaretPosition(e.currentTarget);
              }}
              onKeyUp={(e) => {
                setTitleCursor(e.currentTarget.selectionStart ?? 0);
                updateCaretPosition(e.currentTarget);
              }}
              onKeyDown={handleSuggestionKeyDown}
              onScroll={(e) => updateCaretPosition(e.currentTarget)}
              readOnly={readonly}
            />
            {renderGhostSuggestion("title")}
            {activeField === "title" && renderSuggestions()}
          </div>

          {!readonly && (
            <>
              {task.transportRequestId && (
                <>
                  <button
                    type="button"
                    onClick={() => setRequestOpen(true)}
                    className="flex h-10 shrink-0 items-center gap-2 rounded bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-700"
                    title="Apskatīt klienta pieteikumu"
                  >
                    <ExternalLink size={17} />
                    Pieteikums
                  </button>
                  <Link
                    href={`/delivery-note?requestId=${task.transportRequestId}`}
                    className="flex h-10 shrink-0 items-center gap-2 rounded bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800"
                    title="Atvērt transporta pavadzīmi"
                  >
                    <FileText size={17} />
                    Pavadzīme
                  </Link>
                  <TaskNavigationButton requestId={task.transportRequestId} />
                </>
              )}

              <button
                disabled={isSaving}
                onClick={handleFinish}
                className={`rounded px-4 py-2 text-white ${
                  isSaving ? "bg-gray-500" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {isSaving ? "Saglabājas..." : "Pabeigt"}
              </button>

              <button
                disabled={isSaving}
                className="flex h-10 w-10 items-center justify-center rounded bg-gray-200 text-black hover:bg-gray-300 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => deleteTask(task.id)}
                title="Dzēst uzdevumu"
              >
                <Trash2 size={18} />
              </button>
            </>
          )}
        </div>

        <div className="space-y-4 min-w-0">
          <div className="min-w-0 space-y-4">
            <div className="relative">
              <textarea
                ref={notesRef}
                rows={3}
                placeholder="Piezīmes"
                className={`w-full resize-none rounded border p-2 bg-white text-black dark:bg-zinc-800 dark:text-white ${
                  !readonly && speechSupported ? "pb-10 pr-12" : ""
                }`}
                value={task.notes}
                onFocus={(e) => {
                  setActiveField("notes");
                  setCaretPosition(null);
                  setNotesCursor(
                    e.target.selectionStart ?? e.target.value.length,
                  );
                  updateCaretPosition(e.target);
                }}
                onChange={(e) => {
                  if (!readonly) {
                    updateTask(task.id, { notes: e.target.value });
                    setNotesCursor(
                      e.target.selectionStart ?? e.target.value.length,
                    );
                    updateCaretPosition(e.target);
                  }
                }}
                onClick={(e) => {
                  setNotesCursor(e.currentTarget.selectionStart ?? 0);
                  updateCaretPosition(e.currentTarget);
                }}
                onKeyUp={(e) => {
                  setNotesCursor(e.currentTarget.selectionStart ?? 0);
                  updateCaretPosition(e.currentTarget);
                }}
                onKeyDown={handleSuggestionKeyDown}
                onScroll={(e) => updateCaretPosition(e.currentTarget)}
                readOnly={readonly}
              />
              {renderGhostSuggestion("notes")}
              {activeField === "notes" && renderSuggestions()}
              {!readonly && speechSupported && (
                <button
                  type="button"
                  onClick={toggleNotesSpeechInput}
                  className={`absolute bottom-4 right-2 z-20 flex h-8 w-8 items-center justify-center rounded-full text-white ${
                    isListeningToNotes
                      ? "bg-red-600 hover:bg-red-700"
                      : "bg-cyan-600 hover:bg-cyan-700"
                  }`}
                  title={speechMessage}
                  aria-label={speechMessage}
                >
                  {isListeningToNotes ? (
                    <MdMicOff size={19} />
                  ) : (
                    <MdMic size={19} />
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
                {!readonly &&
                  localPreviewUrls.map((previewUrl, idx) => (
                    <div key={idx} className="relative h-16 w-16">
                      <img
                        src={previewUrl}
                        alt="Jauns attēls"
                        className="h-16 w-16 cursor-pointer rounded object-cover"
                        onClick={() => openGallery(idx)}
                      />
                      <button
                        className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full bg-black bg-opacity-70 text-xs text-white"
                        onClick={() => {
                          const updated = [...task.images];
                          updated.splice(idx, 1);
                          updateTask(task.id, { images: updated });
                        }}
                        title="Dzēst attēlu"
                      >
                        ×
                      </button>
                    </div>
                  ))}

                {task.uploadedImageUrls.map((url, idx) => (
                  <div key={idx} className="relative h-16 w-16">
                    <img
                      src={url}
                      alt="Attēls"
                      className="h-16 w-16 cursor-pointer rounded object-cover"
                      onClick={() => openGallery(localPreviewUrls.length + idx)}
                    />
                    {!readonly && (
                      <button
                        className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full bg-black bg-opacity-70 text-xs text-white"
                        onClick={() => handleRemoveUploadedImage(url)}
                        title="Dzēst augšupielādēto attēlu"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}

              {!readonly && (
                <label
                  className="ml-auto flex h-16 w-16 cursor-pointer items-center justify-center rounded bg-cyan-600 text-white hover:bg-cyan-700"
                  title="Pievienot attēlus"
                  aria-label="Pievienot attēlus"
                >
                  <MdAddAPhoto size={39} />
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleSelectedImages(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>

            {renderTrackingTabs(readonly)}
          </div>
        </div>
      </div>

      <UnifiedTransportRequestForm
        mode="readonly"
        requestId={requestOpen ? task.transportRequestId || null : null}
        onClose={() => setRequestOpen(false)}
      />

      <ImageGalleryModal
        images={selectedImages}
        selectedIndex={selectedIndex}
        setSelectedIndex={setSelectedIndex}
        onClose={closeImageModal}
      />
    </>
  );

  if (task.status === "active") return renderTaskForm(false);

  if (task.status === "review") {
    return (
      <>
        <TaskDetailsCard
          title={task.title}
          notes={task.notes}
          timeRangeText={buildTimeRangeText()}
          timers={buildTimerItems()}
          timeline={buildTimelineItems()}
          imageUrls={task.uploadedImageUrls}
          onOpenImage={(index) => openGallery(index)}
          onClose={() => updateTask(task.id, { status: "finished" })}
        />

        <ImageGalleryModal
          images={selectedImages}
          selectedIndex={selectedIndex}
          setSelectedIndex={setSelectedIndex}
          onClose={closeImageModal}
        />
      </>
    );
  }

  if (task.status === "finished") {
    return (
      <>
        <TaskPreviewCard
          title={task.title}
          timeRangeText={buildTimeRangeText()}
          imageUrls={task.uploadedImageUrls}
          onOpenImage={(index) => openGallery(index)}
          onOpenDetails={handleOpenTaskDetails}
        />

        <ImageGalleryModal
          images={selectedImages}
          selectedIndex={selectedIndex}
          setSelectedIndex={setSelectedIndex}
          onClose={closeImageModal}
        />
      </>
    );
  }

  return null;
}
