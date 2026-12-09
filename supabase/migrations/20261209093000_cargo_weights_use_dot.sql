-- Svaros decimālais punkts komata vietā (1,7T -> 1.7T). Uzlikts DB 2026-12-09 ar Jāņa atļauju.
update public.cargo_types w
set name = regexp_replace(w.name, '(\d),(\d)', '\1.\2', 'g')
from public.cargo_types c
join public.cargo_types t on t.id = c.parent_id and t.parent_id is null
where w.parent_id = c.id and w.name ~ '\d,\d';
