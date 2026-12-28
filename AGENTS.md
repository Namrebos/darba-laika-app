# AI aģentu un izstrādes darba kārtība

## Pirms darba

1. Izlasīt INDEX.md un TODO.md un uzdevumam būtiskos DECISIONS.md un ARCHITECTURE.md.
2. Noskaidrot konkrēto TODO ID, sagaidāmo rezultātu un pašreizējo stāvokli. Neveidot otru kanonisko TODO.
3. Ievērot esošās vienošanās; neskaidras produkta prasības precizēt, nevis izdomāt.
4. Izmaiņas sagatavot atsevišķā zarā pēc vienošanās par uzdevumu; izvairīties no nesaistītiem labojumiem.

## Darba gaitā

- Statusus virzīt atbilstoši TODO noteikumiem. Vienlaikus viens galvenais izstrādes uzdevums.
- Neatzīmēt darbu Pabeigts bez pārbaudes un, ja nepieciešams, publicēšanas main.
- Datubāzes izmaiņas fiksēt migrācijās un pārbaudīt pirms produkcijas izmaiņām.
- Nekad neievietot Git atslēgas, paroles, klientu vai darbinieku privātos datus.
- Nemainīt produkcijas datus, piekļuves politikas vai izvietošanu bez atbilstošas atļaujas.

## Pirms uzdevuma nodošanas

Dokumentācija ir daļa no izpildes, nevis vēlāk atliekams darbs. Pārskatīt visus sešus failus un aktualizēt tikai tos, kurus izmaiņas skar.

| Fails | Kad aktualizēt |
| --- | --- |
| INDEX.md | Mainās projekta kopējais pārskats vai orientieri |
| TODO.md | Uzdevums, prasība, prioritāte vai statusa pāreja |
| CHANGELOG.md | Lietotājam vai uzturētājam būtiska izmaiņa; norādīt pārbaudes stāvokli |
| DECISIONS.md | Apstiprināts būtisks produkta vai tehniskais lēmums |
| ARCHITECTURE.md | Mainās moduļi, datu modelis, integrācijas vai sistēmas uzbūve |
| AGENTS.md | Mainās apstiprinātie darba noteikumi |

Pārbaudīt diff, veikt uzdevumam atbilstošus testus un ziņot par faktisko rezultātu, neizpildītām pārbaudēm un atlikušajiem riskiem. Čatā iegūtos būtiskos rezultātus pārnest dokumentācijā pirms arhivēšanas.
