export function shortAddress(value: string | null | undefined) {
  return String(value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !/^LV-\d{4}$/i.test(part))
    .filter((part) => !/^(Latvija|Latvia)$/i.test(part))
    .join(", ");
}

const DROP_PART = [
  /^LV-?\d{4}\b/i, // pasta indekss (arī "Lv-4729 70")
  /^\d{4}$/,
  /^(Latvija|Latvia)$/i,
  /\bpagasts$/i,
  /\bpag\.?$/i,
  /\bnovads$/i,
  /\bnov\.?$/i,
  /\s[—–-]\s/, // ceļu nosaukumi, piem. "Naukšēni - Piksāri - Veckārķi"
];

const STREET_PART = /\d|\b(iela|ceļš|prospekts|bulvāris|gatve|laukums|šoseja)\b/i;

function cleanPart(part: string) {
  return part.replace(/\s+iela\b/gi, "").replace(/\s+/g, " ").trim();
}

/**
 * Ļoti īsa adrese aizvērtajām kartiņām: pirmā daļa (objekts vai iela ar numuru)
 * + pilsēta/vieta. Bez pagastiem, novadiem, indeksiem, valsts un vārda "iela".
 * Saglabātā pilnā adrese netiek mainīta.
 */
const AREA_PART = /\b(pagasts|pag\.?|novads|nov\.?)$/i;

export function compactAddress(value: string | null | undefined) {
  const allParts = String(value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const parts = allParts.filter((part) => !DROP_PART.some((pattern) => pattern.test(part)));
  if (parts.length === 0) return "";

  const [first, ...rest] = parts;
  const same = (part: string) =>
    part.toLocaleLowerCase("lv-LV") === first.toLocaleLowerCase("lv-LV");
  // Vieta: pilsēta/ciems; ja tādas nav, tad pagasts vai novads (saīsināti), lai saprot, kur tas ir.
  const area = allParts.find((part) => AREA_PART.test(part));
  const place =
    rest.find((part) => !STREET_PART.test(part) && !same(part)) ||
    (area && !same(area)
      ? area.replace(/\s+pagasts$/i, " pag.").replace(/\s+novads$/i, " nov.")
      : undefined);
  return [first, place].filter(Boolean).map((part) => cleanPart(part!)).join(", ");
}
