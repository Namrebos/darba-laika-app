import { buildTaskNote } from "@/lib/cargoNote";
import { saveCustomCargoCategories, saveCustomCargoWeights } from "@/lib/cargoCustom";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";
import { isValidInternationalPhone } from "@/lib/phoneInput";
import { shortPartnerName } from "@/lib/partnerName";
import { getPartnerPortalSession } from "@/lib/partnerPortalServer";

function cleanAdditionalDropoffs(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).map((entry) => {
    const item = (entry || {}) as Record<string, unknown>;
    return {
      address: String(item.address || "").trim().slice(0, 250),
      lat: Number(item.lat),
      lng: Number(item.lng),
      contact_name: String(item.contact_name || "").trim().slice(0, 120),
      contact_phone: String(item.contact_phone || "").trim().slice(0, 30),
      date: String(item.date || "").trim().slice(0, 10),
      time: String(item.time || "").trim().slice(0, 5),
      notes: String(item.notes || "").trim().slice(0, 500),
    };
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ requestId: string }> },
) {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) {
    return NextResponse.json(
      { error: "Servera savienojums nav konfigurēts." },
      { status: 500 },
    );
  }

  const bearer = request.headers.get("authorization");
  const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
  const { data: authData } = await adminClient.auth.getUser(accessToken);
  if (!authData.user) {
    return NextResponse.json({ error: "Nederīga sesija." }, { status: 401 });
  }

  const { requestId } = await context.params;
  const numericId = Number(requestId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    return NextResponse.json(
      { error: "Pieteikums nav atrasts." },
      { status: 404 },
    );
  }

  const [{ data: profile }, { data: task }, partnerSession] = await Promise.all([
    adminClient
      .from("profiles")
      .select("role, can_access_planned_tasks")
      .eq("id", authData.user.id)
      .single(),
    adminClient
      .from("planned_tasks")
      .select("id, status, task_log_id, assignee_id, created_by, vehicle_id")
      .eq("transport_request_id", numericId)
      .maybeSingle(),
    getPartnerPortalSession(request),
  ]);

  const { data: ownedRequest } = partnerSession
    ? await adminClient
        .from("transport_requests")
        .select("id")
        .eq("id", numericId)
        .eq("partner_id", partnerSession.partnerId)
        .gte("created_at", partnerSession.historyFrom || "-infinity")
        .maybeSingle()
    : { data: null };

  const hasAccess =
    profile?.role === "admin" ||
    profile?.can_access_planned_tasks === true ||
    task?.assignee_id === authData.user.id ||
    task?.created_by === authData.user.id ||
    Boolean(ownedRequest);
  if (!hasAccess) {
    return NextResponse.json({ error: "Nav pieejas." }, { status: 403 });
  }

  const [{ data: transportRequest, error }, { data: images }] =
    await Promise.all([
      adminClient
        .from("transport_requests")
        .select("*")
        .eq("id", numericId)
        .single(),
      adminClient
        .from("transport_request_images")
        .select("id, storage_path, file_name")
        .eq("request_id", numericId)
        .order("created_at"),
    ]);

  if (error || !transportRequest) {
    return NextResponse.json(
      { error: "Pieteikums nav atrasts." },
      { status: 404 },
    );
  }

  const { data: partnerContacts } = transportRequest.partner_id
    ? await adminClient
        .from("partner_contacts")
        .select("id, name, phone, sort_order")
        .eq("partner_id", transportRequest.partner_id)
        .order("sort_order")
        .order("id")
    : { data: [] };

  const imageRows = (images || []) as {
    id: number;
    storage_path: string;
    file_name: string;
  }[];
  const signedImages = await Promise.all(
    imageRows.map(async (image) => {
      const { data } = await adminClient.storage
        .from("transport-request-images")
        .createSignedUrl(image.storage_path, 60 * 60);
      return {
        id: image.id,
        fileName: image.file_name,
        url: data?.signedUrl || "",
      };
    }),
  );

  let taskActivity = null;
  if (
    partnerSession &&
    ownedRequest &&
    task?.task_log_id &&
    ["started", "completed"].includes(String(task.status))
  ) {
    const [{ data: taskLog }, { data: timers }, { data: taskImages }, { data: timeline }] = await Promise.all([
      adminClient
        .from("task_logs")
        .select("id, note, start_time, end_time")
        .eq("id", task.task_log_id)
        .maybeSingle(),
      adminClient
        .from("task_timers")
        .select("id, label, started_at, ended_at, duration_seconds")
        .eq("task_log_id", task.task_log_id)
        .order("started_at", { ascending: true }),
      adminClient
        .from("task_images")
        .select("id, url")
        .eq("task_log_id", task.task_log_id),
      adminClient
        .from("task_timeline_events")
        .select("id, label, created_at")
        .eq("task_log_id", task.task_log_id)
        .order("created_at", { ascending: true }),
    ]);
    taskActivity = {
      taskLog,
      timers: timers || [],
      images: taskImages || [],
      timeline: timeline || [],
    };
  }

  return NextResponse.json(
    {
      request: transportRequest,
      vehicleId: task?.vehicle_id || null,
      partnerContacts: partnerContacts || [],
      images: signedImages.filter((image) => image.url),
      taskActivity,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ requestId: string }> },
) {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) {
    return NextResponse.json({ error: "Servera savienojums nav konfigurēts." }, { status: 500 });
  }

  const bearer = request.headers.get("authorization");
  const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
  const { data: authData } = await adminClient.auth.getUser(accessToken);
  if (!authData.user) {
    return NextResponse.json({ error: "Nederīga sesija." }, { status: 401 });
  }

  const { requestId } = await context.params;
  const numericId = Number(requestId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Pieteikums nav atrasts." }, { status: 404 });
  }

  const [{ data: profile }, partnerSession, { data: linkedTaskBeforeEdit }] = await Promise.all([
    adminClient
      .from("profiles")
      .select("role, can_access_planned_tasks")
      .eq("id", authData.user.id)
      .single(),
    getPartnerPortalSession(request),
    adminClient
      .from("planned_tasks")
      .select("status")
      .eq("transport_request_id", numericId)
      .maybeSingle(),
  ]);
  const { data: partnerOwnedRequest } = partnerSession
    ? await adminClient
        .from("transport_requests")
        .select("id")
        .eq("id", numericId)
        .eq("partner_id", partnerSession.partnerId)
        .gte("created_at", partnerSession.historyFrom || "-infinity")
        .maybeSingle()
    : { data: null };
  const partnerMayEdit = Boolean(
    partnerSession &&
    partnerOwnedRequest &&
    ["new", "planned"].includes(String(linkedTaskBeforeEdit?.status || "")),
  );
  if (
    profile?.role !== "admin" &&
    profile?.can_access_planned_tasks !== true &&
    !partnerMayEdit
  ) {
    return NextResponse.json({ error: "Nav tiesību rediģēt pieteikumu." }, { status: 403 });
  }

  const payload = (await request.json()) as Record<string, unknown>;
  const text = (key: string) => String(payload[key] ?? "").trim();
  const nullableText = (key: string) => text(key) || null;
  const number = (key: string) => Number(payload[key]);
  const senderType = text("sender_type");
  const recipientType = text("recipient_type");
  const pickupLat = number("pickup_lat");
  const pickupLng = number("pickup_lng");
  const dropoffLat = number("dropoff_lat");
  const dropoffLng = number("dropoff_lng");
  const additionalDropoffs = cleanAdditionalDropoffs(payload.additional_dropoffs);

  const senderName = senderType === "company"
    ? text("sender_company_name")
    : text("sender_first_name");
  const recipientName = recipientType === "company"
    ? text("recipient_company_name")
    : text("recipient_first_name");
  if (
    !["private", "company"].includes(senderType) ||
    !["private", "company"].includes(recipientType) ||
    !senderName || !recipientName || !text("sender_phone") ||
    !text("recipient_phone") || !text("pickup_address") ||
    !text("pickup_contact_name") || !text("pickup_contact_phone") ||
    !text("dropoff_contact_name") || !text("dropoff_contact_phone") ||
    !text("dropoff_address") || !text("pickup_date") ||
    !text("dropoff_date") || !text("cargo_type") ||
    !Number.isFinite(pickupLat) || !Number.isFinite(pickupLng) ||
    !Number.isFinite(dropoffLat) || !Number.isFinite(dropoffLng)
  ) {
    return NextResponse.json({ error: "Aizpildi obligātos pieteikuma laukus." }, { status: 400 });
  }
  if (["sender_phone", "recipient_phone", "pickup_contact_phone", "dropoff_contact_phone"]
    .some((key) => !isValidInternationalPhone(text(key)))) {
    return NextResponse.json(
      { error: "Pārbaudi visus tālruņa numurus. Latvijas numuram nepieciešami tieši 8 cipari." },
      { status: 400 },
    );
  }
  if (additionalDropoffs.some((item) =>
    !item.address || !item.date ||
    !Number.isFinite(item.lat) || !Number.isFinite(item.lng) ||
    (item.contact_phone && !isValidInternationalPhone(item.contact_phone)))) {
    return NextResponse.json(
      { error: "Pārbaudi papildu izkraušanas vietu datus." },
      { status: 400 },
    );
  }
  const pickupMoment = `${text("pickup_date")}T${text("pickup_time") || "00:00"}`;
  const dropoffMoment = `${text("dropoff_date")}T${text("dropoff_time") || "23:59"}`;
  if (dropoffMoment < pickupMoment) {
    return NextResponse.json(
      { error: "Izkraušanas datums un laiks nevar būt pirms uzkraušanas." },
      { status: 400 },
    );
  }

  const changes = {
    sender_type: senderType,
    sender_first_name: nullableText("sender_first_name"),
    sender_last_name: nullableText("sender_last_name"),
    sender_company_name: nullableText("sender_company_name"),
    sender_registration_number: nullableText("sender_registration_number"),
    sender_phone: text("sender_phone"),
    sender_address: nullableText("sender_address"),
    sender_email: nullableText("sender_email"),
    recipient_type: recipientType,
    recipient_first_name: nullableText("recipient_first_name"),
    recipient_last_name: nullableText("recipient_last_name"),
    recipient_company_name: nullableText("recipient_company_name"),
    recipient_registration_number: nullableText("recipient_registration_number"),
    recipient_phone: text("recipient_phone"),
    pickup_contact_name: text("pickup_contact_name"),
    pickup_contact_phone: text("pickup_contact_phone"),
    dropoff_contact_name: text("dropoff_contact_name"),
    dropoff_contact_phone: text("dropoff_contact_phone"),
    pickup_address: text("pickup_address"),
    pickup_lat: pickupLat,
    pickup_lng: pickupLng,
    pickup_date: text("pickup_date"),
    pickup_time: nullableText("pickup_time"),
    pickup_notes: text("pickup_notes"),
    dropoff_address: text("dropoff_address"),
    dropoff_lat: dropoffLat,
    dropoff_lng: dropoffLng,
    dropoff_date: text("dropoff_date"),
    dropoff_time: nullableText("dropoff_time"),
    dropoff_notes: text("dropoff_notes"),
    cargo_type: text("cargo_type"),
    additional_notes: text("additional_notes"),
    additional_dropoffs: additionalDropoffs,
    updated_at: new Date().toISOString(),
  };

  const { data: updatedRequest, error } = await adminClient
    .from("transport_requests")
    .update(changes)
    .eq("id", numericId)
    .select("*")
    .single();
  if (error || !updatedRequest) {
    return NextResponse.json({ error: "Pieteikumu neizdevās saglabāt." }, { status: 400 });
  }

  // Labošanā ievadītie jauni kravas veidi/svari ("Cits...") saglabājas tāpat kā jaunā pieteikumā.
  const newCategoryIds = await saveCustomCargoCategories(adminClient, payload.custom_cargo_categories);
  await saveCustomCargoWeights(adminClient, payload.custom_cargo_weights, newCategoryIds);

  let taskTitle = senderType === "company"
    ? shortPartnerName(text("sender_company_name"))
    : [text("sender_first_name"), text("sender_last_name")].filter(Boolean).join(" ");
  if (updatedRequest.partner_id) {
    const { data: partner } = await adminClient
      .from("partners")
      .select("display_name")
      .eq("id", updatedRequest.partner_id)
      .maybeSingle();
    const partnerDisplayName = String(partner?.display_name || "").trim();
    if (partnerDisplayName) taskTitle = partnerDisplayName;
  }
  const taskNote = buildTaskNote(text("cargo_type"), text("additional_notes"));
  const { data: linkedTask } = await adminClient
    .from("planned_tasks")
    .update({
      title: taskTitle,
      note: taskNote,
      scheduled_date: text("pickup_date"),
      scheduled_time: nullableText("pickup_time"),
      updated_at: new Date().toISOString(),
    })
    .eq("transport_request_id", numericId)
    .select("id, task_log_id")
    .maybeSingle();

  if (linkedTask?.id && profile?.role === "admin") {
    await adminClient
      .from("notification_queue")
      .update({ originated_by_admin: true })
      .is("sent_at", null)
      .like("url", `%&plannedTask=${linkedTask.id}`);
  }

  if (linkedTask?.task_log_id) {
    await adminClient
      .from("task_logs")
      .update({ title: taskTitle, notes: taskNote })
      .eq("id", linkedTask.task_log_id);
  }

  return NextResponse.json({ request: updatedRequest });
}
