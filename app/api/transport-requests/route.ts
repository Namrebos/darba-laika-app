import { createHash, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";
import { isValidInternationalPhone } from "@/lib/phoneInput";
import { shortPartnerName } from "@/lib/partnerName";
import { buildTaskNote } from "@/lib/cargoNote";

const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validCoordinate(value: unknown, min: number, max: number) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max;
}

function cleanAdditionalDropoffs(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).map((entry) => {
    const item = (entry || {}) as Record<string, unknown>;
    return {
      address: cleanText(item.address, 250),
      lat: Number(item.lat),
      lng: Number(item.lng),
      contact_name: cleanText(item.contact_name, 120),
      contact_phone: cleanText(item.contact_phone, 30),
      date: cleanText(item.date, 10),
      time: cleanText(item.time, 5),
      notes: cleanText(item.notes, 500),
    };
  });
}

// Svari, ko lietotājs ierakstīja laukā "Cits", tiek pievienoti tehnikas
// vienībai (3. līmenis kravas veidos), lai nākamreiz tos var izvēlēties.
// Saglabā tikai kopā ar īstu pieteikumu, ne vairāk kā 5 vienā reizē.
// Jauni tehnikas veidi no "Cits" (2. līmenis zem kravas pamatveida).
// Atgriež pagaidu id -> īstais id, lai tiem piesaistītu arī jaunos svarus.
async function saveCustomCargoCategories(
  adminClient: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  value: unknown,
) {
  const idMap = new Map<number, number>();
  if (!Array.isArray(value)) return idMap;
  for (const entry of value.slice(0, 5)) {
    const item = (entry || {}) as Record<string, unknown>;
    const tempId = Number(item.temp_id);
    const parentId = Number(item.parent_id);
    const name = cleanText(item.name, 60).replace(/\s+/g, " ");
    if (!Number.isSafeInteger(tempId) || tempId >= 0 || !Number.isSafeInteger(parentId) || parentId <= 0 || !name) continue;
    const { data: parent } = await adminClient
      .from("cargo_types")
      .select("id, parent_id")
      .eq("id", parentId)
      .maybeSingle();
    if (!parent || parent.parent_id !== null) continue;
    const { data: siblings } = await adminClient
      .from("cargo_types")
      .select("id, name")
      .eq("parent_id", parentId);
    const existing = (siblings || []).find(
      (sibling) => String(sibling.name).toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"),
    );
    if (existing) {
      idMap.set(tempId, Number(existing.id));
      continue;
    }
    const { data: created } = await adminClient
      .from("cargo_types")
      .insert({ name, parent_id: parentId })
      .select("id")
      .single();
    if (created) idMap.set(tempId, Number(created.id));
  }
  return idMap;
}

async function saveCustomCargoWeights(
  adminClient: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  value: unknown,
  categoryIdMap = new Map<number, number>(),
) {
  if (!Array.isArray(value)) return;
  for (const entry of value.slice(0, 5)) {
    const item = (entry || {}) as Record<string, unknown>;
    const rawCategoryId = Number(item.category_id);
    const categoryId = categoryIdMap.get(rawCategoryId) ?? rawCategoryId;
    const name = cleanText(item.name, 30).replace(/\s+/g, " ").replace(/(\d),(\d)/g, "$1.$2");
    if (!Number.isSafeInteger(categoryId) || categoryId <= 0 || !name) continue;
    const { data: category } = await adminClient
      .from("cargo_types")
      .select("id, parent_id")
      .eq("id", categoryId)
      .maybeSingle();
    if (!category?.parent_id) continue;
    const { data: parent } = await adminClient
      .from("cargo_types")
      .select("parent_id")
      .eq("id", category.parent_id)
      .maybeSingle();
    if (!parent || parent.parent_id !== null) continue;
    const { data: siblings } = await adminClient
      .from("cargo_types")
      .select("name")
      .eq("parent_id", categoryId);
    const exists = (siblings || []).some(
      (sibling) => String(sibling.name).toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"),
    );
    if (exists) continue;
    await adminClient.from("cargo_types").insert({ name, parent_id: categoryId });
  }
}

