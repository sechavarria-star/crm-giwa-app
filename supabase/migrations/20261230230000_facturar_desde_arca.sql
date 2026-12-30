-- Facturar desde ARCA (30/12/2026): Factura C, Nota de crédito C y Nota de débito C con CAE, emitidas desde el CRM.
--   arca_emisores  quién factura y con qué punto de venta (los datos se cargan aparte: el repo es público)
--   arca_tickets   el permiso de ARCA, que dura 12 horas; sólo lo lee la función arca-facturar
--   facturas       lo fiscal de cada comprobante. La plata sigue en cobros, unida por cobros.factura_id
-- Escribe sólo la función arca-facturar (service_role). En entorno 'homo' (prueba) no se toca cobros.
-- cobros.ajuste_nota: lo que una nota le suma o resta a un cobro para la cuenta de «qué falta facturar».
--   factura con nota parcial: + lo descontado (no vuelve a facturarse) · factura anulada y su nota: se cancelan
--   (la cuota vuelve a quedar por facturar) · nota de débito: − su monto (no cuenta como cuota). Sin notas vale 0 y nada cambia.
set role crm_giwa_dev;

create table crm_giwa.arca_emisores (
  mail text primary key references crm_giwa.usuarios(mail),
  cuit text not null check (cuit ~ '^\d{11}$'),
  nombre text not null, domicilio text not null, iibb text not null, inicio date not null,
  punto_venta int not null check (punto_venta between 1 and 99998),
  entorno text not null default 'homo' check (entorno in ('homo', 'prod')),
  activo boolean not null default true,
  creado timestamptz not null default now()
);
create table crm_giwa.arca_tickets (
  cuit text not null, entorno text not null, token text not null, sign text not null, vence timestamptz not null,
  primary key (cuit, entorno)
);
create table crm_giwa.facturas (
  id uuid primary key,                       -- nace en la pantalla: el mismo pedido dos veces es la misma factura
  emisor_mail text not null references crm_giwa.arca_emisores(mail),
  entorno text not null check (entorno in ('homo', 'prod')),
  tipo text not null check (tipo in ('FC', 'NC', 'ND')),
  punto_venta int not null, numero int,
  empresa_id text not null references crm_giwa.empresas(id),
  emisor jsonb not null, receptor jsonb not null, pago jsonb,
  items jsonb not null,                      -- [{ item_id, proy_id, concepto, cuota_nro, monto }]
  asociada uuid references crm_giwa.facturas(id),
  fecha date not null, desde date not null, hasta date not null, vto date not null,
  total numeric(15,2) not null check (total > 0),
  estado text not null default 'procesando' check (estado in ('procesando', 'duda', 'emitida', 'error')),
  cae text, cae_vto date, error text, obs text,
  registrada boolean not null default false, link text,
  tomada timestamptz not null default now(), creado timestamptz not null default now(), emitida_en timestamptz,
  check (tipo = 'FC' or asociada is not null),
  check (estado <> 'emitida' or (cae is not null and numero is not null))
);
create unique index facturas_numero on crm_giwa.facturas (entorno, (emisor ->> 'cuit'), punto_venta, tipo, numero) where numero is not null;
create index facturas_asociada on crm_giwa.facturas (asociada);
alter table crm_giwa.cobros add column factura_id uuid references crm_giwa.facturas(id), add column ajuste_nota numeric not null default 0;
create index cobros_factura on crm_giwa.cobros (factura_id) where factura_id is not null;

alter table crm_giwa.arca_emisores enable row level security;
alter table crm_giwa.arca_tickets enable row level security;
alter table crm_giwa.facturas enable row level security;
create policy equipo on crm_giwa.arca_emisores for select to authenticated using ((select crm_giwa.es_equipo()));
create policy equipo on crm_giwa.facturas for select to authenticated using ((select crm_giwa.es_equipo()));
create policy servidor on crm_giwa.arca_tickets for all to service_role using (true) with check (true);
revoke all on crm_giwa.arca_tickets from authenticated;
revoke insert, update, delete on crm_giwa.arca_emisores, crm_giwa.facturas from authenticated;

