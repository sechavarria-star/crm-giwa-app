-- crm_giwa · Horas de soporte: «Autorizar y facturar» · 10/12/2026
-- Al cerrar un ticket facturable se crea una línea de soporte en Nuevo. Con el proyecto terminado no había desde dónde aprobarla.
-- Como el trabajo ya está hecho, autorizar la pasa directo a Finalizado (facturable); no reabre el proyecto ni cambia el monto.
begin;
-- Soporte en Nuevo que depende de un desarrollo ya vendido. Un soporte suelto, en negociación, se aprueba con su proyecto.
create or replace view crm_giwa.v_soporte_por_autorizar with (security_invoker = true) as
select d.id as item_id, d.proyecto_id as proy_id, coalesce(m.empresa, '') as empresa, coalesce(m.nombre, '') as proyecto,
       coalesce(nullif(d.titulo, ''), d.id) as titulo, d.duracion_horas as horas, d.total_ars as monto, d.orden
  from crm_giwa.desarrollos d
  left join crm_giwa.v_proy_mapa m on m.id = d.proyecto_id
 where d.tipo_id = 'SOP' and crm_giwa.estado_canonico(d.estado_id) = 'nueva'
   and not coalesce(d.detenido, false) and not coalesce(d.bonificado, false) and d.total_ars > 0
   and exists (select 1 from crm_giwa.desarrollos b join crm_giwa.desarrollo_estados e on e.id = b.estado_id
                where b.id = any (d.mant_de) and b.proyecto_id = d.proyecto_id and e.ganado);
grant select on crm_giwa.v_soporte_por_autorizar to authenticated;

create or replace function crm_giwa.autorizar_soporte(did text) returns jsonb language plpgsql set search_path to 'crm_giwa', 'public' as $f$
declare d crm_giwa.desarrollos;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into d from crm_giwa.desarrollos where id = trim(did) for update;
  if not exists (select 1 from crm_giwa.v_soporte_por_autorizar v where v.item_id = d.id) then
    raise exception 'Esas horas de soporte no están por autorizar.';
  end if;
  update crm_giwa.desarrollos set estado_id = crm_giwa.estado_des('finalizada'), fecha_aprobado = crm_giwa.hoy(),
         monto_cotizado = coalesce(monto_cotizado, total_ars)
   where id = d.id;
  return jsonb_build_object('ok', true, 'id', d.id, 'proy_id', d.proyecto_id);
end $f$;
revoke all on function crm_giwa.autorizar_soporte(text) from public;
grant execute on function crm_giwa.autorizar_soporte(text) to authenticated;
commit;
