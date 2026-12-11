"use client";

import { useEffect, useState } from "react";
import { MapPin, Route, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { compactAddress } from "@/lib/addressDisplay";
import GoogleMapsIcon from "@/app/components/GoogleMapsIcon";

type Point = { label: string; address: string; lat: number; lng: number };

type RequestPoints = {
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_address: string | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  additional_dropoffs?: Array<{ address: string; lat: number; lng: number }> | null;
};

function isPoint(lat: unknown, lng: unknown) {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng);
}

function toPoints(request: RequestPoints): Point[] {
  const points: Point[] = [];
  if (isPoint(request.pickup_lat, request.pickup_lng)) {
    points.push({ label: "Uz uzkraušanu", address: request.pickup_address || "", lat: request.pickup_lat!, lng: request.pickup_lng! });
  }
  if (isPoint(request.dropoff_lat, request.dropoff_lng)) {
    points.push({ label: "Uz izkraušanu", address: request.dropoff_address || "", lat: request.dropoff_lat!, lng: request.dropoff_lng! });
  }
  (request.additional_dropoffs || []).forEach((dropoff, index) => {
    if (isPoint(dropoff.lat, dropoff.lng)) {
      points.push({ label: `Uz izkraušanu ${index + 2}`, address: dropoff.address || "", lat: dropoff.lat, lng: dropoff.lng });
    }
  });
  return points;
}

const coords = (point: Point) => `${point.lat},${point.lng}`;

function pointUrl(point: Point) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords(point))}&travelmode=driving`;
}

function routeUrl(points: Point[]) {
  const destination = points[points.length - 1];
  const waypoints = points.slice(0, -1).map(coords).join("|");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords(destination))}&waypoints=${encodeURIComponent(waypoints)}&travelmode=driving`;
}

export default function TaskNavigationButton({ requestId }: { requestId: number }) {
  const [open, setOpen] = useState(false);
  const [points, setPoints] = useState<Point[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setPoints(null);
    setError("");
  }, [requestId]);

  useEffect(() => {
    if (!open || points) return;
    let cancelled = false;

    async function load() {
      setError("");
      const { data: sessionData } = await supabase.auth.getSession();
      const response = await fetch(`/api/transport-requests/${requestId}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${sessionData.session?.access_token || ""}` },
      });
      const result = await response.json().catch(() => ({}));
      if (cancelled) return;
      if (!response.ok || !result.request) {
        setError(result.error || "Adreses neizdevās ielādēt.");
        return;
      }
      setPoints(toPoints(result.request as RequestPoints));
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, points, requestId]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-slate-300 bg-white shadow-sm hover:bg-slate-50"
        title="Navigācija (Google Maps)"
        aria-label="Navigācija (Google Maps)"
      >
        <GoogleMapsIcon size={24} />
      </button>

      {open && (
        <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-md rounded-2xl bg-white p-4 text-slate-900 shadow-xl dark:bg-zinc-900 dark:text-white"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <GoogleMapsIcon size={22} />
                Kurp braukt?
              </h3>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800" aria-label="Aizvērt">
                <X size={22} />
              </button>
            </div>

            {error && <p className="py-3 text-red-600">{error}</p>}
            {!error && !points && <p className="py-3 text-slate-500">Ielādē adreses...</p>}
            {points && points.length === 0 && <p className="py-3 text-slate-500">Pieteikumā nav norādītas vietas kartē.</p>}

            {points && points.length > 0 && (
              <div className="space-y-2">
                {points.map((point, index) => (
                  <a
                    key={`${point.lat}-${point.lng}-${index}`}
                    href={pointUrl(point)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 hover:bg-slate-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <MapPin size={22} className={index === 0 ? "shrink-0 text-blue-600" : "shrink-0 text-red-600"} />
                    <span className="min-w-0">
                      <span className="block font-semibold">{point.label}</span>
                      {point.address && <span className="block truncate text-sm text-slate-500 dark:text-zinc-400">{compactAddress(point.address)}</span>}
                    </span>
                  </a>
                ))}
                {points.length > 1 && (
                  <a
                    href={routeUrl(points)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 hover:bg-slate-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <Route size={22} className="shrink-0 text-green-600" />
                    <span>
                      <span className="block font-semibold">Viss maršruts</span>
                      <span className="block text-sm text-slate-500 dark:text-zinc-400">Caur visiem punktiem pēc kārtas</span>
                    </span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
