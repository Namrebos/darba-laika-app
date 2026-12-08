import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";

export async function POST(request: NextRequest) {
  const client = getSupabaseAdmin();
  if (!client) return NextResponse.json({ error: "Serveris nav konfigurēts." }, { status: 500 });
  const body = (await request.json()) as { action?: "validate" | "register"; token?: string; email?: string; password?: string };
  const action = body.action || "validate";
  const token = String(body.token || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!token) return NextResponse.json({ error: "Reģistrācijas saite nav derīga." }, { status: 400 });

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = new Date().toISOString();
  const { data: invitation } = await client
    .from("partner_portal_invitations")
    .select("id, partner_id")
    .eq("token_hash", tokenHash)
    .eq("active", true)
    .is("used_at", null)
    .gt("expires_at", now)
    .maybeSingle();
  if (!invitation) {
    return NextResponse.json({ error: "Saite nav derīga, ir izmantota vai tai beidzies termiņš." }, { status: 400 });
  }
  const claimedInvitation = invitation as { id: number; partner_id: number };

  const { data: existing } = await client
    .from("partner_portal_accounts")
    .select("user_id")
    .eq("partner_id", claimedInvitation.partner_id)
    .maybeSingle();
  if (existing) return NextResponse.json({ error: "Partnera konts jau ir izveidots." }, { status: 409 });

  const { data: partner } = await client
    .from("partners")
    .select("display_name")
    .eq("id", claimedInvitation.partner_id)
    .single();
  if (action === "validate") {
    return NextResponse.json({ valid: true, displayName: partner?.display_name || "Partneris" });
  }
  if (action !== "register") return NextResponse.json({ error: "Nezināma darbība." }, { status: 400 });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Ievadi derīgu e-pastu." }, { status: 400 });
  }
  if (password.length < 10 || !/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password) || !/\d/.test(password)) {
    return NextResponse.json({ error: "Parolei jābūt vismaz 10 zīmes garai un jāsatur lielais burts, mazais burts un cipars." }, { status: 400 });
  }

  // Aizņem saiti uzreiz, lai to nevarētu izmantot divreiz vienlaikus.
  const { data: claimed } = await client
    .from("partner_portal_invitations")
    .update({ used_at: now, updated_at: now })
    .eq("id", claimedInvitation.id)
    .is("used_at", null)
    .select("created_by")
    .maybeSingle();
  if (!claimed) {
    return NextResponse.json({ error: "Saite nav derīga, ir izmantota vai tai beidzies termiņš." }, { status: 400 });
  }
  const releaseInvitation = () => client
    .from("partner_portal_invitations")
    .update({ used_at: null, updated_at: new Date().toISOString() })
    .eq("id", claimedInvitation.id)
    .eq("used_at", now);

  // Vispirms izveido lietotāju ar paroli (vēl neapstiprinātu), tad Supabase nosūta
  // apstiprinājuma vēstuli (veidne "Invite user"). Paroli nedrīkst mainīt pēc vēstules
  // nosūtīšanas, jo tas padara vēstules saiti nederīgu. Strādā arī ar izslēgtu signup.
  const metadata = { display_name: partner?.display_name || "Partneris", account_type: "partner" };
  const { data: created, error: createError } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: metadata,
  });
  if (createError || !created.user) {
    await releaseInvitation();
    return NextResponse.json({
      error: createError?.message.toLowerCase().includes("already")
        ? "Šāds e-pasts jau ir reģistrēts."
        : "Kontu neizdevās izveidot.",
    }, { status: 400 });
  }
  const { error: inviteError } = await client.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${request.nextUrl.origin}/partner-portal/login?verified=1`,
    data: metadata,
  });
  if (inviteError) {
    await client.auth.admin.deleteUser(created.user.id);
    await releaseInvitation();
    return NextResponse.json({ error: "Apstiprinājuma vēstuli neizdevās nosūtīt. Mēģini vēlreiz." }, { status: 500 });
  }
  const userId = created.user.id;

  const { error: accountError } = await client.from("partner_portal_accounts").insert({
    partner_id: claimedInvitation.partner_id,
    user_id: userId,
    created_by: (claimed as { created_by: string | null }).created_by,
  });
  if (accountError) {
    await client.auth.admin.deleteUser(userId);
    await releaseInvitation();
    return NextResponse.json({ error: "Partnera kontu neizdevās piesaistīt." }, { status: 500 });
  }

  await Promise.all([
    client.from("partner_portal_invitations").update({
      used_at: now,
      used_by: userId,
      active: false,
      updated_at: now,
    }).eq("id", claimedInvitation.id),
    client.from("profiles").update({
      can_access_workday: false,
      can_access_finance: false,
      can_access_calculators: false,
      can_access_planned_tasks: false,
      can_access_fleet: false,
      can_access_cargo_types: false,
      can_access_partners: false,
    }).eq("id", userId),
  ]);
  return NextResponse.json({ success: true });
}