create function crm_giwa.arca_numero(pv int, nro int) returns text language sql immutable as $$
  select lpad(pv::text, 5, '0') || '-' || lpad(nro::text, 8, '0') $$;
-- La condición frente al IVA del cliente, con el código de ARCA (obligatorio)
create function crm_giwa.arca_iva(c text) returns int language sql immutable as $$
  select case crm_giwa.norm(c) when 'responsable inscripto' then 1 when 'exento' then 4 when 'monotributista' then 6 when 'monotributo' then 6 when 'consumidor final' then 5 end $$;

-- 1 · Reservar: valida y deja el pedido «procesando». Repetir el mismo id nunca crea otro comprobante.
create function crm_giwa.arca_reservar(p jsonb, quien text) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
declare
  f crm_giwa.facturas; a crm_giwa.facturas; e crm_giwa.arca_emisores; r crm_giwa.razones_sociales; x jsonb;
  vid uuid := (p ->> 'id')::uuid; t text := p ->> 'tipo'; lin jsonb := '[]'; tot numeric := 0; m numeric; emp text; pid text; pg jsonb; rec jsonb;
  vf date := (p ->> 'fecha')::date; vd date; vh date; vv date; usado numeric; otra text; tit text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('email', quien, 'role', 'authenticated')::text, true);
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into e from crm_giwa.arca_emisores where mail = quien and activo;
  if not found then raise exception 'Tu usuario no está habilitado para emitir en ARCA.'; end if;
  if vid is null or coalesce(t, '') not in ('FC', 'NC', 'ND') then raise exception 'Pedido incompleto.'; end if;
  perform pg_advisory_xact_lock(hashtext('arca-reservar'));
  select * into f from crm_giwa.facturas where id = vid for update;
  if found then
    if f.emisor_mail <> quien then raise exception 'Ese comprobante es de otra persona.'; end if;
    if f.estado = 'emitida' then return to_jsonb(f); end if;
    if f.estado = 'procesando' and f.tomada > now() - interval '90 seconds' then raise exception 'Ya se está emitiendo. Esperá un momento.'; end if;
    if f.numero is not null then   -- quedó sin respuesta: se consulta tal cual se mandó
      update crm_giwa.facturas set estado = 'procesando', tomada = now() where id = vid returning * into f;
      return to_jsonb(f);
    end if;
  end if;

  if vf is null then raise exception 'Falta la fecha.'; end if;
  if abs(vf - crm_giwa.hoy()) > 10 then raise exception 'ARCA acepta hasta 10 días antes o después de hoy.'; end if;
  vv := coalesce((p ->> 'vto')::date, vf);
  if vv < vf then raise exception 'El vencimiento no puede ser anterior a la fecha.'; end if;

  if t = 'FC' then
    vd := coalesce((p ->> 'desde')::date, vf); vh := coalesce((p ->> 'hasta')::date, vf);
    if vh < vd then raise exception 'El período termina antes de empezar.'; end if;
    select * into r from crm_giwa.razones_sociales where id = p ->> 'razon_id';
    if not found then raise exception 'Elegí la razón social del cliente.'; end if;
    emp := r.empresa_id;
    if not crm_giwa.cuit_ok(regexp_replace(coalesce(r.cuit, ''), '\D', '', 'g')) then raise exception 'El CUIT de % falta o no es válido.', r.nombre; end if;
    if crm_giwa.arca_iva(r.condicion_fiscal) is null then raise exception 'Falta la condición frente al IVA de %.', r.nombre; end if;
    rec := jsonb_build_object('rs', r.nombre, 'cuit', regexp_replace(r.cuit, '\D', '', 'g'), 'iva_id', crm_giwa.arca_iva(r.condicion_fiscal),
      'iva', case crm_giwa.arca_iva(r.condicion_fiscal) when 1 then 'Responsable Inscripto' when 4 then 'IVA Sujeto Exento' when 6 then 'Responsable Monotributo' else 'Consumidor Final' end,
      'dom', coalesce(r.direccion, ''), 'razon_id', r.id);
    if jsonb_typeof(p -> 'lineas') is distinct from 'array' or jsonb_array_length(p -> 'lineas') = 0 then raise exception 'Agregá al menos un concepto.'; end if;
    for x in select * from jsonb_array_elements(p -> 'lineas') loop
      m := round((x ->> 'monto')::numeric, 2); pid := null;
      select d.proyecto_id, coalesce(nullif(d.titulo, ''), d.id) into pid, tit from crm_giwa.desarrollos d join crm_giwa.proyectos y on y.id = d.proyecto_id where d.id = x ->> 'item_id' and y.empresa_id = emp;
      if pid is null then raise exception 'Hay un concepto que no es de ese cliente.'; end if;
      if coalesce(m, 0) <= 0 then raise exception 'Poné el importe de %.', tit; end if;
      if trim(coalesce(x ->> 'concepto', '')) = '' then raise exception 'Falta el concepto de %.', tit; end if;
      if exists (select 1 from jsonb_array_elements(lin) l where l ->> 'item_id' = x ->> 'item_id' and l ->> 'cuota_nro' = x ->> 'cuota_nro') then
        raise exception 'La cuota % de % está dos veces.', x ->> 'cuota_nro', tit; end if;
      -- la misma cuota ya facturada (desde acá o cargada a mano) y no anulada
      if e.entorno = 'prod' then
        select v.comprobante_nro into otra from crm_giwa.cobros v join crm_giwa.v_cobros_plata w on w.id = v.id
          where v.desarrollo_id = x ->> 'item_id' and v.cuota_nro = (x ->> 'cuota_nro')::int and w.monto > 0 and not w.anulado and v.ajuste_nota >= 0
            and coalesce(v.comprobante_nro, '') <> '' limit 1;
        if otra is not null then raise exception 'La cuota % de % ya está facturada (%).', x ->> 'cuota_nro', tit, otra; end if;
      end if;
      if exists (select 1 from crm_giwa.facturas o, jsonb_array_elements(o.items) l where o.id <> vid and o.entorno = e.entorno and o.tipo = 'FC' and o.numero is not null and o.estado <> 'error'
                   and l ->> 'item_id' = x ->> 'item_id' and l ->> 'cuota_nro' = x ->> 'cuota_nro'
                   and o.total > coalesce((select sum(n.total) from crm_giwa.facturas n where n.asociada = o.id and n.tipo = 'NC' and n.estado = 'emitida'), 0)) then
        raise exception 'La cuota % de % ya está emitida en ARCA.', x ->> 'cuota_nro', tit; end if;
      tot := tot + m;
      lin := lin || jsonb_build_object('item_id', x ->> 'item_id', 'proy_id', pid, 'concepto', trim(x ->> 'concepto'), 'cuota_nro', (x ->> 'cuota_nro')::int, 'monto', m);
    end loop;
  else
    select * into a from crm_giwa.facturas where id = (p ->> 'asociada')::uuid and estado = 'emitida' and entorno = e.entorno and emisor_mail = quien and tipo in ('FC', 'ND');
    if not found then raise exception 'No encontré la factura que corrige.'; end if;
    if t = 'ND' and a.tipo <> 'FC' then raise exception 'La nota de débito se hace sobre una factura.'; end if;
    if vf < a.fecha then raise exception 'La nota no puede ser anterior a la factura.'; end if;
    if trim(coalesce(p ->> 'motivo', '')) = '' then raise exception 'Escribí el motivo de la nota.'; end if;
    tot := round((p ->> 'importe')::numeric, 2);
    if coalesce(tot, 0) <= 0 then raise exception 'Completá el importe.'; end if;
    if t = 'NC' then
      select a.total - coalesce(sum(total), 0) into usado from crm_giwa.facturas where asociada = a.id and tipo = 'NC' and estado <> 'error' and id <> vid;
      if tot > usado then raise exception 'El importe supera lo que queda de la factura.'; end if;
    end if;
    if e.entorno = 'prod' then
      if not a.registrada then raise exception 'La factura todavía no está cargada en Facturación.'; end if;
      if t = 'NC' and exists (select 1 from crm_giwa.cobros where factura_id = a.id and (deposito_fecha is not null or transf_fecha is not null)) then
        raise exception 'Esa factura ya está cobrada: hacé la nota en ARCA y cargala con Carga manual.'; end if;
    end if;
    emp := a.empresa_id; rec := a.receptor; vd := a.desde; vh := a.hasta;
    lin := jsonb_build_array(jsonb_build_object('concepto', trim(p ->> 'motivo'), 'monto', tot));
  end if;

  select jsonb_build_object('titular', titular, 'banco', banco, 'cbu', cbu, 'alias', alias) into pg from crm_giwa.usuarios
    where mail = quien and coalesce(titular, '') <> '' and coalesce(cbu, '') <> '' and coalesce(banco, '') <> '' and coalesce(alias, '') <> '';
  insert into crm_giwa.facturas as q (id, emisor_mail, entorno, tipo, punto_venta, empresa_id, emisor, receptor, pago, items, asociada, fecha, desde, hasta, vto, total)
  values (vid, quien, e.entorno, t, e.punto_venta, emp,
    jsonb_build_object('nombre', e.nombre, 'cuit', e.cuit, 'dom', e.domicilio, 'iibb', e.iibb, 'ini', to_char(e.inicio, 'DD/MM/YYYY')), rec, case when t <> 'NC' then pg end, lin, a.id, vf, vd, vh, vv, tot)
  on conflict (id) do update set entorno = excluded.entorno, tipo = excluded.tipo, punto_venta = excluded.punto_venta, empresa_id = excluded.empresa_id, emisor = excluded.emisor,
    receptor = excluded.receptor, pago = excluded.pago, items = excluded.items, asociada = excluded.asociada, fecha = excluded.fecha, desde = excluded.desde, hasta = excluded.hasta,
    vto = excluded.vto, total = excluded.total, estado = 'procesando', error = null, tomada = now()
  returning * into f;
  return to_jsonb(f);
