// Uzdevuma piezīmju teksts no pieteikuma: katra izvēlētā tehnika savā rindā
// (bez vārda "Krava:"), tad pārējās piezīmes. Kravas veidu (piem.
// "Celtniecības tehnika") raksta tikai tad, ja nav ne izvēlētas tehnikas,
// ne citu piezīmju;
// aizvērtajā kartītē kravas veids tik un tā redzams no pieteikuma.
// Pieteikumā (transport_requests.additional_notes) tehnika joprojām glabājas
// rindā "Krava: A; B", jo pēc tās formas atpazīst izvēlētās birkas.
export function buildTaskNote(cargoType: string, additionalNotes: string) {
  const lines = additionalNotes.trim().split("\n");
  const cargoLines = lines[0]?.startsWith("Krava: ")
    ? lines.shift()!.slice(7).split(";").map((item) => item.trim()).filter(Boolean)
    : [];
  const otherNotes = lines.join("\n").trim();
  const heading = cargoLines.length > 0 || otherNotes ? [] : [cargoType.trim()];
  return [...heading, ...cargoLines, otherNotes]
    .filter(Boolean)
    .join("\n");
}
