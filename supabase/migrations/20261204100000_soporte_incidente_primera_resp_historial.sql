-- Pedido de Vicky, 04/12/2026
-- 1 · «Algo no funciona» pasa a llamarse Incidente (lista, altas del portal y del equipo).
-- 2 · Primera respuesta: cuenta cualquier respuesta de GIWA (también soporte@ y lo que vino de AppSheet),
--     no sólo la de un usuario cargado en el CRM.
-- 3 · Historial: todo cerrado. Los abiertos que quedaban se cierran sin mail.
-- 4 · TKT-0150 (Liquidaciones Odonto, RedSom, D-0022): el único ticket creado en AppSheet después de la
--     migración. Se carga cerrado con sus 4 h; al cerrarse crea sola su línea a facturar (trigger linea_al_cerrar).
set role crm_giwa_dev;
set search_path = crm_giwa, public;

-- 1
update crm_giwa.cot_config set valor = replace(valor, 'Algo no funciona', 'Incidente') where clave = 'Soporte_TipoCliente';
update crm_giwa.soporte_tickets set tipo = 'Incidente' where tipo = 'Algo no funciona';
do $$
declare f text; o text;
begin
  foreach f in array array['crm_giwa.soporte_crear(jsonb)', 'crm_giwa.portal_crear(jsonb)'] loop
    o := pg_get_functiondef(f::regprocedure);
    if position('Algo no funciona' in o) > 0 then execute replace(o, '''Algo no funciona''', '''Incidente'''); end if;
  end loop;
end $$;

-- 2
do $$
declare o text; n text;
begin
  o := pg_get_viewdef('crm_giwa.v_soporte_tickets'::regclass, true);
  n := regexp_replace(o,
    'JOIN (crm_giwa\.)?usuarios u ON u\.es_giwa AND (crm_giwa\.)?norm_mail\(u\.mail\) = (crm_giwa\.)?norm_mail\(n\.autor\)\s+WHERE n\.ticket_id = t\.id AND NOT n\.interna',
    'WHERE n.ticket_id = t.id AND NOT n.interna AND (crm_giwa.norm_mail(n.autor) LIKE ''%@giwa-ia.com'' OR EXISTS (SELECT 1 FROM crm_giwa.usuarios u WHERE u.es_giwa AND crm_giwa.norm_mail(u.mail) = crm_giwa.norm_mail(n.autor)))');
  if n = o then raise exception 'v_soporte_tickets: no encontré el cálculo de la primera respuesta'; end if;
  execute 'create or replace view crm_giwa.v_soporte_tickets as ' || n;
end $$;

-- 3 (sin mail: avisar_cierre queda apagado)
update crm_giwa.soporte_tickets
   set estado = 'Cerrado', resuelto = coalesce(resuelto, actualizado, now()), actualizado = now(),
       respuesta_final = coalesce(nullif(respuesta_final, ''), 'Cerrado al pasar el historial de AppSheet.')
 where estado <> 'Cerrado';

-- 4
select set_config('crm_giwa.avisar_ticket', '0', true), set_config('crm_giwa.avisar_nota', '0', true), set_config('crm_giwa.avisar_cierre', '0', true);
insert into crm_giwa.soporte_tickets (id, empresa_id, proyecto_id, desarrollo_id, tipo, categoria, titulo, descripcion, prioridad, estado,
                                      solicitante, responsable, canal, origen, creado, actualizado, resuelto, respuesta_final)
select 'TKT-0150', 'EMP-007', d.proyecto_id, 'D-0022', 'Incidente', 'Funcionamiento de la aplicación',
       'Liquidaciones no se visualizan ítems ni liquidación subida',
       'Hay dos liquidaciones de Odonto que no se están pudiendo procesar: al subirlas al módulo no se visualizan los ítems ni la liquidación. ' ||
       'Es como si no se procesara el archivo. Liquidaciones de Barrera Marcela (cliente Andar) y de Cuesta Lamby Mónica (cliente Privamed).',
       'Alta', 'Cerrado', 'desarrollos@redsom.com.ar', 'v.gagey@giwa-ia.com', 'Mail', 'appsheet',
       '2026-11-26 12:00-03', now(), '2026-12-03 12:00-03',
       'Se analizó el problema, se recuperó la cola de procesamiento (las 7 liquidaciones pendientes fueron procesadas) y se incorporaron mejoras preventivas. El detalle está en el informe de la intervención.'
  from crm_giwa.desarrollos d where d.id = 'D-0022'
on conflict (id) do nothing;
insert into crm_giwa.soporte_notas (id, ticket_id, fecha, autor, texto, interna, horas, origen)
select crm_giwa._soporte_nuevo_id('N', 5), 'TKT-0150', '2026-12-03 12:00-03', 'v.gagey@giwa-ia.com',
       'Intervención: análisis, recuperación de la cola de procesamiento (7 liquidaciones procesadas) y mejoras preventivas. Detalle en el informe.',
       false, 4, 'crm'
 where not exists (select 1 from crm_giwa.soporte_notas where ticket_id = 'TKT-0150');

reset role;
