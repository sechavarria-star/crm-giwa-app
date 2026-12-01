-- 01/12/2026 · Corrección de 20261201120000 (Negociación sólo con propuesta enviada):
-- enviar_propuesta guardaba sólo fecha_propuesta; ahora guarda también fecha_propuesta_enviada, que es la que mira la regla.
-- Dato: P-0058 (Grunwaldt) se envió con el botón el 05/11/2026 y quedó sin fecha de envío → se completa con esa fecha (auditado).
set role crm_giwa_dev;
set search_path = crm_giwa, public;

create or replace function crm_giwa.enviar_propuesta(pid text, fecha date default null)
returns jsonb language plpgsql as $function$
declare p crm_giwa.proyectos := crm_giwa._proyecto(pid);
begin
  update crm_giwa.proyectos set estado_id = 'Negociación', fecha_propuesta = coalesce(fecha, crm_giwa.hoy()),
         fecha_propuesta_enviada = coalesce(fecha, crm_giwa.hoy()) where id = p.id;
  return jsonb_build_object('ok', true, 'estado', 'Negociación', 'fecha', coalesce(fecha, crm_giwa.hoy()), 'msg', 'Propuesta enviada. Los desarrollos siguen en Nueva.');
end $function$;

insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, motivo)
select 'v.gagey@giwa-ia.com', 'proyectos', p.id, 'editar', jsonb_build_object('fecha_propuesta_enviada', p.fecha_propuesta_enviada),
       'Enviada con el botón el 05/11/2026; enviar_propuesta no guardaba la fecha de envío'
  from crm_giwa.proyectos p where p.id = 'P-0058' and p.fecha_propuesta_enviada is null;
update crm_giwa.proyectos set fecha_propuesta_enviada = fecha_propuesta where id = 'P-0058' and fecha_propuesta_enviada is null;

reset role;
