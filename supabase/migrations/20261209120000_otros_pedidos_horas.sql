-- «Otro pedido» (09/12/2026): al guardar un prospecto o al crear el proyecto, guardar_modulos_desarrollo recalculaba
--   las horas sin los otros pedidos y pisaba las de cot_guardar. Ahora los toma de la minuta del desarrollo.
--   Suman a las horas del desarrollo; no crean filas en proyecto_horas (no son módulos del catálogo).
set role crm_giwa_dev;

do $mig$
declare s text; t text;
begin
  s := pg_get_functiondef('crm_giwa.guardar_modulos_desarrollo(text, jsonb)'::regprocedure);
  t := replace(s, E'''hs'', coalesce(o -> ''hs'', ''{}''::jsonb)));',
                  E'''hs'', coalesce(o -> ''hs'', ''{}''::jsonb), ''otros'', coalesce(crm_giwa._cot_j(d.minuta) -> ''otros'', ''[]''::jsonb)));');
  if t = s then raise exception 'guardar_modulos_desarrollo: no encontré la llamada al motor'; end if;
  s := t;
  t := replace(s, E'continue when coalesce((m ->> ''horas'')::numeric, 0) <= 0 or',
                  E'continue when coalesce((m ->> ''horas'')::numeric, 0) <= 0 or coalesce((m ->> ''otro'')::boolean, false) or');
  if t = s then raise exception 'guardar_modulos_desarrollo: no encontré el alta de filas'; end if;
  execute t;
end $mig$;
