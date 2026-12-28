# Darba laika app — centrālais TODO

Šis ir vienīgais aktuālais aplikācijas darbu saraksts. Projekta pārskats ir [INDEX.md](INDEX.md), darba un dokumentācijas uzturēšanas noteikumi — [AGENTS.md](AGENTS.md). Darbi ir sadalīti divās neatkarīgās plūsmās:

1. **Attīstība/uzlabojumi** — jaunas funkcijas un esošās aplikācijas pilnveidošana.
2. **Fix/kļūdu labojumi** — testējot vai ikdienas darbā atrastas kļūdas.

## Darba kārtība

Katru darbu abās plūsmās virzām secīgi: **Jauns → Plānots → Procesā → Testēšanā → Pabeigts**.

- Vienlaikus izstrādē ir viens galvenais darbs.
- Jaunu funkciju vai ideju pievienojam sadaļā **Attīstība/uzlabojumi**.
- Nepareizu aplikācijas darbību pievienojam sadaļā **Fix/kļūdu labojumi**.
- Pirms izstrādes vienojamies par rezultātu un pārvietojam darbu uz **Procesā**.
- Darbu atzīmējam kā pabeigtu tikai pēc pārbaudes testa versijā un, ja nepieciešams, publicēšanas `main` zarā.

---

# Attīstība/uzlabojumi

## Jauns

Šeit pievienojam jaunas idejas un uzlabojumus, kuriem vēl nav noteikta prioritāte.

### A-008 — Publiskā uzņēmuma mājaslapa

Mērķis: informatīva uzņēmuma mājaslapa ar autoservisa un transporta pakalpojumiem, autoparka profiliem, vizualizācijām, galeriju un klientu pieteikumiem esošajā sistēmā.

- [ ] Precizēt mājaslapas saturu un struktūru.
- [ ] Sagatavot pārbaudītus transportlīdzekļu parametrus un vizuālos materiālus.
- [ ] Precizēt pieteikumu integrāciju un piekļuvi esošajai lietotnei.
- [ ] Vienoties par izstrādes prioritāti un apjomu.

Detalizētā koncepcija: [WEBSITE.md](WEBSITE.md). Prioritāte un termiņš vēl nav noteikti.

## Plānots — prioritārā secībā

### A-001 — Kravas veida precizēšana un meklēšanas uzlabošana

Mērķis: kravas veida informācija ir pietiekami precīza, lai meklēšanā varētu ātri un droši atrast vajadzīgo uzdevumu vai braucienu.

- [ ] Vienoties par laukiem un ievades principu.
- [ ] Precizēt un standartizēt kravas veidu nosaukumus.
- [ ] Uzlabot meklēšanu pēc kravas veida un ar to saistītiem vārdiem.
- [ ] Nodrošināt vienādu attēlojumu pieteikumā, kartītēs, meklēšanā un pavadzīmē.

### A-002 — Drošības pārbaudes

Mērķis: pārliecināties, ka lietotāji, partneru publiskās saites un pavadzīmju parakstīšanas saites var piekļūt tikai atļautajiem datiem un darbībām.

- [ ] Pārbaudīt lietotāju lomas un sadaļu piekļuves tiesības.
- [ ] Pārbaudīt Supabase RLS politikas un servera API autorizāciju.
- [ ] Pārbaudīt partneru pieteikumu saišu deaktivizēšanu un atjaunošanu.
- [ ] Pārbaudīt attālinātās pavadzīmes parakstīšanas saites.
- [ ] Pārbaudīt failu, attēlu un personas datu pieejamību.

### A-004 — Pieteikumu izveides statistika

Mērķis: administrators var apskatīt statistiku par izveidotajiem pieteikumiem un to avotiem.

- [ ] Izveidot statistiku par izveidotajiem pieteikumiem un to avotiem (pagaidām atlikts).

### A-005 — Aplikācijas optimizācija

Mērķis: uzlabot aplikācijas ātrumu, stabilitāti un uzturēšanu, nemainot lietotājam ierasto darbību.

- [ ] Izmērīt lēnākās lapas un darbības telefonā un datorā.
- [ ] Sakārtot liekos datu pieprasījumus un komponentu pārzīmēšanu.
- [ ] Optimizēt karšu un attēlu ielādi.
- [ ] Realizēt tehniskos darbus no faila `Iespējamā optimizācija.md` pa vienam, atsevišķi testējot katru izmaiņu.

### A-006 — Lietotāja un saistīto datu dzēšana

Mērķis: administratoram dzēšot lietotāju, kontrolēti izdzēst vai anonimizēt arī ar šo lietotāju saistīto informāciju Supabase.

- [ ] Precīzi vienoties, kuri lietotāja dati jādzēš, kuri jāanonimizē un kuri jāsaglabā uzņēmuma vēsturei.
- [ ] Parādīt administratoram dzēšanas kopsavilkumu pirms apstiprināšanas.
- [ ] Ieviest drošu saistīto datu dzēšanas secību Supabase.
- [ ] Novērst daļēji izdzēsta lietotāja vai bojātu datu saišu palikšanu kļūdas gadījumā.
- [ ] Pārbaudīt dzēšanu testa datos pirms funkcijas publicēšanas.

