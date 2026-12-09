// Meklēšana pa vārdiem: katram ierakstītajam vārdam jābūt atrodamam tekstā
// (jebkurā secībā). Skaitļos punkts un komats tiek uzskatīti par vienādiem,
// lai "5,5" atrod arī "5.5T" un otrādi.
function normalize(value: string) {
  return value
    .toLocaleLowerCase("lv")
    .replace(/(\d)\.(\d)/g, "$1,$2");
}

export function matchesSearch(text: string, query: string) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalize(text);
  return words.every((word) => haystack.includes(word));
}
