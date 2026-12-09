-- Crear el proyecto desde un borrador (09/12/2026): cot_crear recalculaba las horas sin el estado de cada funcionalidad,
--   las horas reducidas ni el tipo de agente, y volvían a las del catálogo. Ahora los pasa, igual que cot_guardar.
set role crm_giwa_dev;

do $mig$
declare s text; t text;
begin
  s := pg_get_functiondef('crm_giwa.cot_crear(text)'::regprocedure);
  t := replace(s, E'''reuso'', coalesce(m -> ''reuso'', ''{}''::jsonb)));', E'''reuso'', coalesce(m -> ''reuso'', ''{}''::jsonb),\n                                                 ''escala'', coalesce(m ->> ''escala'', ''''), ''estado'', coalesce(m -> ''etapa'', ''{}''::jsonb), ''hs'', coalesce(m -> ''hs'', ''{}''::jsonb)));');
  if t = s then raise exception 'cot_crear: no encontré la llamada a guardar_modulos_desarrollo'; end if;
  execute t;
end $mig$;
