-- «Otro pedido» en el Cotizador (Vicky, 04/12/2026): lo que el cliente pide y no está en el catálogo.
--   Cada desarrollo guarda otros = [{id, t (qué pidió), b (bloque), h (horas), com, f2 (Fase II)}] en su minuta.
--   estimar_desarrollo suma sus horas (con horas y sin Fase II) y los pone en el detalle con otro = true.
--   Sin horas queda en Por definir y no suma. No crea módulos: guardar_modulos_desarrollo no los recibe.
-- Cambios quirúrgicos con replace sobre la definición vigente; si un texto no está, la migración falla y no toca nada.
set role crm_giwa_dev;

do $mig$
declare s text; t text;
begin
  -- 1. El motor: suma los otros pedidos antes de redondear las horas
  s := pg_get_functiondef('crm_giwa.estimar_desarrollo(text, text, jsonb)'::regprocedure);
  t := replace(s, E'  horas := round(horas, 2);\n',
    E'  -- Otros pedidos (04/12/2026): fuera del catálogo, con sus horas a mano; sin horas o en Fase II no suman\n' ||
    E'  declare ox jsonb; hx numeric; begin\n' ||
    E'    for ox in select e from jsonb_array_elements(case when jsonb_typeof(o -> ''otros'') = ''array'' then o -> ''otros'' else ''[]''::jsonb end) e loop\n' ||
    E'      hx := case when coalesce(ox ->> ''h'', '''') ~ ''^\\d+(\\.\\d+)?$'' then (ox ->> ''h'')::numeric else 0 end;\n' ||
    E'      continue when hx <= 0 or coalesce((ox ->> ''f2'')::boolean, false);\n' ||
    E'      hbase := hbase + hx; hfac := hfac + hx; horas := horas + hx;\n' ||
    E'      det := det || jsonb_build_array(jsonb_build_object(''id'', ox ->> ''id'', ''nombre'', coalesce(ox ->> ''t'', ''''), ''etapa'', '''',\n' ||
    E'        ''bloque'', coalesce(nullif(ox ->> ''b'', ''''), ''Otros''), ''entregable'', '''', ''relevamiento'', false, ''base'', hx, ''cantidad'', 1,\n' ||
    E'        ''factor'', 1, ''reutilizacion'', 1, ''reuso'', '''', ''estado'', '''', ''horas_completas'', hx, ''horas'', hx, ''otro'', true));\n' ||
    E'    end loop;\n' ||
    E'  end;\n' ||
    E'  horas := round(horas, 2);\n');
  if t = s then raise exception 'estimar_desarrollo: no encontré dónde sumar los otros pedidos'; end if;
  execute t;

  -- 2. Guardar: el motor recibe los otros pedidos y la minuta del desarrollo los guarda
  s := pg_get_functiondef('crm_giwa.cot_guardar(jsonb)'::regprocedure);
  t := replace(s, E'''hs'', coalesce(v -> ''hs'', ''{}''::jsonb)));\n    hs := case',
                  E'''hs'', coalesce(v -> ''hs'', ''{}''::jsonb), ''otros'', coalesce(v -> ''otros'', ''[]''::jsonb)));\n    hs := case');
  if t = s then raise exception 'cot_guardar: no encontré la llamada al motor'; end if;
  s := t;
  t := replace(s, E'''na'', coalesce(v -> ''na'', ''{}''),', E'''na'', coalesce(v -> ''na'', ''{}''), ''otros'', coalesce(v -> ''otros'', ''[]''),');
  if t = s then raise exception 'cot_guardar: no encontré la minuta del desarrollo'; end if;
  execute t;

  -- 3. Leer: devuelve los otros pedidos con el resto de las respuestas
  s := pg_get_functiondef('crm_giwa.cot_leer(text)'::regprocedure);
  t := replace(s, E'''na'', coalesce(m -> ''na'', ''{}''),', E'''na'', coalesce(m -> ''na'', ''{}''), ''otros'', coalesce(m -> ''otros'', ''[]''),');
  if t = s then raise exception 'cot_leer: no encontré dónde devolver los otros pedidos'; end if;
  execute t;
end $mig$;
