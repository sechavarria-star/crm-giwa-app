-- Tarifas de mensajería con el actualizador del dólar (09/12/2026, pedido de Vicky)
--   · SMS y RCS en Contrataciones › Canales.
--   · tarifas_fuentes: de qué página oficial sale cada tarifa en USD (WhatsApp: calculadora pública de Meta; SMS: lista de Twilio).
--     RCS no tiene una fuente oficial para Argentina: se carga a mano, a confirmar.
--   · Se cuelga de bcra_pedidos: cuando el ciclo del BCRA pide el dólar, se piden las tarifas (una vez por día);
--     en la vuelta siguiente se leen y los pesos de lo que se paga por mensaje quedan al TC del día.
--   · Si la página no responde, cambia de formato o el valor salta a menos de la mitad o más del doble, queda el anterior
--     y el motivo en `estado`. Un error acá nunca frena la carga del dólar.
--   No cambia los costos ya guardados en proyecto_costos.
set role crm_giwa_dev;

do $mig$
begin
  if not exists (select 1 from crm_giwa.contrataciones where producto ~* '\msms\M') then
    perform crm_giwa.guardar_contratacion('{"categoria":"Canales","producto":"SMS · Twilio (AR)","unidad":"Mensaje","costo_usd":"0.1034","tipo":"Proveedor"}');
  end if;
  if not exists (select 1 from crm_giwa.contrataciones where producto ~* '\mrcs\M') then
    perform crm_giwa.guardar_contratacion('{"categoria":"Canales","producto":"Google RCS · mensaje (AR, a confirmar)","unidad":"Mensaje","costo_usd":"0.03","tipo":"Proveedor"}');
  end if;
end $mig$;

create table if not exists crm_giwa.tarifas_fuentes (
  contratacion_id text primary key references crm_giwa.contrataciones(id) on delete cascade,
  formato   text not null check (formato in ('meta', 'twilio')),
  url       text not null,
  pedido_id bigint,          -- respuesta que se espera (pg_net)
  pedido    timestamptz,
  leida     timestamptz,     -- última vez que se confirmó el valor en la fuente
  estado    text
);
alter table crm_giwa.tarifas_fuentes enable row level security;
drop policy if exists equipo on crm_giwa.tarifas_fuentes;
create policy equipo on crm_giwa.tarifas_fuentes for select to authenticated using ((select crm_giwa.es_equipo()));
revoke all on crm_giwa.tarifas_fuentes from anon, authenticated;
grant select on crm_giwa.tarifas_fuentes to authenticated;

insert into crm_giwa.tarifas_fuentes (contratacion_id, formato, url)
select c.id, 'meta', 'https://whatsappbusiness.com/wp-json/wab/v1/pricing?market=AR&currency=USD&category=' || f.cat
from (values ('marketing', 'Marketing'), ('utilidad', 'Utility'), ('autenticación', 'Authentication'), ('servicio', 'Service')) f(txt, cat)
join crm_giwa.contrataciones c on c.categoria = 'Canales' and c.producto ~* ('whatsapp.*' || f.txt)
union all
select id, 'twilio', 'https://assets.cdn.prod.twilio.com/pricing-csv/SMSPricing.csv' from crm_giwa.contrataciones where producto = 'SMS · Twilio (AR)'
on conflict (contratacion_id) do nothing;

-- El valor en USD que dice la respuesta. Twilio: el más alto entre las operadoras de Argentina
create or replace function crm_giwa._tarifa_leer(formato text, cuerpo text) returns numeric
language sql immutable set search_path = '' as $$
  select case formato
    when 'meta' then (cuerpo::jsonb ->> 'quote')::numeric
    when 'twilio' then (select max(x[1]::numeric) from regexp_matches(cuerpo, '^"?AR"?,[^\n]*,"?([0-9]+\.[0-9]+)"?\r?$', 'gn') x) end
$$;

create or replace function crm_giwa.tarifas_pedir() returns int
language plpgsql security definer set search_path = '' as $$
declare f record; n int := 0;
begin
  for f in select contratacion_id, url from crm_giwa.tarifas_fuentes where pedido is null or pedido < now() - interval '20 hours' loop
    update crm_giwa.tarifas_fuentes set pedido = now(), pedido_id = net.http_get(url := f.url, timeout_milliseconds := 20000)
    where contratacion_id = f.contratacion_id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function crm_giwa.tarifas_procesar() returns int
language plpgsql security definer set search_path = '' as $$
declare f record; v numeric; e text; n int := 0; tc numeric := (select valor from crm_giwa.v_tipo_cambio_hoy);
begin
  for f in select t.contratacion_id cid, t.formato, t.url, c.costo_usd usd, h.status_code cod, h.content cuerpo
           from crm_giwa.tarifas_fuentes t join crm_giwa.contrataciones c on c.id = t.contratacion_id join net._http_response h on h.id = t.pedido_id loop
    v := null; e := null;
    if f.cod is distinct from 200 then e := 'error HTTP ' || coalesce(f.cod::text, 'sin respuesta');
    else
      begin v := round(crm_giwa._tarifa_leer(f.formato, f.cuerpo), 4); exception when others then v := null; end;
      if coalesce(v, 0) <= 0 then e := 'la fuente cambió de formato';
      elsif f.usd > 0 and (v < f.usd / 2 or v > f.usd * 2) then e := 'revisar a mano: la fuente dice USD ' || v; end if;
    end if;
    if e is null and v is distinct from f.usd then
      update crm_giwa.contrataciones set costo_usd = v where id = f.cid;
      insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
      values ('actualizador', 'contrataciones', f.cid, 'editar', jsonb_build_object('costo_usd', f.usd), jsonb_build_object('costo_usd', v), 'Tarifa oficial: ' || f.url);
      n := n + 1;
    end if;
    update crm_giwa.tarifas_fuentes set pedido_id = null, estado = coalesce(e, 'ok'), leida = case when e is null then now() else leida end where contratacion_id = f.cid;
  end loop;
  update crm_giwa.tarifas_fuentes set pedido_id = null, estado = 'sin respuesta' where pedido_id is not null and pedido < now() - interval '5 hours';
  if tc > 0 then
    update crm_giwa.contrataciones set costo_ars = round(costo_usd * tc, 2)
    where unidad = 'Mensaje' and costo_usd > 0 and costo_ars is distinct from round(costo_usd * tc, 2);
  end if;
  return n;
end $$;

create or replace function crm_giwa._tarifas_con_el_tc() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_op = 'INSERT' then perform crm_giwa.tarifas_pedir(); else perform crm_giwa.tarifas_procesar(); end if;
  exception when others then raise warning 'tarifas de mensajería: %', sqlerrm;   -- el dólar se carga igual
  end;
  return null;
end $$;
drop trigger if exists tarifas on crm_giwa.bcra_pedidos;
create trigger tarifas after insert or update on crm_giwa.bcra_pedidos for each statement execute function crm_giwa._tarifas_con_el_tc();

revoke all on function crm_giwa.tarifas_pedir(), crm_giwa.tarifas_procesar(), crm_giwa._tarifas_con_el_tc() from public, anon, authenticated;

reset role;
