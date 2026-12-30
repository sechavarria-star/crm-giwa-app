-- Transferí otro monto (30/12/2026): lo que se le transfirió a Diego, a qué cobros se imputa y lo que queda a favor, en un solo paso.
--   · transferir_a_socio: guarda el importe como saldo y marca los cobros elegidos, que se descuentan de ese saldo.
--     Si la plata más el saldo que había no alcanza, no guarda nada. Sin pagos parciales de un cobro.
--   · _avisar_cobro: un solo comentario por cliente, con lo transferido, lo que cubre y lo que queda a favor.
-- marcar_transferido_socio y registrar_deposito siguen igual.
set role crm_giwa_dev;

drop function if exists crm_giwa._avisar_cobro(text[], text, date);
create or replace function crm_giwa._avisar_cobro(ids text[], que text, fecha date, transferido numeric default null) returns boolean
language plpgsql as $function$
declare
  x record; tid text; txt text; quienes text; mails text[]; yo text := coalesce(crm_giwa.mi_mail(), '');
  total numeric := 0; favor numeric := 0; dia text := to_char(fecha, 'DD/MM');
begin
  if coalesce(array_length(ids, 1), 0) = 0 then return true; end if;
  if que = 'deposito' then
    select string_agg('@' || trim(nombre), ' ' order by orden), array_agg(crm_giwa.norm_mail(mail)) into quienes, mails
      from crm_giwa.usuarios where es_giwa and activo and crm_giwa.norm_mail(mail) <> yo;
  else   -- transferencia: Diego (D1) le transfiere a Victoria (V3); Victoria o Sebastián, a Diego
    select '@' || trim(nombre), array[crm_giwa.norm_mail(mail)] into quienes, mails from crm_giwa.usuarios
     where id = case when yo = (select crm_giwa.norm_mail(mail) from crm_giwa.usuarios where id = 'D1') then 'V3' else 'D1' end and activo;
    select coalesce(sum(socio), 0) into total from crm_giwa.v_reparto_socio where id = any (ids);
    select coalesce(sum(resta), 0) into favor from crm_giwa.v_socio_saldos;
  end if;
  if quienes is null then return true; end if;
  for x in
    select v.empresa, sum(v.monto) as monto, coalesce(sum(r.socio), 0) as socio,
           coalesce(sum((select sum(u.monto) from crm_giwa.socio_saldo_usos u where u.cobro_id = v.id)), 0) as usado,
           array_agg(distinct v.desarrollo_id) filter (where coalesce(v.desarrollo_id, '') <> '') as devs, min(v.proyecto_id) as proy
      from crm_giwa.v_cobros_det v left join crm_giwa.v_reparto_socio r on r.id = v.id
     where v.id = any (ids) group by v.empresa
  loop
    txt := quienes || case
      when que = 'deposito' then ' cobramos ' || crm_giwa._plata(x.monto) || ' de ' || rtrim(coalesce(x.empresa, '—'), '.') || '.'
      when x.usado = 0 then ' te transferí ' || crm_giwa._plata(x.socio) || ' por ' || coalesce(x.empresa, '—') || ', el ' || dia || '.'
      when x.usado < x.socio then ' te transferí ' || crm_giwa._plata(x.socio - x.usado) || ' por ' || coalesce(x.empresa, '—') || ', el ' || dia ||
           '. Los otros ' || crm_giwa._plata(x.usado) || ' salen del saldo a favor que había.'
      else ' quedan cubiertos ' || crm_giwa._plata(x.socio) || ' por ' || coalesce(x.empresa, '—') ||
           case when coalesce(transferido, 0) > 0 then ' con los ' || crm_giwa._plata(transferido) || ' que te transferí el ' || dia ||
                     case when transferido < total then ' y el saldo a favor que había' else '' end
                else ' con el saldo a favor que había' end || '.' end
      || case when que <> 'deposito' and x.usado > 0 and favor > 0 then ' Quedan ' || crm_giwa._plata(favor) || ' a favor.' else '' end;
    select t.id into tid from crm_giwa.tareas t
     where coalesce(t.tipo, '') ~* 'administr' and crm_giwa.cat_admin(t.titulo, t.alerta_tipo) = 'factur'
       and (crm_giwa.refs_tarea(t.proyecto_id, t.desarrollo_id)).iids && x.devs
       and crm_giwa.canon_tarea(t.estado) <> 'cancelada'
     order by crm_giwa.canon_tarea(t.estado) = 'finalizada', t.vencimiento desc nulls last limit 1;
    if tid is not null then
      perform crm_giwa.comentar(jsonb_build_object('tarea_id', tid, 'texto', txt));
    elsif x.proy is not null then
      perform crm_giwa.comentar(jsonb_build_object('proyecto_id', x.proy, 'texto', txt));
      perform crm_giwa._tg_avisar(mails, crm_giwa._tg_esc(crm_giwa.nombre_usuario(yo) || ': ' || txt), 'mencion');
    end if;
  end loop;
  return true;
exception when others then
  return false;
end $function$;

create or replace function crm_giwa._plata(n numeric) returns text language sql immutable as $$
  select '$ ' || translate(to_char(n, 'FM999,999,999,990.00'), ',.', '.,')
$$;

create or replace function crm_giwa.transferir_a_socio(p_ids text[], p_monto numeric, p_fecha date, p_nota text default null) returns jsonb
language plpgsql set search_path to 'crm_giwa', 'public' as $$
declare v_ids text[]; n int; toca numeric; hay numeric; aviso boolean := true;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if crm_giwa._transfiere_diego() then raise exception 'El saldo a favor es sólo de lo que se le transfiere a Diego.'; end if;
  if p_fecha is null then raise exception 'Falta la fecha'; end if;
  if coalesce(p_monto, 0) < 0 then raise exception 'El monto no puede ser negativo'; end if;
  select coalesce(array_agg(distinct i), '{}') into v_ids from unnest(p_ids) i;
  if coalesce(p_monto, 0) = 0 and cardinality(v_ids) = 0 then raise exception 'Poné cuánto le transferiste o elegí un cobro'; end if;
  perform pg_advisory_xact_lock(hashtext('crm_giwa.socio_saldos'));
  if coalesce(p_monto, 0) > 0 then perform crm_giwa.registrar_saldo_socio(p_monto, p_fecha, p_nota); end if;
  if cardinality(v_ids) > 0 then
    select count(*), coalesce(sum(socio), 0) into n, toca from crm_giwa.v_reparto_socio where id = any (v_ids) and not hecho;
    if n <> cardinality(v_ids) then raise exception 'Alguno de los cobros ya se transfirió. Actualizá la pantalla.'; end if;
    select coalesce(sum(resta), 0) into hay from crm_giwa.v_socio_saldos;
    if toca > hay then raise exception 'No alcanza: faltan %', crm_giwa._plata(toca - hay); end if;
    perform crm_giwa.marcar_fecha_cobros(v_ids, 'fecha_transf', p_fecha);
    aviso := crm_giwa._avisar_cobro(v_ids, 'socio', p_fecha, p_monto);
  end if;
  return jsonb_build_object('ok', true, 'marcados', cardinality(v_ids), 'aviso', aviso,
                            'a_favor', (select coalesce(sum(resta), 0) from crm_giwa.v_socio_saldos));
end $$;
revoke all on function crm_giwa.transferir_a_socio(text[], numeric, date, text) from public;
grant execute on function crm_giwa.transferir_a_socio(text[], numeric, date, text), crm_giwa._plata(numeric) to authenticated;

reset role;
