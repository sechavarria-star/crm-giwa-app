-- ════════════════════════════════════════════════════════════════════
-- crm_giwa · gastos vinculados a un proyecto y reparto neto al socio · 04/12/2026
-- Decisión de Victoria: al socio le toca el % de reparto de lo que queda
-- de lo cobrado después de lo pagado a proveedores de ESE proyecto.
--   · gastos_internos.proyecto_id (opcional): el gasto es de un proyecto.
--   · Los gastos PAGADOS del proyecto se descuentan de sus cobros todavía
--     no transferidos al socio, del más viejo al más nuevo; nunca negativo;
--     lo que sobra pasa al cobro siguiente.
--   · Al transferir (transf_fecha), cobros.descuento_gastos queda fijo:
--     lo ya transferido no se recalcula. Deshacer la transferencia lo limpia.
--   · Proyectos sin gastos vinculados: el reparto da lo mismo que antes.
-- ════════════════════════════════════════════════════════════════════

alter table crm_giwa.gastos_internos add column if not exists proyecto_id text references crm_giwa.proyectos(id);
alter table crm_giwa.cobros add column if not exists descuento_gastos numeric;

-- Lo pagado por proyecto, lo ya descontado (fijo) y lo que queda por descontar
create or replace view crm_giwa.v_descuento_proyecto as
with g as (
  select proyecto_id, sum(coalesce(monto_ars, 0)) as pagado
    from crm_giwa.gastos_internos
   where proyecto_id is not null and pagado is not null
   group by proyecto_id
), f as (
  select proyecto_id, sum(coalesce(descuento_gastos, 0)) as fijo
    from crm_giwa.cobros
   where transf_fecha is not null and proyecto_id is not null
   group by proyecto_id
)
select g.proyecto_id, g.pagado, coalesce(f.fijo, 0) as descontado, greatest(0, g.pagado - coalesce(f.fijo, 0)) as disponible
  from g left join f on f.proyecto_id = g.proyecto_id;

-- Descuento de cada cobro depositado y todavía no transferido al socio
create or replace view crm_giwa.v_descuento_cobro as
with p as (
  select c.id, c.proyecto_id, v.cobrado,
         sum(v.cobrado) over (partition by c.proyecto_id order by c.deposito_fecha, c.orden, c.id) - v.cobrado as antes
    from crm_giwa.cobros c join crm_giwa.v_cobros_plata v on v.id = c.id
   where c.transf_fecha is null and c.deposito_fecha is not null and v.cobrado > 0 and c.proyecto_id is not null
)
select p.id, p.proyecto_id, least(p.cobrado, greatest(0, d.disponible - p.antes)) as descuento
  from p join crm_giwa.v_descuento_proyecto d on d.proyecto_id = p.proyecto_id;

-- El reparto: mismas columnas de antes (socio ahora neto) + descuento y proyecto_id al final
create or replace view crm_giwa.v_reparto_socio as
with k as (
  select crm_giwa.umbral('reparto_socio'::text, (50)::numeric) as pct
), b as (
  select c.*, case when c.transf_fecha is not null then coalesce(x.descuento_gastos, 0) else coalesce(d.descuento, 0) end as descuento
    from crm_giwa.v_cobros_det c
    join crm_giwa.cobros x on x.id = c.id
    left join crm_giwa.v_descuento_cobro d on d.id = c.id
)
select b.id, b.empresa, b.proyecto, coalesce(b.nro, ''::text) as nro, b.concepto,
       b.deposito_fecha as deposito, b.transf_fecha as transferido, b.cobrado as monto,
       round(((b.cobrado - b.descuento) * k.pct) / (100)::numeric) as socio,
       (b.cobrado - round(((b.cobrado - b.descuento) * k.pct) / (100)::numeric)) as mio,
       (b.transf_fecha is not null) as hecho, k.pct, b.orden,
       b.descuento, b.proyecto_id
  from b cross join k
 where b.monto <> (0)::numeric and b.deposito_fecha is not null;