function validDropoffOrder(input: Record<string, unknown>) {
  const pickupDate = cleanText(input.pickup_date, 10);
  const dropoffDate = cleanText(input.dropoff_date, 10);
  const pickupTime = cleanText(input.pickup_time, 5);
  const dropoffTime = cleanText(input.dropoff_time, 5);
  if (dropoffDate > pickupDate) return true;
  if (dropoffDate < pickupDate) return false;
  return !pickupTime || !dropoffTime || dropoffTime >= pickupTime;
}

function validatePayload(
  input: Record<string, unknown>,
  trustedPartnerRequest = false,
) {
  const senderType = input.sender_type;
  if (!["private", "company"].includes(String(senderType))) return false;
  const recipientType = input.recipient_type;
  if (!["private", "company"].includes(String(recipientType))) return false;

  const senderIdentity =
    senderType === "company"
      ? cleanText(input.sender_company_name, 120)
      : cleanText(input.sender_first_name, 60);
  const recipientIdentity =
    recipientType === "company"
      ? cleanText(input.recipient_company_name, 120)
      : cleanText(input.recipient_first_name, 60);
  const additionalDropoffs = cleanAdditionalDropoffs(input.additional_dropoffs);
  const validAdditionalDropoffs = additionalDropoffs.every((item) =>
    Boolean(
      item.address && item.date &&
      validCoordinate(item.lat, -90, 90) &&
      validCoordinate(item.lng, -180, 180) &&
      (!item.contact_phone || isValidInternationalPhone(item.contact_phone)),
    ),
  );
  return Boolean(
    senderIdentity &&
      recipientIdentity &&
      (trustedPartnerRequest || isValidInternationalPhone(input.sender_phone)) &&
      (trustedPartnerRequest || isValidInternationalPhone(input.recipient_phone)) &&
      cleanText(input.pickup_contact_name, 120) &&
      isValidInternationalPhone(input.pickup_contact_phone) &&
      cleanText(input.dropoff_contact_name, 120) &&
      isValidInternationalPhone(input.dropoff_contact_phone) &&
      cleanText(input.pickup_address, 250) &&
      cleanText(input.dropoff_address, 250) &&
      cleanText(input.pickup_date, 10) &&
      cleanText(input.dropoff_date, 10) &&
      cleanText(input.cargo_type, 500) &&
      validDropoffOrder(input) &&
      validCoordinate(input.pickup_lat, -90, 90) &&
      validCoordinate(input.pickup_lng, -180, 180) &&
      validCoordinate(input.dropoff_lat, -90, 90) &&
      validCoordinate(input.dropoff_lng, -180, 180) &&
      validAdditionalDropoffs
  );
}

export async function GET(request: NextRequest) {
  const adminClient = getSupabaseAdmin();
  const token = request.nextUrl.searchParams.get("token")?.trim() || "";
  if (!adminClient || !token) {
    return NextResponse.json({ valid: false }, { status: 400 });
  }

  const { data } = await adminClient
    .from("transport_request_links")
    .select("expires_at")
    .eq("token_hash", tokenHash(token))
    .is("submitted_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  return NextResponse.json({
    valid: Boolean(data),
    expiresAt: data?.expires_at || null,
  });
}

