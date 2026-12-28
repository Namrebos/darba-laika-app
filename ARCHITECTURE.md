# Arhitektūra

Sākotnējais inventarizācijas atskaites punkts: `main` commit `09f53c4`, 2026-12-28. Apraksts balstās uz repozitorija failiem, README un package.json; dzīvas datubāzes konfigurācija un produkcijas uzvedība nav verificēta.

## Tehnoloģijas

- Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS.
- Supabase: datubāze un autentifikācija; migrācijas `supabase/migrations/`.
- Vercel izvietošana paredzēta README.
- Leaflet/React Leaflet kartēm; PWA manifesti un service worker; PDF bibliotēkas.

## Moduļi un koda atrašanās vietas

| Modulis | Ceļi |
| --- | --- |
| Darbadiena un laika uzskaite | `app/workday/`, `app/summary/` |
| Pārvadājumu pieteikumi un plānošana | `app/planned-tasks/`, `app/api/transport-requests/`, `app/components/UnifiedTransportRequestForm.tsx` |
| Publiskās pieteikumu saites | `app/request/`, `app/partner-request/`, `app/api/partner-request-links/` |
| Partneru portāls | `app/partner-portal/`, `app/api/partner-portal/`, `lib/partnerPortalServer.ts` |
| Partneri, autoparks, kravu veidi | `app/partners/`, `app/fleet/`, `app/cargo-types/` |
| Pavadzīmes, parakstīšana | `app/delivery-note/`, `app/sign/`, `lib/deliveryNoteServer.ts` |
| Lietotāji, piekļuves tiesības | `app/users/`, `app/api/admin/`, `lib/access.ts` |
| Finanses un kalkulatori | `app/finance/`, `app/calculators/`, `app/summary/` |
| Offline un PWA | `lib/offlineStore.ts`, `lib/offlineSync.ts`, `public/sw.js`, manifesti |
| Paziņojumi | `app/api/notifications/`, `lib/webPush.ts` |
| Supabase klienti | `lib/supabaseClient.ts`, `lib/supabaseServerAdmin.ts` |

## Datu un drošības robežas

Galvenā lietotne, partneru portāls un publisko saišu plūsmas jāvērtē kā atšķirīgas piekļuves robežas. Pirms piekļuves vai datu modeļa izmaiņām pārbaudīt servera autorizāciju un attiecīgās RLS politikas; tikai klienta UI slēpšana nav autorizācija. Servera atslēgas nedrīkst nonākt klienta kodā vai Git.

## Uzturēšana

Mainot tehnoloģijas, datu modeli, integrācijas vai moduļu robežas, aktualizēt šo failu. Neuzskatīt migrācijas faila esamību par pierādījumu, ka tas izpildīts produkcijā.
