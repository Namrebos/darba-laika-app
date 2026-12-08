import { createHash, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/partnerPortalServer";

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth) return NextResponse.json({ error: "Nav pieejas." }, { status: 403 });

  const [{ data: accounts }, { data: invitations }] = await Promise.all([
    auth.client.from("partner_portal_accounts").select("partner_id, user_id"),
    auth.client
      .from("partner_portal_invitations")
      .select("partner_id, token_value, active, expires_at, used_at"),
  ]);
  const origin = request.nextUrl.origin.replace(/\/$/, "");
  const invitationRows = (invitations || []) as Array<{
    partner_id: number;
    token_value: string;
    active: boolean;
    expires_at: string;
    used_at: string | null;
  }>;
  const accountRows = (accounts || []) as Array<{ partner_id: number; user_id: string }>;
  const accountDetails = await Promise.all(accountRows.map(async (account) => {
    const { data } = await auth.client.auth.admin.getUserById(account.user_id);
    const bannedUntil = (data.user as { banned_until?: string } | null)?.banned_until ? new Date(String((data.user as { banned_until?: string }).banned_until)).getTime() : 0;
    return {
      partner_id: account.partner_id,
      email: data.user?.email || "",
      confirmed: Boolean(data.user?.email_confirmed_at),
      blocked: bannedUntil > Date.now(),
    };
  }));
  return NextResponse.json({
    accounts: accountDetails,
    invitations: invitationRows.map((item) => ({
      partnerId: item.partner_id,
      active: item.active && !item.used_at && new Date(item.expires_at).getTime() > Date.now(),
      url: item.active && !item.used_at
        ? `${origin}/p/${encodeURIComponent(item.token_value)}`
        : "",
      expiresAt: item.expires_at,
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth) return NextResponse.json({ error: "Nav pieejas." }, { status: 403 });
  const body = (await request.json()) as { partnerId?: number; action?: string };
  const partnerId = Number(body.partnerId);
  if (!Number.isSafeInteger(partnerId) || partnerId <= 0) {
    return NextResponse.json({ error: "Partneris nav derīgs." }, { status: 400 });
  }

  const { data: existingAccount } = await auth.client
    .from("partner_portal_accounts")
    .select("user_id")
    .eq("partner_id", partnerId)
    .maybeSingle();
  if (body.action === "block" || body.action === "unblock" || body.action === "delete_account") {
    if (!existingAccount) return NextResponse.json({ error: "Šim partnerim nav konta." }, { status: 404 });
    const accountUserId = String(existingAccount.user_id);
    if (body.action === "block" || body.action === "unblock") {
      // Bloķēts lietotājs nevar ienākt un atjaunot sesiju; portāla API to pārbauda arī pats.
      const { error } = await auth.client.auth.admin.updateUserById(accountUserId, {
        ban_duration: body.action === "block" ? "876000h" : "none",
      });
      if (error) return NextResponse.json({ error: "Kontu neizdevās atjaunināt." }, { status: 500 });
      return NextResponse.json({ blocked: body.action === "block" });
    }
    // Dzēšot lietotāju, Supabase kaskādē dzēstu arī viņa izveidotos pieteikumus un uzdevumus.
    // Tāpēc vispirms tos pārrakstām uz administratoru; piesaiste partnerim (partner_id) paliek.
    const [requestsMove, tasksMove] = await Promise.all([
      auth.client.from("transport_requests").update({ created_by: auth.userId }).eq("created_by", accountUserId),
      auth.client.from("planned_tasks").update({ created_by: auth.userId }).eq("created_by", accountUserId),
    ]);
    if (requestsMove.error || tasksMove.error) {
      return NextResponse.json({ error: "Partnera pieteikumus neizdevās saglabāt. Konts nav dzēsts." }, { status: 500 });
    }
    const { error: deleteError } = await auth.client.auth.admin.deleteUser(accountUserId);
    if (deleteError) return NextResponse.json({ error: "Kontu neizdevās dzēst." }, { status: 500 });
    await auth.client.from("partner_portal_accounts").delete().eq("partner_id", partnerId);
    // Jauns konts šim partnerim redzēs tikai pieteikumus, kas izveidoti pēc šī brīža.
    await auth.client
      .from("partners")
      .update({ portal_history_from: new Date().toISOString() })
      .eq("id", partnerId);
    await auth.client
      .from("partner_portal_invitations")
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq("partner_id", partnerId);
    return NextResponse.json({ deleted: true });
  }

  if (existingAccount) {
    return NextResponse.json(
      { error: "Šim partnerim konts jau ir izveidots." },
      { status: 409 },
    );
  }

  if (body.action === "deactivate") {
    await auth.client
      .from("partner_portal_invitations")
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq("partner_id", partnerId);
    return NextResponse.json({ active: false, url: "" });
  }

  const { data: partner } = await auth.client
    .from("partners")
    .select("id")
    .eq("id", partnerId)
    .maybeSingle();
  if (!partner) return NextResponse.json({ error: "Partneris nav atrasts." }, { status: 404 });

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await auth.client.from("partner_portal_invitations").upsert({
    partner_id: partnerId,
    token_hash: hashToken(token),
    token_value: token,
    created_by: auth.userId,
    expires_at: expiresAt,
    used_at: null,
    used_by: null,
    active: true,
    updated_at: new Date().toISOString(),
  }, { onConflict: "partner_id" });
  if (error) {
    return NextResponse.json({ error: "Reģistrācijas saiti neizdevās izveidot." }, { status: 500 });
  }
  const origin = request.nextUrl.origin.replace(/\/$/, "");
  return NextResponse.json({
    active: true,
    url: `${origin}/p/${encodeURIComponent(token)}`,
    expiresAt,
  });
}
