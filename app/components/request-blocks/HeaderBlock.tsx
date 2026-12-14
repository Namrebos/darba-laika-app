"use client";

import Link from "next/link";
import { Repeat2, Truck, X } from "lucide-react";

/**
 * 1. bloks "Galvene": kopīgs visām pieteikuma formas versijām.
 * Ikona + virsraksts, neliela birka (piem. "Jauns", "Labošana") un pogas
 * "samainīt vietas" un "aizvērt". Katra vieta pati izlemj, kuras pogas rādīt.
 */
export default function HeaderBlock({
  title = "Pieteikums",
  badge,
  onSwap,
  closeHref,
  onClose,
  hideTitleOnMobile = false,
  sticky = false,
}: {
  title?: string;
  badge?: string;
  onSwap?: () => void;
  closeHref?: string;
  onClose?: () => void;
  hideTitleOnMobile?: boolean;
  sticky?: boolean;
}) {
  const buttonClass =
    "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-sm transition hover:bg-slate-100";
  return (
    <header
      className={`flex items-center gap-3 ${sticky ? "sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-3 sm:px-5" : "mb-5"}`}
    >
      <div className={`flex min-w-0 flex-1 items-center gap-3 ${hideTitleOnMobile ? "invisible md:visible" : ""}`}>
        <div className="shrink-0 rounded-xl bg-blue-100 p-2.5 text-blue-700">
          <Truck size={26} />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold text-slate-950">{title}</h1>
          {badge && (
            <span className="mt-0.5 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
              {badge}
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {onSwap && (
          <button
            type="button"
            onClick={onSwap}
            aria-label="Samainīt uzkraušanas un izkraušanas vietas"
            title="Samainīt uzkraušanas un izkraušanas vietas"
            className={buttonClass}
          >
            <Repeat2 size={23} />
          </button>
        )}
        {closeHref && (
          <Link href={closeHref} aria-label="Aizvērt" title="Aizvērt" className={buttonClass}>
            <X size={24} />
          </Link>
        )}
        {!closeHref && onClose && (
          <button type="button" onClick={onClose} aria-label="Aizvērt" title="Aizvērt" className={buttonClass}>
            <X size={24} />
          </button>
        )}
      </div>
    </header>
  );
}
