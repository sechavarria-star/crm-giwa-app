-- Política de precios GIWA · Etapa 2 (Vicky, 30/11/2026): estado por funcionalidad y una sola línea de ajuste.
--   Estados (minuta.etapa por funcionalidad): '' Suma · 'simple' Se simplifica (minuta.hs = horas de la versión reducida)
--   · 'bonif' Se bonifica · 'reuso' Se reutiliza (minuta.reu = {de: cliente|otro, h: horas reales}) · 'futura' Fase 2.
--   El motor devuelve la referencia, lo bonificado, el sugerido (referencia − bonificado) y el tope de bonificación del Tier.
--   Al guardar, el precio sugerido es el que ya descuenta lo bonificado. Las propuestas guardadas no se recalculan.
set role crm_giwa_dev;

alter table crm_giwa.tier add column if not exists bonif_max numeric(5,2);
update crm_giwa.tier t set bonif_max = v.p
  from (values ('Tier 1', 0), ('Tier 2', 10), ('Tier 3', 15), ('Tier 4', 25), ('Tier 5', 35)) v(id, p)
 where t.id = v.id;

do $$
declare f text; n text;
begin
  -- estimar_desarrollo: horas reducidas, horas bonificadas y tope del Tier
  f := pg_get_functiondef('crm_giwa.estimar_desarrollo(text,text,jsonb)'::regprocedure);
  n := replace(f, 'hreu numeric := 0;', 'hreu numeric := 0; hbon numeric := 0; tope numeric;');
  if n = f then raise exception 'estimar_desarrollo: declare'; end if; f := n;
  n := replace(f, '    b := coalesce(m.horas_base, 0) * q;',
    $a$    b := coalesce(m.horas_base, 0) * q;
    if o -> 'estado' ->> m.id = 'simple' and coalesce(crm_giwa.num_ar(o -> 'hs' ->> m.id), 0) > 0 then b := least(b, crm_giwa.num_ar(o -> 'hs' ->> m.id)); end if;$a$);
  if n = f then raise exception 'estimar_desarrollo: simplifica'; end if; f := n;
  n := replace(f, '    h := round(b * 1 * r, 2);', $a$    h := round(b * 1 * r, 2);
    if o -> 'estado' ->> m.id = 'bonif' then hbon := hbon + h; end if;$a$);
  if n = f then raise exception 'estimar_desarrollo: bonifica'; end if; f := n;
  n := replace(f, $a$'reuso', coalesce(o -> 'reuso' ->> m.id, ''),$a$, $a$'reuso', coalesce(o -> 'reuso' ->> m.id, ''), 'estado', coalesce(o -> 'estado' ->> m.id, ''),$a$);
  if n = f then raise exception 'estimar_desarrollo: detalle'; end if; f := n;
  n := replace(f, $a$  tier_id := coalesce(tier_id, ''); tier_emp := coalesce(tier_emp, '');$a$,
    $a$  tier_id := coalesce(tier_id, ''); tier_emp := coalesce(tier_emp, '');
  select t.bonif_max into tope from crm_giwa.tier t where tier_id <> '' and crm_giwa.norm(t.id) = crm_giwa.norm(tier_id);$a$);
  if n = f then raise exception 'estimar_desarrollo: tope'; end if; f := n;
  n := replace(f, $a$'total_ars', round(horas * vh_cli),$a$,
    $a$'total_ars', round(horas * vh_cli), 'referencia_ars', round(horas * vh_cli), 'bonificacion_horas', round(hbon, 2),
    'bonificacion_ars', round(hbon * vh_cli), 'sugerido_ars', round(horas * vh_cli) - round(hbon * vh_cli), 'tope_bonif', tope,$a$);
  if n = f then raise exception 'estimar_desarrollo: salida'; end if;
  execute n;

  -- guardar_modulos_desarrollo: las horas de cada funcionalidad, con la versión reducida
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'guardar_modulos_desarrollo');
  n := replace(f, $a$'reuso', coalesce(o -> 'reuso', '{}'::jsonb)));$a$,
    $a$'reuso', coalesce(o -> 'reuso', '{}'::jsonb), 'estado', coalesce(o -> 'estado', '{}'::jsonb), 'hs', coalesce(o -> 'hs', '{}'::jsonb)));$a$);
  if n = f then raise exception 'guardar_modulos_desarrollo: estados'; end if;
  execute n;

  -- cot_guardar: los estados van al motor y a la minuta; el sugerido ya descuenta lo bonificado
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_guardar');
  n := replace(f, $a$'reuso', coalesce(v -> 'reuso', mo -> 'reuso', '{}'::jsonb)))$a$,
    $a$'reuso', coalesce(v -> 'reuso', mo -> 'reuso', '{}'::jsonb), 'estado', coalesce(v -> 'etapa', '{}'::jsonb), 'hs', coalesce(v -> 'hs', '{}'::jsonb)))$a$);
  if n = f then raise exception 'cot_guardar: motor'; end if; f := n;
  n := replace(f, $a$'etapa', coalesce(v -> 'etapa', '{}'),$a$, $a$'etapa', coalesce(v -> 'etapa', '{}'), 'hs', coalesce(v -> 'hs', '{}'), 'reu', coalesce(v -> 'reu', '{}'),$a$);
  if n = f then raise exception 'cot_guardar: minuta'; end if; f := n;
  n := replace(f, $a$then round((e ->> 'total_ars')::numeric)$a$, $a$then round(coalesce((e ->> 'sugerido_ars')::numeric, (e ->> 'total_ars')::numeric))$a$);
  if n = f then raise exception 'cot_guardar: sugerido'; end if;
  execute n;

  -- cot_leer: devuelve las horas reducidas y lo reutilizado
  f := pg_get_functiondef('crm_giwa.cot_leer(text)'::regprocedure);
  n := replace(f, $a$'etapa', coalesce(m -> 'etapa', '{}'),$a$, $a$'etapa', coalesce(m -> 'etapa', '{}'), 'hs', coalesce(m -> 'hs', '{}'), 'reu', coalesce(m -> 'reu', '{}'),$a$);
  if n = f then raise exception 'cot_leer: estados'; end if;
  execute n;
end $$;
