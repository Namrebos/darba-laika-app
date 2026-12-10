// Uzdevuma piezīmju teksts no pieteikuma: katra izvēlētā tehnika savā rindā
// (bez vārda "Krava:"), tad pārējās piezīmes. Kravas veidu (piem.
// "Celtniecības tehnika") raksta tikai tad, ja konkrēta tehnika nav izvēlēta;
// aizvērtajā kartītē kravas veids tik un tā redzams no pieteikuma.
// Pieteikumā (transport_requests.additional_notes) tehnika joprojām glabājas
// rindā "Krava: A; B", jo pēc tās formas atpazīst izvēlētās birkas.
export function buildTaskNote(cargoType: string, additionalNotes: string) {
  const lines = additionalNotes.trim().split("\n");
  const cargoLines = lines[0]?.startsWith("Krava: ")
    ? lines.shift()!.slice(7).split(";").map((item) => item.trim()).filter(Boolean)
    : [];
  const heading = cargoLines.length > 0 ? [] : [cargoType.trim()];
  return [...heading, ...cargoLines, lines.join("\n").trim()]
    .filter(Boolean)
    .join("\n");
}