export async function POST(request: NextRequest) {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) {
    return NextResponse.json(
      { error: "Pieteikumu iesniegšana serverī nav konfigurēta." },
      { status: 500 },
    );
  }

  const formData = await request.formData();
  const internalRequest = formData.get("mode") === "internal";
  const partnerPortalRequest = formData.get("mode") === "partner_portal";
  const token = String(formData.get("token") || "").trim();
  const partnerToken = String(formData.get("partner_token") || "").trim();
  const payloadText = String(formData.get("payload") || "");
  if ((!internalRequest && !partnerPortalRequest && !token && !partnerToken) || !payloadText) {
    return NextResponse.json(
      { error: "Trūkst pieteikuma datu." },
      { status: 400 },
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(payloadText) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Pieteikuma dati nav derīgi." },
      { status: 400 },
    );
  }

  if (!validatePayload(payload, Boolean(partnerToken) || partnerPortalRequest || (internalRequest && Number(payload.partner_id) > 0))) {
    return NextResponse.json(
      { error: "Aizpildi visus obligātos laukus un atzīmē abas vietas kartē." },
      { status: 400 },
    );
  }

  const files = formData
    .getAll("images")
    .filter((item): item is File => item instanceof File && item.size > 0);
  if (
    files.length > 8 ||
    files.some(
      (file) => file.size > 10 * 1024 * 1024 || !allowedTypes.has(file.type),
    )
  ) {
    return NextResponse.json(
      { error: "Atļauti ne vairāk kā 8 attēli, katrs līdz 10 MB." },
      { status: 400 },
    );
  }

  const safePayload: Record<string, unknown> = {
    partner_id: null,
    sender_type: payload.sender_type,
    sender_first_name: cleanText(payload.sender_first_name, 60),
    sender_last_name: cleanText(payload.sender_last_name, 60),
    sender_company_name: cleanText(payload.sender_company_name, 120),
    sender_registration_number: cleanText(
      payload.sender_registration_number,
      30,
    ),
    sender_phone: cleanText(payload.sender_phone, 30),
    sender_address: cleanText(payload.sender_address, 250),
    sender_email: cleanText(payload.sender_email, 150),
    recipient_type: payload.recipient_type,
    recipient_first_name: cleanText(payload.recipient_first_name, 60),
    recipient_last_name: cleanText(payload.recipient_last_name, 60),
    recipient_company_name: cleanText(payload.recipient_company_name, 120),
    recipient_registration_number: cleanText(
      payload.recipient_registration_number,
      30,
    ),
    recipient_phone: cleanText(payload.recipient_phone, 30),
    pickup_contact_name: cleanText(payload.pickup_contact_name, 120),
    pickup_contact_phone: cleanText(payload.pickup_contact_phone, 30),
    dropoff_contact_name: cleanText(payload.dropoff_contact_name, 120),
    dropoff_contact_phone: cleanText(payload.dropoff_contact_phone, 30),
    pickup_address: cleanText(payload.pickup_address, 250),
    pickup_lat: Number(payload.pickup_lat),
    pickup_lng: Number(payload.pickup_lng),
    pickup_date: cleanText(payload.pickup_date, 10),
    pickup_time: cleanText(payload.pickup_time, 5),
    pickup_notes: cleanText(payload.pickup_notes, 500),
    dropoff_address: cleanText(payload.dropoff_address, 250),
    dropoff_lat: Number(payload.dropoff_lat),
    dropoff_lng: Number(payload.dropoff_lng),
    dropoff_date: cleanText(payload.dropoff_date, 10),
    dropoff_time: cleanText(payload.dropoff_time, 5),
    dropoff_notes: cleanText(payload.dropoff_notes, 500),
    cargo_type: cleanText(payload.cargo_type, 500),
    additional_notes: cleanText(payload.additional_notes, 500),
    additional_dropoffs: cleanAdditionalDropoffs(payload.additional_dropoffs),
  };

  let submissionSource: "admin" | "user" | "partner" | "unknown" = "unknown";

  let submissionTokenHash = token ? tokenHash(token) : "";
  if (internalRequest) {
    const bearer = request.headers.get("authorization");
    const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
    if (!accessToken) {
      return NextResponse.json({ error: "Nav autorizācijas." }, { status: 401 });
    }

    const { data: authData } = await adminClient.auth.getUser(accessToken);
    if (!authData.user) {
      return NextResponse.json({ error: "Nederīga sesija." }, { status: 401 });
    }

    const { data: profile } = await adminClient
      .from("profiles")
      .select("role, can_access_planned_tasks")
      .eq("id", authData.user.id)
      .single();
    if (
      profile?.role !== "admin" &&
      profile?.can_access_planned_tasks !== true
    ) {
      return NextResponse.json(
        { error: "Nav pieejas plānoto uzdevumu sadaļai." },
        { status: 403 },
      );
    }
    submissionSource = profile?.role === "admin" ? "admin" : "user";
    if (profile?.role === "admin") {
      const requestedPartnerId = Number(payload.partner_id);
      safePayload.partner_id = Number.isSafeInteger(requestedPartnerId) && requestedPartnerId > 0
        ? requestedPartnerId
        : null;
    }

    submissionTokenHash = tokenHash(randomBytes(32).toString("base64url"));
    const { error: linkError } = await adminClient
      .from("transport_request_links")
      .insert({
        token_hash: submissionTokenHash,
        created_by: authData.user.id,
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
    if (linkError) {
      return NextResponse.json(
        { error: "Braucienu neizdevās sagatavot." },
        { status: 500 },
      );
    }
  } else if (partnerPortalRequest) {
    const bearer = request.headers.get("authorization");
    const accessToken = bearer?.startsWith("Bearer ") ? bearer.slice(7) : "";
    const { data: authData } = await adminClient.auth.getUser(accessToken);
    if (!authData.user?.email_confirmed_at) {
      return NextResponse.json({ error: "Nav partnera pieejas." }, { status: 401 });
    }
    const { data: account } = await adminClient
      .from("partner_portal_accounts")
      .select("partner_id")
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (!account) return NextResponse.json({ error: "Nav partnera pieejas." }, { status: 403 });
    const portalPartnerId = Number((account as { partner_id: number }).partner_id);
    const { data: partner } = await adminClient
      .from("partners")
      .select("id, partner_type, first_name, last_name, company_name, registration_number, address, phone, email, profile_completed")
      .eq("id", portalPartnerId)
      .single();
    if (!partner?.profile_completed) {
      return NextResponse.json({ error: "Vispirms aizpildi partnera kartīti." }, { status: 400 });
    }
    submissionSource = "partner";
    safePayload.partner_id = partner.id;
    safePayload.sender_type = partner.partner_type;
    safePayload.sender_first_name = partner.partner_type === "private" ? partner.first_name || "" : "";
    safePayload.sender_last_name = partner.partner_type === "private" ? partner.last_name || "" : "";
    safePayload.sender_company_name = partner.partner_type === "company" ? partner.company_name || "" : "";
    safePayload.sender_registration_number = partner.partner_type === "company" ? partner.registration_number || "" : "";
    safePayload.sender_phone = partner.phone || safePayload.sender_phone;
    safePayload.sender_address = partner.address;
    safePayload.sender_email = partner.email || "";

    submissionTokenHash = tokenHash(randomBytes(32).toString("base64url"));
    const { error: linkError } = await adminClient.from("transport_request_links").insert({
      token_hash: submissionTokenHash,
      created_by: authData.user.id,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
    if (linkError) {
      return NextResponse.json({ error: "Braucienu neizdevās sagatavot." }, { status: 500 });
    }
  } else if (partnerToken) {
    submissionSource = "partner";
    const { data: partnerLink } = await adminClient
      .from("partner_request_links")
      .select("partner_id, created_by")
      .eq("token_hash", tokenHash(partnerToken))
      .eq("active", true)
      .maybeSingle();
    if (!partnerLink) {
      return NextResponse.json({ error: "Partnera pieteikuma saite nav derīga." }, { status: 400 });
    }
    const persistentLink = partnerLink as { partner_id: number; created_by: string };
    const { data: partner } = await adminClient
      .from("partners")
      .select("id, partner_type, first_name, last_name, company_name, registration_number, address, phone, email")
      .eq("id", persistentLink.partner_id)
      .single();
    if (!partner) {
      return NextResponse.json({ error: "Partneris vairs nav pieejams." }, { status: 400 });
    }
    safePayload.partner_id = partner.id;
    safePayload.sender_type = partner.partner_type;
    safePayload.sender_first_name = partner.partner_type === "private" ? partner.first_name || "" : "";
    safePayload.sender_last_name = partner.partner_type === "private" ? partner.last_name || "" : "";
    safePayload.sender_company_name = partner.partner_type === "company" ? partner.company_name || "" : "";
    safePayload.sender_registration_number = partner.partner_type === "company" ? partner.registration_number || "" : "";
    safePayload.sender_phone = partner.phone || safePayload.sender_phone;
    safePayload.sender_address = partner.address;
    safePayload.sender_email = partner.email || "";

    submissionTokenHash = tokenHash(randomBytes(32).toString("base64url"));
    const { error: linkError } = await adminClient.from("transport_request_links").insert({
      token_hash: submissionTokenHash,
      created_by: persistentLink.created_by,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
    if (linkError) {
      return NextResponse.json({ error: "Braucienu neizdevās sagatavot." }, { status: 500 });
    }
  }

  if (Boolean(partnerToken) || partnerPortalRequest || payload.recipient_same_as_sender === true) {
    safePayload.recipient_type = safePayload.sender_type;
    safePayload.recipient_first_name = safePayload.sender_first_name;
    safePayload.recipient_last_name = safePayload.sender_last_name;
    safePayload.recipient_company_name = safePayload.sender_company_name;
    safePayload.recipient_registration_number = safePayload.sender_registration_number;
    safePayload.recipient_phone = safePayload.sender_phone;
  }

  let taskDisplayName = safePayload.sender_type === "company"
    ? shortPartnerName(String(safePayload.sender_company_name || ""))
    : [safePayload.sender_first_name, safePayload.sender_last_name]
        .map((value) => String(value || "").trim())
        .filter(Boolean)
        .join(" ");
  const partnerId = Number(safePayload.partner_id);
  if (Number.isSafeInteger(partnerId) && partnerId > 0) {
    const { data: partner } = await adminClient
      .from("partners")
      .select("display_name")
      .eq("id", partnerId)
      .maybeSingle();
    taskDisplayName = String(partner?.display_name || taskDisplayName).trim();
  }

  const { data, error } = await adminClient.rpc("submit_transport_request", {
    target_token_hash: submissionTokenHash,
    payload: safePayload,
  });
  const submission = data as
    | { request_id?: number; planned_task_id?: number }
    | null;

  if (error || !submission?.request_id) {
    return NextResponse.json(
      {
        error: error?.message.includes("INVALID_REQUEST_LINK")
          ? "Pieteikuma saite nav derīga, ir izmantota vai tai beidzies termiņš."
          : "Pieteikumu neizdevās saglabāt.",
      },
      { status: 400 },
    );
  }

  const newCategoryIds = await saveCustomCargoCategories(adminClient, payload.custom_cargo_categories);
  await saveCustomCargoWeights(adminClient, payload.custom_cargo_weights, newCategoryIds);

  // Older database versions derived the recipient from the drop-off contact.
  // Persist the actual recipient sent by the form so delivery notes never use
  // the contact person in place of the customer/recipient.
  const { error: recipientUpdateError } = await adminClient
    .from("transport_requests")
    .update({
      submission_source: submissionSource,
      recipient_type: safePayload.recipient_type,
      recipient_first_name: safePayload.recipient_first_name,
      recipient_last_name: safePayload.recipient_last_name,
      recipient_company_name: safePayload.recipient_company_name,
      recipient_registration_number: safePayload.recipient_registration_number,
      recipient_phone: safePayload.recipient_phone,
      additional_dropoffs: safePayload.additional_dropoffs,
    })
    .eq("id", submission.request_id);
  if (recipientUpdateError) {
    return NextResponse.json(
      { error: "Brauciens izveidots, bet saņēmēja datus neizdevās saglabāt." },
      { status: 500 },
    );
  }

  if (submission.planned_task_id) {
    await adminClient
      .from("planned_tasks")
      .update({ note: buildTaskNote(String(safePayload.cargo_type || ""), String(safePayload.additional_notes || "")) })
      .eq("id", submission.planned_task_id);
  }

  if (taskDisplayName) {
    const titleUpdates = [
      adminClient
        .from("notification_queue")
        .update({
          title: `Jauns brauciens: ${taskDisplayName}`,
          originated_by_admin: submissionSource === "admin",
        })
        .eq("url", `/planned-tasks?transportRequest=${submission.request_id}`),
    ];
    if (submission.planned_task_id) {
      titleUpdates.push(
        adminClient
        .from("planned_tasks")
        .update({ title: taskDisplayName })
        .eq("id", submission.planned_task_id),
      );
    }
    await Promise.all(titleUpdates);
  }

  let skippedImages = 0;
  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const storagePath = `${submission.request_id}/${randomBytes(16).toString("hex")}.${extension}`;
    const { error: uploadError } = await adminClient.storage
      .from("transport-request-images")
      .upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadError) {
      skippedImages += 1;
      continue;
    }

    const { error: imageError } = await adminClient
      .from("transport_request_images")
      .insert({
        request_id: submission.request_id,
        storage_path: storagePath,
        file_name: cleanText(file.name, 180) || "attels",
      });
    if (imageError) {
      skippedImages += 1;
      await adminClient.storage
        .from("transport-request-images")
        .remove([storagePath]);
    }
  }

  return NextResponse.json({
    success: true,
    skippedImages,
  });
}