end $$;

-- 2 · El número se guarda antes de pedir el CAE: si se corta la conexión, se sabe por cuál preguntar
create function crm_giwa.arca_numerar(fid uuid, nro int) returns void
language plpgsql security definer set search_path = crm_giwa, public as $$
declare f crm_giwa.facturas; o crm_giwa.facturas;
begin
  perform pg_advisory_xact_lock(hashtext('arca-numerar'));
  select * into strict f from crm_giwa.facturas where id = fid for update;
  if f.estado <> 'procesando' then raise exception 'El comprobante no se está emitiendo.'; end if;
  select * into o from crm_giwa.facturas where id <> fid and entorno = f.entorno and emisor ->> 'cuit' = f.emisor ->> 'cuit' and punto_venta = f.punto_venta
    and tipo = f.tipo and numero is not null and estado in ('procesando', 'duda') limit 1;
  if found then raise exception 'Hay un comprobante anterior sin respuesta de ARCA (%): primero consultalo en la lista.', crm_giwa.arca_numero(o.punto_venta, o.numero); end if;
  update crm_giwa.facturas set numero = nro, tomada = now() where id = fid;
end $$;

-- La factura que corrige una nota: ARCA pide sus datos
create function crm_giwa.arca_asociada(fid uuid) returns jsonb
language sql stable security definer set search_path = crm_giwa, public as $$
  select to_jsonb(a) from crm_giwa.facturas f join crm_giwa.facturas a on a.id = f.asociada where f.id = fid $$;

