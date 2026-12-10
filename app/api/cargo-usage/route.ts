import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";

// Cik reizes katrs kravas veids, tehnikas vienība un svars izmantots
// pieteikumos. Atgriež tikai skaitus pēc cargo_types id (bez pieteikumu datiem),
// lai formā sarakstus var kārtot: biežāk lietotie augšā.
export const revalidate = 86400; // skaitīšana ne biežāk kā reizi diennaktī

type CargoTypeRow = { id: number; name: string; parent_id: number | null };

export async function GET() {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) return NextResponse.json({ counts: {} });

  const [{ data: types }, { data: requests }] = await Promise.all([
    adminClient.from("cargo_types").select("id, name, parent_id"),
    adminClient
      .from("transport_requests")
      .select("cargo_type, additional_notes")
      .order("created_at", { ascending: false })
      .limit(3000),
  ]);
  const rows = (types || []) as CargoTypeRow[];
  const lower = (value: string) => value.trim().toLocaleLowerCase("lv");
  const counts: Record<number, number> = {};
  const add = (id: number) => { counts[id] = (counts[id] || 0) + 1; };

  for (const request of requests || []) {
    const cargoType = lower(String(request.cargo_type || "").split(":")[0]);
    const top = rows.find((row) => row.parent_id === null && lower(row.name) === cargoType);
    if (!top) continue;
    add(top.id);
    const firstLine = String(request.additional_notes || "").split("\n")[0];
    if (!firstLine.startsWith("Krava: ")) continue;
    const categories = rows
      .filter((row) => row.parent_id === top.id)
      .sort((left, right) => right.name.length - left.name.length);
    for (const detail of firstLine.slice(7).split(";").map(lower).filter(Boolean)) {
      const category = categories.find((row) => detail === lower(row.name) || detail.startsWith(`${lower(row.name)} `));
      if (!category) continue;
      add(category.id);
      const weightName = detail.slice(category.name.trim().length).trim();
      const normalize = (value: string) => lower(value).replace(/(\d),(\d)/g, "$1.$2");
      const weight = rows.find((row) => row.parent_id === category.id && normalize(row.name) === normalize(weightName));
      if (weight) add(weight.id);
    }
  }
  return NextResponse.json({ counts });
}
