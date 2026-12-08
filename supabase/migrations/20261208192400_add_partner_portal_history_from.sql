alter table public.partners add column if not exists portal_history_from timestamptz;
comment on column public.partners.portal_history_from is 'Partnera portāls rāda tikai pieteikumus, kas izveidoti pēc šī brīža (iestata, dzēšot portāla kontu).';
