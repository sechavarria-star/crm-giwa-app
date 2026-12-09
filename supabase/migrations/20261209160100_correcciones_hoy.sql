-- crm_giwa · correcciones de datos pedidas por Victoria · 09/12/2026 (después de 20261209160000). Sin comentarios, mails ni Telegram.
begin;
create temp table _c (o int, tabla text, id text, cambio jsonb, motivo text) on commit drop;
insert into _c values
  (1, 'cobros', 'C-0047', '{"cuota_nro": 2}', 'Hospital, abono de noviembre: es la cuota 2'),
  (2, 'cobros', 'C-0046', '{"cuota_nro": 2}', 'Farewell: es la cuota 2'),
  (3, 'cobros', 'C-0002', '{"cuota_nro": 2}', 'Redsom Odonto: es la cuota 2'),
  (4, 'cobros', 'C-0049', '{"deposito_fecha": "2026-10-05", "transf_fecha": "2026-10-05"}', 'Grunwaldt, desarrollo, cuota 2: se cobró en octubre (día y mes invertidos)'),
  (5, 'desarrollos', 'D-0098', '{"fecha_ajuste_cuota": "2026-10-07"}', 'Prodigy Atención: último ajuste por IPC antes de renovar'),
  (6, 'tareas', 'T-0089', '{"vencimiento": "2027-01-01"}', 'IPC de enero para todos: Prodigy Atención'),
  (7, 'tareas', 'T-0075', '{"vencimiento": "2027-01-01"}', 'IPC de enero para todos: Redsom'),
  (8, 'tareas', 'T-0055', '{"vencimiento": "2026-12-05"}', 'Prodigy Resultados: falta facturar diciembre'),
  (9, 'tareas', 'T-0058', '{"estado": "Finalizada", "enviada": true}', 'Grunwaldt: repetida, queda la mensual'),
  (10, 'tareas', 'T-0078', '{"vencimiento": "2026-12-03"}', 'Cargar gastos del mes: queda un solo aviso, con el comentario de Diego');
do $m$
declare x record; a jsonb; d jsonb; s text;
begin
  for x in select * from _c order by o loop
    execute format('select to_jsonb(t) from crm_giwa.%I t where id = $1', x.tabla) into a using x.id;
    if a is null then raise exception 'No está %', x.id; end if;
    select string_agg(format('%I = r.%I', k, k), ', ') into s from jsonb_object_keys(x.cambio) k;
    execute format('update crm_giwa.%1$I t set %2$s from jsonb_populate_record(null::crm_giwa.%1$I, $1) r where t.id = $2 returning to_jsonb(t)', x.tabla, s) into d using x.cambio, x.id;
    insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
    values ('v.gagey@giwa-ia.com', x.tabla, x.id, 'editar', a, d, 'Pedido de Victoria 09/12/2026: ' || x.motivo);
  end loop;
  insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, motivo)
  select 'v.gagey@giwa-ia.com', 'tareas', id, 'borrar', to_jsonb(t), 'Pedido de Victoria 09/12/2026: «Cargar gastos del mes» duplicada' from crm_giwa.tareas t where id = 'T-0106';
  delete from crm_giwa.tareas where id = 'T-0106';
end $m$;
commit;
