-- crm_giwa · corrección de datos pedida por Victoria · 30/12/2026 (después de 20261230121000). Sin comentarios, mails ni Telegram.
begin;
do $m$
declare x record; a jsonb; d jsonb;
begin
  for x in select * from (values ('T-0086', null::date, 'URBA: la 2da cuota se factura al entregar'),
                                 ('T-0094', '2026-12-30'::date, 'Prodigy Lector: entregado el 14/12, toca facturar la 2da cuota')) v(id, f, motivo) loop
    select to_jsonb(t) into a from crm_giwa.tareas t where t.id = x.id and crm_giwa.canon_tarea(t.estado) not in ('finalizada', 'cancelada');
    if a is null then raise exception 'No está abierta %', x.id; end if;
    update crm_giwa.tareas t set vencimiento = x.f, estado = 'En progreso', enviada = false where t.id = x.id returning to_jsonb(t) into d;
    insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
    values ('v.gagey@giwa-ia.com', 'tareas', x.id, 'editar', a, d, 'Pedido de Victoria 30/12/2026: ' || x.motivo);
  end loop;
end $m$;
commit;
