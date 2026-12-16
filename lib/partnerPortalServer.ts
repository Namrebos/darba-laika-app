import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";

export async function getPartnerPortalSession(request: NextRequest) {
  const client = getSupabaseAdmin();
  const bearer = request.headers.get("authorization");
  const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
  if (!client || !accessToken) return null;

  const { data: auth } = await client.auth.getUser(accessToken);
  if (!auth.user?.email_confirmed_at) return null;
  const bannedUntil = (auth.user as { banned_until?: string }).banned_until;
  if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) return null;

  // Viens vaicājums: konts + partnera vēstures robeža (mazāk ceļu līdz datubāzei).
  const { data: account } = await client
    .from("partner_portal_accounts")
    .select("partner_id, partners(portal_history_from)")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!account) return null;
  const partnerRow = account.partners as { portal_history_from?: string | null } | { portal_history_from?: string | null }[] | null;
  const partner = Array.isArray(partnerRow) ? partnerRow[0] : partnerRow;

  return {
    client,
    userId: auth.user.id,
    email: auth.user.email || "",
    partnerId: Number(account.partner_id),
    // Pēc portāla konta dzēšanas jaunais portāls neredz agrākos pieteikumus.
    historyFrom: partner?.portal_history_from || null,
  };
}

export async function requireAdmin(request: NextRequest) {
  const client = getSupabaseAdmin();
  const bearer = request.headers.get("authorization");
  const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
  if (!client || !accessToken) return null;

  const { data: auth } = await client.auth.getUser(accessToken);
  if (!auth.user) return null;
  const { data: profile } = await client
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  return profile?.role === "admin"
    ? { client, userId: auth.user.id }
    : null;
}
