"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

function RegisterForm() {
  const token = useSearchParams().get("token") || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function register(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 10 || !/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password) || !/\d/.test(password)) {
      setError("Parolei jābūt vismaz 10 zīmes garai un jāsatur lielais burts, mazais burts un cipars.");
      return;
    }
    setLoading(true);
    setError("");
    const response = await fetch("/api/partner-portal/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "register", token, email: email.trim().toLowerCase(), password }),
    });
    const result = (await response.json()) as { error?: string };
    setLoading(false);
    if (!response.ok) {
      setError(result.error || "Kontu neizdevās izveidot.");
      return;
    }
    setDone(true);
  }

  return (
    <form onSubmit={register} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ab-buss-logo.png" alt="AB Buss" width={600} height={276} className="mx-auto h-auto w-48" />
      <div>
        <h1 className="text-2xl font-bold">Partnera reģistrācija</h1>
        <p className="mt-1 text-sm text-slate-500">Izveido partnera kontu</p>
      </div>
      {!token && <p className="text-sm text-red-600">Reģistrācijas saite nav derīga.</p>}
      <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="E-pasts" className="w-full rounded-xl border border-slate-300 p-3" />
      <div className="space-y-1">
        <input type="password" required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Parole" className="w-full rounded-xl border border-slate-300 p-3" />
        <p className="text-xs text-slate-500">Vismaz 10 zīmes, viens lielais burts, viens mazais burts un viens cipars.</p>
      </div>
      <button disabled={loading || !token || done} className="w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white disabled:opacity-50">
        {loading ? "Izveido kontu..." : "Izveidot kontu"}
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {done && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">Konts izveidots. Atver e-pastā saņemto vēstuli un apstiprini adresi. Pēc tam <Link href="/partner-portal/login" className="font-semibold underline">ienāc portālā</Link> ar savu e-pastu un paroli.</p>}
    </form>
  );
}

export default function PartnerRegisterPage() {
  return <Suspense fallback={<p>Ielādē...</p>}><RegisterForm /></Suspense>;
}