-- 3 · Lo que contestó ARCA. Uno emitido no cambia más
create function crm_giwa.arca_resultado(fid uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
declare f crm_giwa.facturas; est text := p ->> 'estado';
begin
  select * into strict f from crm_giwa.facturas where id = fid for update;
  if f.estado = 'emitida' then return to_jsonb(f); end if;
  update crm_giwa.facturas set estado = est, cae = p ->> 'cae', cae_vto = (p ->> 'cae_vto')::date, obs = p ->> 'obs',
    error = case when est <> 'emitida' then p ->> 'error' end, numero = case when est = 'error' then null else numero end,
    emitida_en = case when est = 'emitida' then now() end
  where id = fid returning * into f;
  return to_jsonb(f);
end $$;

-- 4 · Cargar en Facturación. Aparte del CAE: si algo falla acá, el comprobante ya está a salvo y se reintenta
create function crm_giwa.arca_registrar(fid uuid) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
declare f crm_giwa.facturas; a crm_giwa.facturas; c crm_giwa.cobros; r jsonb; ids text[]; nro text; quedan numeric; parte numeric; resto numeric; n int; i int := 0; x jsonb;
begin
  select * into strict f from crm_giwa.facturas where id = fid for update;
  if f.estado <> 'emitida' or f.registrada or f.entorno <> 'prod' then return to_jsonb(f); end if;
  perform set_config('request.jwt.claims', jsonb_build_object('email', f.emisor_mail, 'role', 'authenticated')::text, true);
  perform set_config('crm_giwa.arca', '1', true);
  nro := crm_giwa.arca_numero(f.punto_venta, f.numero);
  if f.tipo = 'FC' then
    r := crm_giwa.registrar_cobro(jsonb_build_object('tipo_comp', 'Factura C', 'nro_fact', nro, 'fecha', f.fecha, 'moneda', 'ARS', 'forma_pago', 'Factura emitida', 'monto', f.total, 'partes', f.items));
    select array_agg(v) into ids from jsonb_array_elements_text(r -> 'ids') v;
    update crm_giwa.cobros set factura_id = f.id, razon_social_fc = f.receptor ->> 'rs', cuit_destino = f.receptor ->> 'cuit' where id = any (ids);
    for x in select * from jsonb_array_elements(f.items) loop   -- horas de soporte por autorizar: quedan autorizadas, como en Nueva factura
      if exists (select 1 from crm_giwa.v_soporte_por_autorizar where item_id = x ->> 'item_id') then perform crm_giwa.autorizar_soporte(x ->> 'item_id'); end if;
    end loop;
  else
    select * into strict a from crm_giwa.facturas where id = f.asociada for update;
    select count(*), sum(monto_ars) into n, quedan from crm_giwa.cobros where factura_id = a.id and ref_id is null;
    if coalesce(n, 0) = 0 then raise exception 'No encontré la factura en Facturación.'; end if;
    if f.tipo = 'ND' then
      select * into c from crm_giwa.cobros where factura_id = a.id order by orden limit 1;
      insert into crm_giwa.cobros (id, proyecto_id, desarrollo_id, forma_pago, cuit_destino, razon_social_fc, concepto_fc, cuota_nro, tipo_comprobante, comprobante_nro, comprobante_fecha,
                                   factura_owner, moneda_factura, monto_ars, total_usd, ajuste_acumulado, cobrado_ars, factura_id, ajuste_nota)
      values (crm_giwa.proximo_id('C', 'cobros', 4), c.proyecto_id, c.desarrollo_id, 'Factura emitida', c.cuit_destino, c.razon_social_fc, f.items -> 0 ->> 'concepto', c.cuota_nro, 'Nota de débito C', nro, f.fecha,
              c.factura_owner, 'ARS', f.total, case when c.monto_ars > 0 then round(c.total_usd * f.total / c.monto_ars) else 0 end, 0, 0, f.id, -f.total);
    else
      if exists (select 1 from crm_giwa.cobros where factura_id = a.id and (deposito_fecha is not null or transf_fecha is not null)) then
        raise exception 'La factura se cobró mientras tanto: cargá la nota con Carga manual.'; end if;
      resto := f.total;
      for c in select * from crm_giwa.cobros where factura_id = a.id and ref_id is null order by orden loop
        i := i + 1;
        if f.total >= quedan then   -- anula: la nota y la factura se cancelan y la cuota vuelve a quedar por facturar
          insert into crm_giwa.cobros (id, proyecto_id, desarrollo_id, forma_pago, cuit_destino, razon_social_fc, concepto_fc, cuota_nro, tipo_comprobante, comprobante_nro, comprobante_fecha,
                                       factura_owner, moneda_factura, monto_ars, total_usd, ajuste_acumulado, cobrado_ars, deposito_fecha, transf_fecha, ref_id, factura_id, ajuste_nota)
          values (crm_giwa.proximo_id('C', 'cobros', 4), c.proyecto_id, c.desarrollo_id, 'Nota de crédito', c.cuit_destino, c.razon_social_fc, f.items -> 0 ->> 'concepto', c.cuota_nro, 'Nota de crédito C', nro, f.fecha,
                  c.factura_owner, 'ARS', -c.monto_ars, -c.total_usd, 0, -c.monto_ars, f.fecha, f.fecha, c.id, f.id, c.monto_ars);
          update crm_giwa.cobros set deposito_fecha = f.fecha, transf_fecha = f.fecha, cobrado_ars = monto_ars, ajuste_nota = -monto_ars where id = c.id;
          -- no es una transferencia real: no descuenta gastos ni el saldo a favor del socio (disparadores fija_descuento y usa_saldo)
          update crm_giwa.cobros set descuento_gastos = 0 where id = c.id;
          delete from crm_giwa.socio_saldo_usos where cobro_id = c.id;
        else                        -- parcial: baja lo que falta cobrar; con varias líneas, en proporción
          parte := case when i = n then resto else round(f.total * c.monto_ars / quedan, 2) end; resto := resto - parte;
          update crm_giwa.cobros set monto_ars = c.monto_ars - parte, total_usd = round(c.total_usd * (c.monto_ars - parte) / c.monto_ars),
            ajuste_nota = case when c.ajuste_nota < 0 then parte - c.monto_ars else c.ajuste_nota + parte end,
            concepto_fc = c.concepto_fc || ' (menos nota de crédito ' || nro || ')' where id = c.id;
        end if;
      end loop;
    end if;
    perform crm_giwa.sincronizar_alertas_facturacion();
  end if;
  update crm_giwa.facturas set registrada = true where id = fid returning * into f;
  return to_jsonb(f);
end $$;

-- El PDF en Drive
create function crm_giwa.arca_link(fid uuid, link text) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if arca_link.link !~ '^https://(drive|docs)\.google\.com/' then raise exception 'El link no es de Drive.'; end if;
  update crm_giwa.facturas f set link = arca_link.link where f.id = fid and f.estado = 'emitida';
  if not found then raise exception 'No encontré el comprobante.'; end if;
  update crm_giwa.cobros set link_fc = arca_link.link where factura_id = fid;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function crm_giwa.arca_reservar(jsonb, text), crm_giwa.arca_numerar(uuid, int), crm_giwa.arca_resultado(uuid, jsonb), crm_giwa.arca_registrar(uuid), crm_giwa.arca_asociada(uuid) from public, authenticated, anon;
grant execute on function crm_giwa.arca_reservar(jsonb, text), crm_giwa.arca_numerar(uuid, int), crm_giwa.arca_resultado(uuid, jsonb), crm_giwa.arca_registrar(uuid), crm_giwa.arca_asociada(uuid) to service_role;
revoke all on function crm_giwa.arca_link(uuid, text) from public, anon;

-- Un comprobante con CAE no se edita ni se borra: se corrige con una nota
create function crm_giwa._cobro_con_cae() returns trigger language plpgsql set search_path = crm_giwa, public as $$
begin
  if old.factura_id is null or coalesce(current_setting('crm_giwa.arca', true), '') = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then raise exception 'Tiene CAE de ARCA: no se borra, se anula con una nota de crédito.'; end if;
  if (new.factura_id, new.proyecto_id, new.desarrollo_id, new.cuota_nro, new.tipo_comprobante, new.comprobante_nro, new.comprobante_fecha, new.moneda_factura, new.monto_ars, new.cuit_destino, new.razon_social_fc, new.factura_owner, new.ref_id, new.ajuste_nota)
     is distinct from (old.factura_id, old.proyecto_id, old.desarrollo_id, old.cuota_nro, old.tipo_comprobante, old.comprobante_nro, old.comprobante_fecha, old.moneda_factura, old.monto_ars, old.cuit_destino, old.razon_social_fc, old.factura_owner, old.ref_id, old.ajuste_nota) then
    raise exception 'Tiene CAE de ARCA: no se edita, se corrige con una nota de crédito o de débito.'; end if;
  if (new.deposito_fecha, new.transf_fecha, new.cobrado_ars) is distinct from (old.deposito_fecha, old.transf_fecha, old.cobrado_ars)
     and (old.ref_id is not null or exists (select 1 from crm_giwa.cobros n where n.ref_id = old.id)) then
    raise exception 'Esa factura está anulada con una nota de crédito.'; end if;
  return new;
end $$;
create trigger con_cae before update or delete on crm_giwa.cobros for each row execute function crm_giwa._cobro_con_cae();

-- Las vistas de «qué falta facturar» miran monto + ajuste_nota. Se parte de la definición vigente y se cambia sólo eso
do $$
declare d text; c record;
begin
  for c in select * from (values
    ('v_cobros_plata',      'es_nc(n.tipo_comprobante)))) AS anulado', 'es_nc(n.tipo_comprobante)))) AS anulado, c.ajuste_nota', 1),
    ('v_cobros_det',        'COALESCE(m.empresa, ''''::text) AS empresa', 'COALESCE(m.empresa, ''''::text) AS empresa, v.ajuste_nota', 1),
    ('v_cobros_mes',        '(monto > (0)::numeric)', '((monto + ajuste_nota) > (0)::numeric)', 1),
    ('v_facturar_base',     'sum(c.monto)', 'sum((c.monto + c.ajuste_nota))', 1),
    ('v_alertas_admin',     '(v_cobros_det.monto > (0)::numeric)', '((v_cobros_det.monto + v_cobros_det.ajuste_nota) > (0)::numeric)', 1),
    ('v_proyectos_plata',   '(v_cobros_plata.monto > (0)::numeric)', '((v_cobros_plata.monto + v_cobros_plata.ajuste_nota) > (0)::numeric)', 1),
    ('v_desarrollos_plata', '(c.monto > (0)::numeric)', '((c.monto + c.ajuste_nota) > (0)::numeric)', 1),
    ('v_desarrollos_plata', 'COALESCE(sum(c.monto), (0)::numeric) AS facturado', 'COALESCE(sum(c.monto), (0)::numeric) AS facturado, COALESCE(sum((c.monto + c.ajuste_nota)), (0)::numeric) AS descontado', 1),
    ('v_desarrollos_plata', 'COALESCE(f.facturado, (0)::numeric) AS facturado', 'COALESCE(f.facturado, (0)::numeric) AS facturado, COALESCE(f.descontado, (0)::numeric) AS descontado', 1),
    ('v_desarrollos_plata', '(total_ars - facturado)', '(total_ars - descontado)', 3)
  ) as t(vista, de, a, veces) loop
    d := pg_get_viewdef(('crm_giwa.' || c.vista)::regclass);
    if (length(d) - length(replace(d, c.de, ''))) / length(c.de) <> c.veces then raise exception 'La vista % cambió: revisar «%»', c.vista, c.de; end if;
    execute format('create or replace view crm_giwa.%I with (security_invoker = true) as %s', c.vista, replace(d, c.de, c.a));
  end loop;
end $$;

-- Lo emitido, para la pantalla. «queda»: hasta cuánto se le puede hacer una nota de crédito
create view crm_giwa.v_arca_facturas with (security_invoker = true) as
  select f.*, case when f.numero is not null then crm_giwa.arca_numero(f.punto_venta, f.numero) end as nro, e.nombre as empresa,
    f.total - coalesce((select sum(n.total) from crm_giwa.facturas n where n.asociada = f.id and n.tipo = 'NC' and n.estado <> 'error'), 0) as queda,
    a.tipo as asoc_tipo, crm_giwa.arca_numero(a.punto_venta, a.numero) as asoc_nro, a.fecha as asoc_fecha,
    exists (select 1 from crm_giwa.cobros c where c.factura_id = f.id and c.deposito_fecha is not null and c.ajuste_nota <> -c.monto_ars) as cobrada
  from crm_giwa.facturas f join crm_giwa.empresas e on e.id = f.empresa_id left join crm_giwa.facturas a on a.id = f.asociada;
reset role;
