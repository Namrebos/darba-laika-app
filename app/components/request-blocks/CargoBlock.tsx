"use client";

import { useEffect, useState } from "react";
import { FieldLabel } from "@/app/components/request-blocks/PartyBlock";
import { supabase } from "@/lib/supabaseClient";

/**
 * 4. bloks "Krava": kravas veids + tehnikas birkas ar svariem, "Cits..." jauniem
 * veidiem un svariem. Kopīgs jaunajai formai un labošanas logam.
 * Stāvoklis dzīvo āķī useCargoPicker, lai forma var to nolasīt nosūtot.
 */

const defaultCargoTypes = [
  "Būvmateriāli",
  "Lauksaimniecības tehnika",
  "Celtniecības tehnika",
  "Automašīna",
];

export type CargoTypeOption = { id: number; name: string; parent_id: number | null };
export type CustomCargoWeight = { category_id: number; category_name: string; name: string };
// Jauns tehnikas veids no "Cits": pagaidu id ir negatīvs, īsto piešķir serveris.
export type CustomCargoCategory = { temp_id: number; parent_id: number; name: string };

export function parseCargoValue(value: string) {
  const [type, details = ""] = value.split(":", 2);
  return {
    type: type.trim(),
    details: details.split(";").map((item) => item.trim()).filter(Boolean),
  };
}

export const cargoDetailsPrefix = "Krava: ";

export function parseCargoNotes(value: string) {
  const lines = value.split("\n");
  if (!lines[0]?.startsWith(cargoDetailsPrefix)) return { details: [] as string[], notes: value };
  return {
    details: lines[0].slice(cargoDetailsPrefix.length).split(";").map((item) => item.trim()).filter(Boolean),
    notes: lines.slice(1).join("\n").trim(),
  };
}

