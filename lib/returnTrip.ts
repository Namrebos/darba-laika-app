import { supabase } from "@/lib/supabaseClient";

type Stop = {
  address: string;
  lat: number;
  lng: number;
  contact_name: string;
  contact_phone: string;
  notes: string;
};

// Izveido atpakaļceļa pieteikumu no esoša pieteikuma: maršruts apgriezts
// (pēdējā izkraušana kļūst par uzkraušanu), krava, kontakti, piezīmes un bildes tās pašas.
export async function createReturnTrip(
  requestId: number,
  date: string,
  time: string,
  mode: "internal" | "partner_portal" = "internal",
) {
  const { data: sessionData } = await supabase.auth.getSession();
  const authorization = `Bearer ${sessionData.session?.access_token || ""}`;

  const sourceResponse = await fetch(`/api/transport-requests/${requestId}`, {
    headers: { Authorization: authorization },
  });
  const source = await sourceResponse.json().catch(() => ({}));
  if (!sourceResponse.ok || !source.request) {
    throw new Error(source.error || "Pieteikumu neizdevās ielādēt.");
  }
  const request = source.request as Record<string, unknown>;
  const text = (value: unknown) => String(value ?? "");

  const extra = Array.isArray(request.additional_dropoffs)
    ? (request.additional_dropoffs as Record<string, unknown>[])
    : [];
  const route: Stop[] = [
    { address: text(request.pickup_address), lat: Number(request.pickup_lat), lng: Number(request.pickup_lng), contact_name: text(request.pickup_contact_name), contact_phone: text(request.pickup_contact_phone), notes: text(request.pickup_notes) },
    { address: text(request.dropoff_address), lat: Number(request.dropoff_lat), lng: Number(request.dropoff_lng), contact_name: text(request.dropoff_contact_name), contact_phone: text(request.dropoff_contact_phone), notes: text(request.dropoff_notes) },
    ...extra.map((item) => ({ address: text(item.address), lat: Number(item.lat), lng: Number(item.lng), contact_name: text(item.contact_name), contact_phone: text(item.contact_phone), notes: text(item.notes) })),
  ].reverse();
  const [pickup, dropoff, ...more] = route;

  const payload = {
    partner_id: request.partner_id ?? null,
    recipient_same_as_sender: request.recipient_same_as_sender === true,
    sender_type: request.sender_type,
    sender_first_name: text(request.sender_first_name),
    sender_last_name: text(request.sender_last_name),
    sender_company_name: text(request.sender_company_name),
    sender_registration_number: text(request.sender_registration_number),
    sender_phone: text(request.sender_phone),
    sender_address: text(request.sender_address),
    sender_email: text(request.sender_email),
    recipient_type: request.recipient_type,
    recipient_first_name: text(request.recipient_first_name),
    recipient_last_name: text(request.recipient_last_name),
    recipient_company_name: text(request.recipient_company_name),
    recipient_registration_number: text(request.recipient_registration_number),
    recipient_phone: text(request.recipient_phone),
    pickup_address: pickup.address,
    pickup_lat: pickup.lat,
    pickup_lng: pickup.lng,
    pickup_contact_name: pickup.contact_name,
    pickup_contact_phone: pickup.contact_phone,
    pickup_notes: pickup.notes,
    pickup_date: date,
    pickup_time: time,
    dropoff_address: dropoff.address,
    dropoff_lat: dropoff.lat,
    dropoff_lng: dropoff.lng,
    dropoff_contact_name: dropoff.contact_name,
    dropoff_contact_phone: dropoff.contact_phone,
    dropoff_notes: dropoff.notes,
    dropoff_date: date,
    dropoff_time: "",
    additional_dropoffs: more.map((item) => ({ ...item, date, time: "" })),
    cargo_type: text(request.cargo_type),
    additional_notes: text(request.additional_notes),
    custom_cargo_categories: [],
    custom_cargo_weights: [],
  };

  const body = new FormData();
  body.set("mode", mode);
  body.set("payload", JSON.stringify(payload));
  const images = (source.images || []) as { url: string; fileName: string }[];
  for (const image of images) {
    if (!image.url) continue;
    const fileResponse = await fetch(image.url).catch(() => null);
    if (!fileResponse?.ok) continue;
    const blob = await fileResponse.blob();
    body.append("images", new File([blob], image.fileName, { type: blob.type }));
  }

  const response = await fetch("/api/transport-requests", {
    method: "POST",
    headers: { Authorization: authorization },
    body,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Atpakaļceļu neizdevās izveidot.");
}
