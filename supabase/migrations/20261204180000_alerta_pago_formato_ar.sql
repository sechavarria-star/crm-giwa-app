-- crm_giwa · alerta «Pago a proveedor»: el monto con formato argentino (5.297.500,00), no 5,297,500.00 · 04/12/2026
-- Sólo cambia el to_char del detalle; el resto de _alerta_pago_gasto queda igual.
create or replace function crm_giwa._alerta_pago_gasto(gid text) returns void language plpgsql as $function$
declare g record; tid text; adm text; tit text;
begin
  select x.*, coalesce(v.razon_social, '') as prov into g
    from crm_giwa.gastos_internos x left join crm_giwa.proveedores v on v.id = x.proveedor_id where x.id = gid;
  if not found then return; end if;
  select t.id into tid from crm_giwa.tareas t
   where t.origen = gid and t.alerta_tipo = 'Pago a proveedor' and crm_giwa.canon_tarea(t.estado) not in ('finalizada', 'cancelada')
   order by t.id limit 1;
  if g.proveedor_id is not null and g.pagado is null and g.vence is not null then
    tit := 'Pago a proveedor · ' || g.prov || coalesce(' · ' || nullif(trim(coalesce(g.datos_fc ->> 'tipo', '') || ' ' || coalesce(g.datos_fc ->> 'numero', '')), ''), '');
    if tid is null then
      adm := coalesce((select u.mail from crm_giwa.usuarios u where u.activo and u.es_giwa and u.rol ~* 'administr' order by u.orden limit 1), crm_giwa.mi_mail());
      perform crm_giwa._alta_tarea(jsonb_build_object('type', 'Administración', 'title', tit,
        'detail', g.descripcion || ' · ' || g.moneda || ' ' ||
                  translate(to_char(case when g.moneda = 'USD' then g.monto_usd else g.monto_ars end, 'FM999,999,999,990.00'), ',.', '.,') ||
                  '. Se cierra sola al registrar el pago del gasto.',
        'assignees', adm, 'due', g.vence::text, 'frequency', 'Única', 'alertType', 'Pago a proveedor', 'origin', gid));
    else
      update crm_giwa.tareas set vencimiento = g.vence, titulo = tit where id = tid;
    end if;
  elsif tid is not null then
    update crm_giwa.tareas set estado = 'Finalizada', enviada = true where id = tid;
    perform crm_giwa._comentar_tarea(tid, case when g.pagado is not null then 'Cerrada: pago registrado el ' || to_char(g.pagado, 'DD/MM/YYYY') || '.'
                                              else 'Cerrada: el gasto ya no está a pagar.' end);
  end if;
end $function$;

-- Las 2 alertas de URBA que ya se crearon con el formato viejo
update crm_giwa.tareas set descripcion = replace(descripcion, 'ARS 5,297,500.00', 'ARS 5.297.500,00')
 where id in ('T-0109', 'T-0110') and alerta_tipo = 'Pago a proveedor';
