"use client";

import { useEffect, useState } from "react";

// Datums un laiks galvenē. Atjaunojas reizi minūtē (rāda tikai stundas un minūtes),
// un tikai šis mazais elements, nevis visa izvēlne.
export default function HeaderClock() {
  const [currentTime, setCurrentTime] = useState<Date | null>(null);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;

    const tick = () => {
      const now = new Date();
      setCurrentTime(now);
      const msToNextMinute = 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds());
      timeout = setTimeout(tick, msToNextMinute + 50);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timeout);
        tick();
      }
    };

    tick();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return (
    <div className="flex-1 text-center">
      <div className="text-xl font-bold">
        {currentTime ? currentTime.toLocaleDateString("lv-LV") : " "}
      </div>
      <div className="text-2xl text-gray-500 dark:text-gray-400">
        {currentTime
          ? currentTime.toLocaleTimeString("lv-LV", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : " "}
      </div>
    </div>
  );
}
