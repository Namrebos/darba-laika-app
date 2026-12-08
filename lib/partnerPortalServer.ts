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

  const { data: account } = await client
    .from("partner_portal_accounts")
    .select("partner_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!account) return null;

  const { data: partner } = await client
    .from("partners")
    .select("portal_history_from")
    .eq("id", Number(account.partner_id))
    .maybeSingle();

  return {
    client,
    userId: auth.user.id,
    email: auth.user.email || "",
    partnerId: Number(account.partner_id),
    // Pēc portāla konta dzēšanas jaunais portāls neredz agrākos pieteikumus.
    historyFrom: (partner?.portal_history_from as string | null | undefined) || null,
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