-- Al transferir, el descuento queda fijo; al deshacer la transferencia, se limpia
create or replace function crm_giwa._cobro_fija_descuento() returns trigger language plpgsql as $$
begin
  if new.transf_fecha is not null and old.transf_fecha is null then
    new.descuento_gastos := coalesce((select d.descuento from crm_giwa.v_descuento_cobro d where d.id = new.id), 0);
  elsif new.transf_fecha is null and old.transf_fecha is not null then
    new.descuento_gastos := null;
  end if;
  return new;
end $$;
drop trigger if exists fija_descuento on crm_giwa.cobros;
create trigger fija_descuento before update of transf_fecha on crm_giwa.cobros
  for each row execute function crm_giwa._cobro_fija_descuento();

-- Para el popup «Registrar depósito» y la barra de Pendiente de cobrar: cuánto le tocaría
-- al socio si estos cobros (todavía sin depositar) se depositan ahora
create or replace function crm_giwa.socio_estimado(ids text[]) returns jsonb language sql stable as $$
  with k as (select crm_giwa.umbral('reparto_socio'::text, (50)::numeric) as pct),
  sel as (
    select c.id, c.proyecto_id, coalesce(v.monto, 0) as monto
      from crm_giwa.cobros c join crm_giwa.v_cobros_plata v on v.id = c.id
     where c.id = any (coalesce(ids, '{}'))
  ), usado as (
    select proyecto_id, sum(descuento) as u from crm_giwa.v_descuento_cobro group by proyecto_id
  ), rest as (
    select d.proyecto_id, greatest(0, d.disponible - coalesce(u.u, 0)) as r
      from crm_giwa.v_descuento_proyecto d left join usado u on u.proyecto_id = d.proyecto_id
  ), s as (
    select sel.*, sum(sel.monto) over (partition by sel.proyecto_id order by sel.id) - sel.monto as antes from sel
  ), x as (
    select s.monto, least(s.monto, greatest(0, coalesce(r.r, 0) - s.antes)) as des
      from s left join rest r on r.proyecto_id = s.proyecto_id
  )
  select jsonb_build_object('pct', k.pct, 'total', coalesce(sum(x.monto), 0), 'descuento', coalesce(sum(x.des), 0),
                            'socio', coalesce(sum(round(((x.monto - x.des) * k.pct) / 100)), 0))
    from k left join x on true group by k.pct;
$$;

-- v_gastos_plata: igual que antes + proyecto_id al final
create or replace view crm_giwa.v_gastos_plata as
with g as (
  select g.id, g.fecha, g.categoria, g.tipo, g.mes, g.descripcion, g.moneda, g.monto_ars, g.monto_usd, g.recurrencia, g.prorratear,
         g.pagador, g.creador, g.contratacion_id, g.creado, g.actualizado, g.orden,
         crm_giwa.tc_de_fecha(g.fecha) as tc,
         to_char((coalesce(g.mes, g.fecha))::timestamp with time zone, 'YYYY-MM'::text) as mes_key,
         g.proveedor_id, g.vence, g.pagado, g.link_fc, g.proyecto_id
    from crm_giwa.gastos_internos g
), x as (
  select g.*,
         (crm_giwa.norm(((coalesce(g.categoria, ''::text) || ' '::text) || coalesce(g.descripcion, ''::text))) ~ '(impuesto|monotrib|arca|afip|ingresos brutos|iibb|retenc)'::text) as es_impuesto
    from g
)
select id, fecha, categoria, tipo, descripcion, moneda, recurrencia, prorratear, pagador, contratacion_id, mes_key, tc,
       case when ((coalesce(monto_ars, (0)::numeric) = (0)::numeric) and (coalesce(monto_usd, (0)::numeric) <> (0)::numeric)) then round((monto_usd * tc))
            else coalesce(monto_ars, (0)::numeric) end as monto_ars,
       case when ((coalesce(monto_usd, (0)::numeric) = (0)::numeric) and (coalesce(monto_ars, (0)::numeric) <> (0)::numeric) and (tc > (0)::numeric)) then round((monto_ars / tc), 2)
            else coalesce(monto_usd, (0)::numeric) end as monto_usd,
       es_impuesto,
       ((not es_impuesto) or ((crm_giwa.norm(coalesce(descripcion, ''::text)) ~ 'monotrib'::text) and (exists (select 1 from crm_giwa.usuarios u
          where (u.monotributo_giwa and (crm_giwa.norm_mail(u.mail) = crm_giwa.norm_mail(x.pagador))))))) as costo_giwa,
       proveedor_id, vence, pagado, link_fc,
       ((proveedor_id is not null) and (pagado is null) and (vence is not null)) as a_pagar,
       proyecto_id
  from x;

