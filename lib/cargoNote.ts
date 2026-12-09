// Uzdevuma piezīmju teksts no pieteikuma: kravas veids, tad katra tehnika
// savā rindā (bez vārda "Krava:"), tad pārējās piezīmes.
// Pieteikumā (transport_requests.additional_notes) tehnika joprojām glabājas
// rindā "Krava: A; B", jo pēc tās formas atpazīst izvēlētās birkas.
export function buildTaskNote(cargoType: string, additionalNotes: string) {
  const lines = additionalNotes.trim().split("\n");
  const cargoLines = lines[0]?.startsWith("Krava: ")
    ? lines.shift()!.slice(7).split(";").map((item) => item.trim()).filter(Boolean)
    : [];
  return [cargoType.trim(), ...cargoLines, lines.join("\n").trim()]
    .filter(Boolean)
    .join("\n");
}