export function useCargoPicker(cargoType: string) {
  const [customCargo, setCustomCargo] = useState("");
  const [selectedCargoDetails, setSelectedCargoDetails] = useState<string[]>([]);
  const [pickerCategoryId, setPickerCategoryId] = useState("");
  const [pendingCargoIndex, setPendingCargoIndex] = useState<number | null>(null);
  const [customWeightOpen, setCustomWeightOpen] = useState(false);
  const [customWeightInput, setCustomWeightInput] = useState("");
  const [customCargoWeights, setCustomCargoWeights] = useState<CustomCargoWeight[]>([]);
  const [cargoUsage, setCargoUsage] = useState<Record<number, number>>({});
  const [customCargoCategories, setCustomCargoCategories] = useState<CustomCargoCategory[]>([]);
  const [customCategoryOpen, setCustomCategoryOpen] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState("");
  const [cargoTypes, setCargoTypes] = useState<CargoTypeOption[]>(
    defaultCargoTypes.map((name, index) => ({ id: -(index + 1), name, parent_id: null })),
  );

  useEffect(() => {
    async function loadCargoTypes() {
      const { data, error: cargoTypesError } = await supabase
        .from("cargo_types")
        .select("id, name, parent_id")
        .order("name");
      if (!cargoTypesError && data && data.length > 0) {
        setCargoTypes(data as CargoTypeOption[]);
      }
      try {
        const usageResponse = await fetch("/api/cargo-usage");
        const usage = await usageResponse.json();
        if (usage?.counts && typeof usage.counts === "object") setCargoUsage(usage.counts as Record<number, number>);
      } catch {
        // Ja skaitus neizdodas ielādēt, saraksts paliek alfabētiskā secībā.
      }
    }
    void loadCargoTypes();
  }, []);

  // Biežāk lietotie augšā, pārējie alfabētiski.
  const byUsage = <T extends { id: number; name: string }>(items: T[]) => [...items].sort((left, right) =>
    (cargoUsage[right.id] || 0) - (cargoUsage[left.id] || 0) || left.name.localeCompare(right.name, "lv"));
  const topCargoTypes = byUsage(cargoTypes.filter((item) => item.parent_id === null));
  const selectedCargoParent = topCargoTypes.find((item) => item.name === cargoType);
  const cargoCategories = selectedCargoParent
    ? [
        ...byUsage(cargoTypes.filter((item) => item.parent_id === selectedCargoParent.id)),
        ...customCargoCategories
          .filter((item) => item.parent_id === selectedCargoParent.id)
          .map((item) => ({ id: item.temp_id, name: item.name, parent_id: item.parent_id })),
      ]
    : [];
  const resolvedCargoType = () => {
    if (cargoType === "Cits") return customCargo.trim();
    return cargoType.trim();
  };
  const effectiveCargoDetails = () => selectedCargoDetails.filter(Boolean);
  const cargoSelectionComplete = () => Boolean(
    resolvedCargoType() && (cargoCategories.length === 0 || effectiveCargoDetails().length > 0),
  );
  // Izvēlētā tehnika ir birkas augšā. Izvēloties tehniku, birka "Ekskavators"
  // parādās uzreiz; izvēloties svaru, tā kļūst par "Ekskavators 3.0T", un
  // izvēle sākas no jauna. Svars nav obligāts. Var pievienot vairākas, arī vienādas.
  const pickerCategory = cargoCategories.find((item) => String(item.id) === pickerCategoryId);
  const weightsForCategory = (category: CargoTypeOption) => [
    ...cargoTypes.filter((item) => item.parent_id === category.id).map((item) => item.name),
    ...customCargoWeights.filter((item) => item.category_id === category.id).map((item) => item.name),
  ];
  const resetCargoPicker = () => {
    setPickerCategoryId("");
    setPendingCargoIndex(null);
    setCustomWeightOpen(false);
    setCustomWeightInput("");
  };
  const pickCargoCategory = (categoryId: string, newCategory?: CargoTypeOption) => {
    if (categoryId === "__new__") {
      setCustomCategoryOpen(true);
      setCustomCategoryInput("");
      setPickerCategoryId("");
      setPendingCargoIndex(null);
      return;
    }
    setCustomCategoryOpen(false);
    const category = newCategory || cargoCategories.find((item) => String(item.id) === categoryId);
    setCustomWeightOpen(false);
    setCustomWeightInput("");
    if (!category) {
      setPickerCategoryId("");
      setPendingCargoIndex(null);
      return;
    }
    setPickerCategoryId(categoryId);
    // Katra tehnikas izvēle pievieno jaunu birku (iepriekšējā paliek bez svara).
    setPendingCargoIndex(selectedCargoDetails.length);
    setSelectedCargoDetails((current) => [...current, category.name]);
  };
  const addCargoDetail = (category: CargoTypeOption, weight: string) => {
    const label = `${category.name} ${weight}`;
    setSelectedCargoDetails((current) => pendingCargoIndex !== null && pendingCargoIndex < current.length
      ? current.map((item, index) => index === pendingCargoIndex ? label : item)
      : [...current, label]);
    resetCargoPicker();
  };
  const removeCargoDetail = (index: number) => {
    setSelectedCargoDetails((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (pendingCargoIndex === index) resetCargoPicker();
    else if (pendingCargoIndex !== null && index < pendingCargoIndex) setPendingCargoIndex(pendingCargoIndex - 1);
  };
  const addCustomCategory = () => {
    if (!selectedCargoParent) return;
    const name = customCategoryInput.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!name) return;
    const existing = cargoCategories.find((item) => item.name.toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"));
    if (existing) {
      pickCargoCategory(String(existing.id), existing);
      return;
    }
    const tempId = -1000 - customCargoCategories.length - 1;
    const created = { id: tempId, name: name.charAt(0).toLocaleUpperCase("lv") + name.slice(1), parent_id: selectedCargoParent.id };
    setCustomCargoCategories((current) => [...current, { temp_id: tempId, parent_id: selectedCargoParent.id, name: created.name }]);
    pickCargoCategory(String(tempId), created);
  };
  const addCustomWeight = (category: CargoTypeOption) => {
    const name = customWeightInput.trim().replace(/\s+/g, " ").replace(/(\d),(\d)/g, "$1.$2").slice(0, 30);
    if (!name) return;
    const existing = weightsForCategory(category).find((item) => item.toLocaleLowerCase("lv") === name.toLocaleLowerCase("lv"));
    if (!existing) {
      setCustomCargoWeights((current) => [...current, { category_id: category.id, category_name: category.name, name }]);
    }
    addCargoDetail(category, existing || name);
  };

  return {
    customCargo,
    setCustomCargo,
    selectedCargoDetails,
    setSelectedCargoDetails,
    pickerCategoryId,
    setPickerCategoryId,
    pendingCargoIndex,
    setPendingCargoIndex,
    customWeightOpen,
    setCustomWeightOpen,
    customWeightInput,
    setCustomWeightInput,
    customCargoWeights,
    setCustomCargoWeights,
    cargoUsage,
    setCargoUsage,
    customCargoCategories,
    setCustomCargoCategories,
    customCategoryOpen,
    setCustomCategoryOpen,
    customCategoryInput,
    setCustomCategoryInput,
    cargoTypes,
    setCargoTypes,
    topCargoTypes,
    selectedCargoParent,
    cargoCategories,
    resolvedCargoType,
    effectiveCargoDetails,
    cargoSelectionComplete,
    pickerCategory,
    weightsForCategory,
    resetCargoPicker,
    pickCargoCategory,
    addCargoDetail,
    removeCargoDetail,
    addCustomCategory,
    addCustomWeight,
  };
}

export type CargoPicker = ReturnType<typeof useCargoPicker>;

export function CargoFields({
  picker,
  cargoType,
  onCargoTypeChange,
}: {
  picker: CargoPicker;
  cargoType: string;
  onCargoTypeChange: (value: string) => void;
}) {
  const {
    customCargo, setCustomCargo, selectedCargoDetails, setSelectedCargoDetails, pickerCategoryId, pendingCargoIndex, customWeightOpen, setCustomWeightOpen, customWeightInput, setCustomWeightInput, setCustomCargoWeights, setCustomCargoCategories, customCategoryOpen, setCustomCategoryOpen, customCategoryInput, setCustomCategoryInput, topCargoTypes, cargoCategories, pickerCategory, weightsForCategory, resetCargoPicker, pickCargoCategory, addCargoDetail, removeCargoDetail, addCustomCategory, addCustomWeight,
  } = picker;
  return (
    <>
              <FieldLabel required>Kravas veids</FieldLabel>
              <select value={cargoType} onChange={(event) => { onCargoTypeChange(event.target.value); setSelectedCargoDetails([]); setCustomCargo(""); setCustomCargoWeights([]); setCustomCargoCategories([]); setCustomCategoryOpen(false); resetCargoPicker(); }} className="form-input">
                <option value="">Izvēlieties</option>
                {topCargoTypes.map((type) => <option key={type.id} value={type.name}>{type.name}</option>)}
                <option value="Cits">Cits...</option>
              </select>
              {cargoCategories.length > 0 && <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                {selectedCargoDetails.some(Boolean) && <div className="flex flex-wrap gap-2">{selectedCargoDetails.map((detail, index) => detail && <button key={`${detail}-${index}`} type="button" onClick={() => removeCargoDetail(index)} className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800" aria-label={`Noņemt ${detail}`}>{detail} ×</button>)}</div>}
                <label><span className="mb-1 block text-sm font-semibold text-slate-700">{selectedCargoDetails.some(Boolean) && pendingCargoIndex === null ? "Pievienot vēl tehniku" : "Tehnikas vienība"}</span><select value={customCategoryOpen ? "__new__" : pickerCategoryId} onChange={(event) => pickCargoCategory(event.target.value)} className="form-input"><option value="">Izvēlieties</option>{cargoCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="__new__">Cits...</option></select></label>
                {customCategoryOpen && <div className="flex gap-2"><input value={customCategoryInput} onChange={(event) => setCustomCategoryInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomCategory(); } }} className="form-input flex-1" placeholder="Ierakstiet tehnikas veidu, piem., Teleskopiskais iekrāvējs" maxLength={60} autoFocus /><button type="button" onClick={addCustomCategory} disabled={!customCategoryInput.trim()} className="rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Pievienot</button></div>}
                {pickerCategory && <fieldset><div className="mb-1 flex items-center justify-between gap-2"><legend className="text-sm font-semibold text-slate-700">Precīzs svars <span className="font-normal text-slate-500">(nav obligāts)</span></legend><button type="button" onClick={resetCargoPicker} className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100">Gatavs</button></div><div className="grid gap-1 sm:grid-cols-2">{weightsForCategory(pickerCategory).map((option) => <label key={option} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" checked={false} onChange={() => addCargoDetail(pickerCategory, option)} className="h-5 w-5 rounded border-slate-300 text-blue-600" /><span className="text-sm">{option}</span></label>)}<label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" checked={customWeightOpen} onChange={() => { setCustomWeightOpen((open) => !open); setCustomWeightInput(""); }} className="h-5 w-5 rounded border-slate-300 text-blue-600" /><span className="text-sm">Cits</span></label></div>{customWeightOpen && <div className="mt-2 flex gap-2"><input value={customWeightInput} onChange={(event) => setCustomWeightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomWeight(pickerCategory); } }} className="form-input flex-1" placeholder="Ierakstiet svaru, piem., 4T" maxLength={30} autoFocus /><button type="button" onClick={() => addCustomWeight(pickerCategory)} disabled={!customWeightInput.trim()} className="rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Pievienot</button></div>}</fieldset>}
              </div>}
              {cargoType === "Cits" && <input value={customCargo} onChange={(event) => setCustomCargo(event.target.value)} className="form-input" placeholder="Ierakstiet kravas veidu" maxLength={200} />}
    </>
  );
}
