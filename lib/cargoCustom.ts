import type { getSupabaseAdmin } from "@/lib/supabaseServerAdmin";

// Kopīgs jauna pieteikuma (POST) un labošanas (PUT) maršrutam:
// saglabā kravas veidus un svarus, kas ievadīti laukā "Cits...".

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

// Svari, ko lietotājs ierakstīja laukā "Cits", tiek pievienoti tehnikas
// vienībai (3. līmenis kravas veidos), lai nākamreiz tos var izvēlēties.
// Saglabā tikai kopā ar īstu pieteikumu, ne vairāk kā 5 vienā reizē.
// Jauni tehnikas veidi no "Cits" (2. līmenis zem kravas pamatveida).
// Atgriež pagaidu id -> īstais id, lai tiem piesaistītu arī jaunos svarus.
export async function saveCustomCargoCategories(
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

export async function saveCustomCargoWeights(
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
