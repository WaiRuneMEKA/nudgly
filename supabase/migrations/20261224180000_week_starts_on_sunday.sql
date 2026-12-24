-- Weeks start on Sunday. Only the rule for every second week changes: its weeks are now counted from
-- the Sunday of the first week, as in shared/recurrence.ts. Replacing the function keeps its grants.
create or replace function private.is_occurrence(first_date date, rule text, on_date date) returns boolean
language sql immutable set search_path = '' as $$
  select on_date >= first_date
    and (rule !~ 'UNTIL' or on_date <= private.rule_until(rule))
    and case split_part(substr(rule, 6), ';', 1)
      when 'DAILY' then true
      when 'WEEKLY' then
        (array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'])[extract(isodow from on_date)::integer]
          = any (string_to_array(substring(rule from 'BYDAY=([A-Z,]+)'), ','))
        -- Every second week, counted from the Sunday of the first week. Sunday is day 0.
        and (rule !~ 'INTERVAL=2' or (
          (on_date - extract(dow from on_date)::integer)
          - (first_date - extract(dow from first_date)::integer)) % 14 = 0)
      -- Months without that day, such as the 31st, have no occurrence. The same goes for 29 February.
      when 'MONTHLY' then extract(day from on_date) = extract(day from first_date)
      when 'YEARLY' then extract(day from on_date) = extract(day from first_date)
        and extract(month from on_date) = extract(month from first_date)
      else false
    end;
$$;
