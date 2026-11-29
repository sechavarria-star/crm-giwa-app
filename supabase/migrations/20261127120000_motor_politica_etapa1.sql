-- Política de precios GIWA (Vicky, 26/11/2026) · Etapa 1: motor y catálogo.
--   Valor hora único = USD 40 (cot_config 'vh_usd') × TC del día en que se cotiza (_cot_tc). Se guarda con la propuesta.
--   El Tier no multiplica (queda informado; en la etapa 2 pone el tope de la bonificación).
--   Sin factor de dificultad: la dificultad ya está en las horas de cada funcionalidad.
--   Lo reutilizado cuenta con sus horas completas (no se regala trabajo).
--   Sin el costo calculado como venta × 0,7: no hay costo interno ni margen hasta tener el costo real.
--   Catálogo de Web App: base de 8 h y horas por funcionalidad para la solución mínima suficiente.
--   Las propuestas guardadas no se recalculan: guardan su precio, sus horas y su TC.
set role crm_giwa_dev;

insert into crm_giwa.cot_config (clave, valor, aclaracion)
values ('vh_usd', '40', 'Valor hora único en USD (Política de precios, 26/11/2026). Se multiplica por el TC del día en que se cotiza.')
on conflict (clave) do update set valor = excluded.valor, aclaracion = excluded.aclaracion;

create or replace function crm_giwa._cot_valor_hora() returns numeric language sql stable as $$
  select round(coalesce(nullif(crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'vh_usd')), 0), 40) * crm_giwa._cot_tc(), 2)
$$;
grant execute on function crm_giwa._cot_valor_hora() to authenticated, service_role;

do $$
declare f text; n text;
  vg  text := $a$crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'vh_giwa_ars'))$a$;
  vc  text := $a$crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'vh_costo_ars'))$a$;
  tm  text := $a$coalesce((select nullif(t.multiplicador, 0) from crm_giwa.tier t where crm_giwa.norm(t.id) = crm_giwa.norm(e.tier_id)), 1)$a$;
begin
  -- estimar_desarrollo
  f := pg_get_functiondef('crm_giwa.estimar_desarrollo(text,text,jsonb)'::regprocedure);
  n := replace(f, 'coalesce(nullif(m.factor, 0), 1)', '1');
  if n = f then raise exception 'estimar_desarrollo: factor'; end if; f := n;
  n := replace(f, $a$when o -> 'reuso' ->> m.id = 'tal' then 0 when o -> 'reuso' ->> m.id = 'adapta' then rad $a$, '');
  if n = f then raise exception 'estimar_desarrollo: reuso'; end if; f := n;
  n := replace(f, 'vh_giwa  := ' || vg || ';', 'vh_giwa  := crm_giwa._cot_valor_hora();');
  if n = f then raise exception 'estimar_desarrollo: valor hora'; end if; f := n;
  n := replace(f, 'vh_costo := ' || vc || ';', 'vh_costo := 0;');
  if n = f then raise exception 'estimar_desarrollo: costo'; end if; f := n;
  n := replace(f, 'vh_cli   := round(vh_giwa * mult, 2);', 'mult := 1; vh_cli := round(vh_giwa, 2);');
  if n = f then raise exception 'estimar_desarrollo: Tier'; end if; f := n;
  n := replace(f, $a$case when vh_costo = 0 then 'vh_costo_ars' end$a$, 'null');
  if n = f then raise exception 'estimar_desarrollo: faltan'; end if;
  execute n;

  -- cot_alta (Carga rápida y alta) y cot_clonable (Reutilizar): el mismo valor hora, sin Tier
  f := pg_get_functiondef('crm_giwa.cot_alta(jsonb,text)'::regprocedure);
  n := replace(f, vg || ' * coalesce(mult, 1)', 'crm_giwa._cot_valor_hora()');
  if n = f then raise exception 'cot_alta: valor hora'; end if;
  execute n;
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_clonable');
  n := replace(f, vg || ' * coalesce(mult, 1)', 'crm_giwa._cot_valor_hora()');
  if n = f then raise exception 'cot_clonable: valor hora'; end if; f := n;
  n := replace(f, $a$'mult', coalesce(mult, 1)$a$, $a$'mult', 1$a$);
  if n = f then raise exception 'cot_clonable: Tier'; end if;
  execute n;

  -- cot_inicio: los valores que usa la pantalla
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_inicio');
  n := replace(f, $a$'giwa', $a$ || vg, $a$'giwa', crm_giwa._cot_valor_hora()$a$);
  if n = f then raise exception 'cot_inicio: valor hora'; end if; f := n;
  n := replace(f, $a$'costo', $a$ || vc, $a$'costo', 0$a$);
  if n = f then raise exception 'cot_inicio: costo'; end if; f := n;
  n := replace(f, $a$'mult', $a$ || tm, $a$'mult', 1$a$);
  if n = f then raise exception 'cot_inicio: Tier'; end if;
  execute n;

  -- cot_analisis: sin costo interno, no hay alertas de costo ni de «vende a costo»
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_analisis');
  n := replace(f, 'costo_h numeric := ' || vc || ';', 'costo_h numeric := 0;');
  if n = f then raise exception 'cot_analisis: costo'; end if;
  execute n;

  -- Configuración: el valor hora en USD se edita junto a los demás números
  f := pg_get_functiondef('crm_giwa.config_editables()'::regprocedure);
  n := replace(f, $a$'vh_mercado_ars']$a$, $a$'vh_mercado_ars','vh_usd']$a$);
  if n = f then raise exception 'config_editables: vh_usd'; end if;
  execute n;
end $$;

-- Catálogo de Web App (solución mínima suficiente)
update crm_giwa.catalogo_modulos c set horas_base = v.h, sugerido = coalesce(v.s, c.sugerido)
  from (values
    ('APP-001', 2::numeric, null::boolean),  -- Mockup navegable
    ('APP-002', 2, null),                    -- Modelo de datos
    ('APP-023', 2, null),                    -- Relevamiento del proceso
    ('APP-018', 2, null),                    -- Pruebas
    ('APP-024', 0, false),                   -- Arquitectura: va dentro del relevamiento y el modelo
    ('APP-003', 0, false),                   -- Backend: las horas las ponen las funcionalidades
    ('APP-004', 0, false),                   -- Frontend: ídem
    ('APP-059', 0, null), ('APP-060', 0, null), ('APP-061', 0, null), ('APP-062', 0, null),  -- Portales: títulos
    ('APP-005', 3, null),                    -- Usuarios (ingreso)
    ('APP-006', 1, null),                    -- Roles: por perfil
    ('APP-030', 4, null),                    -- Agenda
    ('APP-037', 3, null),                    -- Asignación
    ('APP-068', 2, null),                    -- Estados
    ('APP-029', 2, null),                    -- Historial
    ('APP-063', 2, null),                    -- Ficha básica
    ('APP-064', 6, null),                    -- Ficha avanzada
    ('APP-013', 3, null),                    -- Importación
    ('APP-051', 2, null),                    -- Reclamos
    ('APP-073', 2, null)                     -- Capacitación de administradores
  ) v(id, h, s)
 where c.id = v.id;