### A-007 — Elektronisko kravas pavadzīmju modulis

Statuss: Plānots

Mērķa termiņš: 2027. gada 9. jūlijs.

Mērķis: izveidot juridiski atbilstošu elektronisko kravas pavadzīmju sistēmu Latvijas iekšzemes komercpārvadājumiem.

- [ ] Izpētīt un precizēt Latvijas normatīvo aktu prasības.
- [ ] Pilnveidot esošo pavadzīmes formu atbilstoši juridiskajām prasībām.
- [ ] Automātiski aizpildīt pavadzīmes informāciju no brauciena pieteikuma.
- [ ] Nodrošināt vairāku kravas vienību uzskaiti un automātisku kopējā svara aprēķinu.
- [ ] Izpētīt juridiski derīgas elektroniskās parakstīšanas iespējas.
- [ ] Maksimāli vienkāršot dokumentu apstiprināšanu šoferim un klientam.
- [ ] Nodrošināt klientam iespēju apstiprināt dokumentu bez aplikācijas instalēšanas un reģistrācijas.
- [ ] Izvērtēt biometriskās autentifikācijas iespējas.
- [ ] Nodrošināt dokumentu integritāti, izmaiņu vēsturi, arhivēšanu un pieejamību bez interneta.
- [ ] Izpētīt eFTI API pieejamību un integrācijas iespējas.
- [ ] Maksimāli izvairīties no papildu abonēšanas un dokumentu parakstīšanas izmaksām.
- [ ] Paredzēt iespēju nākotnē paplašināt moduli starptautiskajiem e-CMR pārvadājumiem.

Provizoriskais grafiks:

- Janvāris–marts: juridiskā un tehniskā izpēte.
- Aprīlis–maijs: pavadzīmes formas un datubāzes pilnveidošana.
- Jūnijs: parakstīšana, iespējamā API integrācija un testēšana.
- Līdz 9. jūlijam: sagatavošana praktiskai lietošanai.

## Procesā

### A-003 — Partneru login, kopsavilkums un mēneša pārskats

Mērķis: partnerim ir savs izolēts portāls, kurā redzami tikai konkrētā partnera izveidotie pieteikumi.

- [ ] Vienam partnerim izveidot vienu loginu ar administratora ģenerētu reģistrācijas saiti.
- [ ] Saglabāt esošo publisko partnera pieteikuma saiti un visas tās funkcijas.
- [ ] Portālā parādīt tikai konkrētajam partnerim piesaistītos pieteikumus.
- [ ] Parādīt statusus: Nosūtīts, Plānots, Sākts, Pabeigts un Atcelts.
- [ ] Atļaut partnerim labot un dzēst pieteikumu tikai statusā Jauns/Nosūtīts.
- [ ] Izveidot partnera kopsavilkumu un mēneša pārskatu.
- [ ] Nodrošināt, ka partnerim nav pieejamas darbinieku un administratora sadaļas.

## Testēšanā

_Pašlaik nav._

## Pabeigts

_Pašlaik nav._

---

# Fix/kļūdu labojumi

## Jauns

Šeit pievienojam testējot vai ikdienas lietošanā atrastas kļūdas.

## Plānots

### F-001 — Darba laika korekciju sistēma

Mērķis: darba grafika izmaiņas nedrīkst mainīt vai sabojāt iepriekšējo periodu darba laika uzskaiti un aprēķinus.

- [ ] Saglabāt katras darba grafika izmaiņas ar spēkā stāšanās datumu.
- [ ] Vēsturiskajiem periodiem izmantot tajā laikā spēkā esošo grafiku.
- [ ] Nepieļaut grafika periodu pārklāšanos.
- [ ] Ļaut administratoram droši koriģēt vēsturiskos grafikus, nemainot faktiskos darba laika ierakstus.
- [ ] Pārbaudīt aprēķinus pirms un pēc grafika maiņas.

### F-002 — Offline režīma tests un kļūdu labošana

Mērķis: aplikācijas galvenās darbības bez interneta strādā paredzami un pēc savienojuma atjaunošanas dati korekti sinhronizējas bez zudumiem vai dublikātiem.

- [ ] Vienoties, kurām aplikācijas darbībām obligāti jāstrādā offline režīmā.
- [ ] Notestēt darbu ar izslēgtu internetu telefonā un datorā.
- [ ] Notestēt jaunu ierakstu, labojumu, attēlu un darbību rindas saglabāšanu bezsaistē.
- [ ] Notestēt automātisko sinhronizāciju pēc interneta atjaunošanas.
- [ ] Pārbaudīt konfliktus, dublikātus un datu zuduma gadījumus.
- [ ] Novērst atrastās kļūdas un atkārtot pilno offline testu.

## Procesā

_Pašlaik nav._

## Testēšanā

_Pašlaik nav._

## Pabeigts

_Pašlaik nav._

---

# Pabeigto darbu arhīva princips

Pabeigtos darbus glabājam attiecīgās plūsmas sadaļā **Pabeigts**, norādot pabeigšanas datumu un, ja vajadzīgs, saiti uz commit vai versiju.

_Pabeigtie vēsturiskie darbi atrodami Git vēsturē; šajā sarakstā turpmāk uzkrāsim tikai darbus no saraksta ieviešanas brīža._