-- guardar_gasto: igual que antes + p.proyecto (opcional). Un gasto de un proyecto no se prorratea.
create or replace function crm_giwa.guardar_gasto(p jsonb) returns jsonb language plpgsql as $function$
declare
  gid    text := nullif(trim(coalesce(p ->> 'id', '')), '');
  v_fecha date := coalesce(nullif(p ->> 'fecha', '')::date, crm_giwa.hoy());
  mon    text := case when upper(coalesce(p ->> 'moneda', 'ARS')) like '%USD%' then 'USD' else 'ARS' end;
  monto  numeric := coalesce(nullif(p ->> 'monto', '')::numeric, 0);
  tc     numeric := coalesce(nullif(crm_giwa.tc_de_fecha(v_fecha), 0), nullif(crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'tc_default')), 0), 1200);
  ars numeric; usd numeric;
  frec   text := coalesce(nullif(p ->> 'frecuencia', ''), 'Mensual');
  con    text := nullif(trim(coalesce(p ->> 'contratacion', '')), '');
  datos  jsonb := case when jsonb_typeof(p -> 'datos_fc') = 'object' then p -> 'datos_fc' end;
  link   text := nullif(trim(coalesce(p ->> 'link_fc', '')), '');
  pcuit  text := nullif(regexp_replace(coalesce(p #>> '{proveedor,cuit}', ''), '\D', '', 'g'), '');
  prs    text := nullif(btrim(coalesce(p #>> '{proveedor,razon_social}', '')), '');
  medio  text := nullif(btrim(coalesce(p ->> 'medio_pago', '')), '');
  v_vence date := nullif(p ->> 'vence', '')::date;
  proy   text := nullif(trim(coalesce(p ->> 'proyecto', '')), '');
  prv    text; viejo crm_giwa.gastos_internos; v_pag date; v_vto date; v_proy text; v_pro boolean;
begin
  if trim(coalesce(p ->> 'descripcion', '')) = '' then raise exception 'Descripción obligatoria'; end if;
  if not exists (select 1 from crm_giwa.contrataciones where id = con) then
    raise exception 'Elegí la contratación del gasto'; end if;
  if proy is not null and not exists (select 1 from crm_giwa.proyectos where id = proy) then
    raise exception 'No encontré el proyecto del gasto'; end if;
  if medio is not null and medio not in ('Transferencia', 'Tarjeta', 'Débito automático') then raise exception 'Medio de pago desconocido: %', medio; end if;
  if pcuit is not null then
    if length(pcuit) <> 11 then raise exception 'El CUIT del proveedor tiene que tener 11 dígitos'; end if;
    insert into crm_giwa.proveedores (cuit, razon_social, condicion_iva, contratacion_id, medio_pago)
    values (pcuit, coalesce(prs, pcuit), nullif(trim(coalesce(p #>> '{proveedor,condicion_iva}', '')), ''), con, medio)
    on conflict (cuit) do update set contratacion_id = excluded.contratacion_id, actualizado = now(),
      condicion_iva = coalesce(crm_giwa.proveedores.condicion_iva, excluded.condicion_iva),
      medio_pago = coalesce(excluded.medio_pago, crm_giwa.proveedores.medio_pago)
    returning id into prv;
  elsif prs is not null then
    prv := crm_giwa._proveedor_exterior(prs);
    if prv is null then
      insert into crm_giwa.proveedores (cuit, razon_social, exterior, contratacion_id, medio_pago)
      values (null, prs, true, con, medio) returning id into prv;
    else
      update crm_giwa.proveedores set contratacion_id = con, medio_pago = coalesce(medio, medio_pago), actualizado = now() where id = prv;
    end if;
  end if;
  if prv is not null and coalesce(datos ->> 'numero', '') <> '' and exists (select 1 from crm_giwa.gastos_internos g
       where g.proveedor_id = prv and g.id is distinct from gid
         and lower(coalesce(g.datos_fc ->> 'tipo', '')) = lower(coalesce(datos ->> 'tipo', ''))
         and crm_giwa.nro_comp_norm(g.datos_fc ->> 'numero') = crm_giwa.nro_comp_norm(datos ->> 'numero')) then
    raise exception '% % de este proveedor ya está cargada', coalesce(datos ->> 'tipo', 'El comprobante'), datos ->> 'numero'; end if;
  if mon = 'USD' then usd := monto; ars := round(monto * tc); else ars := monto; usd := case when tc > 0 then round(monto / tc) else 0 end; end if;
  frec := case when frec ~* 'anual' then 'Anual' when frec ~* '[uú]nic' then 'Único' else 'Mensual' end;
  select * into viejo from crm_giwa.gastos_internos where id = gid;
  prv := coalesce(prv, viejo.proveedor_id);
  v_pag := viejo.pagado; v_vto := coalesce(v_vence, viejo.vence);
  v_proy := case when p ? 'proyecto' then proy else viejo.proyecto_id end;   -- sin la clave, no se toca
  v_pro := case when v_proy is not null then false else coalesce((p ->> 'prorratear')::boolean, false) end;
  if prv is not null then
    medio := coalesce(medio, (select medio_pago from crm_giwa.proveedores where id = prv), 'Transferencia');
    if medio in ('Tarjeta', 'Débito automático') then v_pag := coalesce(v_pag, v_fecha); v_vto := null;
    elsif v_pag is null then v_vto := coalesce(v_vto, v_fecha + crm_giwa.umbral('dias_pago_proveedor', 30)::int); end if;
  end if;
  if viejo.id is not null then
    update crm_giwa.gastos_internos set fecha = v_fecha, categoria = coalesce(p ->> 'categoria', ''),
      descripcion = trim(p ->> 'descripcion'), moneda = mon, monto_ars = ars, monto_usd = usd, recurrencia = frec,
      prorratear = v_pro, contratacion_id = con,
      pagador = coalesce(nullif(crm_giwa.norm_mail(p ->> 'pagador'), ''), nullif(crm_giwa.mi_mail(), '')), creador = nullif(crm_giwa.mi_mail(), ''),
      proveedor_id = prv, datos_fc = coalesce(datos, datos_fc), link_fc = coalesce(link, link_fc), vence = v_vto, pagado = v_pag,
      proyecto_id = v_proy
    where id = gid;
  else
    gid := crm_giwa.proximo_id('G', 'gastos_internos', 4);
    insert into crm_giwa.gastos_internos (id, fecha, categoria, descripcion, moneda, monto_ars, monto_usd, recurrencia, prorratear,
                                          contratacion_id, pagador, creador, proveedor_id, datos_fc, link_fc, vence, pagado, proyecto_id)
    values (gid, v_fecha, coalesce(p ->> 'categoria', ''), trim(p ->> 'descripcion'), mon, ars, usd, frec,
            v_pro, con,
            coalesce(nullif(crm_giwa.norm_mail(p ->> 'pagador'), ''), nullif(crm_giwa.mi_mail(), '')), nullif(crm_giwa.mi_mail(), ''),
            prv, datos, link, v_vto, v_pag, v_proy);
  end if;
  perform crm_giwa._alerta_pago_gasto(gid);
  return jsonb_build_object('ok', true, 'id', gid);
end $function$;

grant select on crm_giwa.v_descuento_proyecto, crm_giwa.v_descuento_cobro to authenticated, service_role;
grant execute on function crm_giwa.socio_estimado(text[]) to authenticated, service_role;
