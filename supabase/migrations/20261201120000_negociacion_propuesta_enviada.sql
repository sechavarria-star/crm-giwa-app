-- Pedido de Vicky, 01/12/2026
-- Sin propuesta enviada un proyecto no puede estar en Negociación. El estado deducido miraba
-- proyectos.fecha_propuesta (que se carga sin enviar); ahora mira fecha_propuesta_enviada.
-- Al aplicarlo pasan de Negociación a Prospecto: P-0023, P-0036, P-0037 y P-0058. No toca datos.
-- Para volver atrás: el mismo replace al revés.
set role crm_giwa_dev;
set search_path = crm_giwa, public;

do $$
declare o text; n text;
begin
  o := pg_get_viewdef('crm_giwa.v_proyectos_plata'::regclass, true);
  n := replace(o, 'estado_proyecto_deducido(p.estado_id, p.id, p.fecha_propuesta IS NOT NULL)',
                  'estado_proyecto_deducido(p.estado_id, p.id, p.fecha_propuesta_enviada IS NOT NULL)');
  if n = o then raise exception 'v_proyectos_plata: no encontré la llamada'; end if;
  execute 'create or replace view crm_giwa.v_proyectos_plata with (security_invoker = true) as ' || n;
end $$;

reset role;
