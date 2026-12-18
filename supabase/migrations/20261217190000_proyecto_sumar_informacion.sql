-- 17/12/2026: un proyecto aprobado ya no se edita; «Agregar información» suma texto al resumen ejecutivo
-- con la fecha y quién lo escribió, sin tocar nada más. Lo que quedó mal se pide por Configuración › Mejoras.
set role crm_giwa_dev;
create or replace function crm_giwa.proyecto_sumar_info(pid text, texto text) returns jsonb
language plpgsql security definer set search_path to 'crm_giwa', 'public' as $function$
declare x crm_giwa.proyectos := crm_giwa._proyecto(pid); t text := btrim(coalesce(texto, ''));
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if t = '' then raise exception 'Escribí la información a sumar.'; end if;
  update crm_giwa.proyectos set resumen_ejecutivo = concat_ws(E'\n\n', nullif(btrim(resumen_ejecutivo), ''),
      to_char(crm_giwa.hoy(), 'DD/MM/YYYY') || ' · ' || coalesce((select u.nombre from crm_giwa.usuarios u where lower(u.mail) = crm_giwa.mi_mail() limit 1), split_part(crm_giwa.mi_mail(), '@', 1)) || ': ' || t)
  where id = x.id;
  return jsonb_build_object('ok', true, 'id', x.id);
end $function$;
revoke all on function crm_giwa.proyecto_sumar_info(text, text) from public, anon;
grant execute on function crm_giwa.proyecto_sumar_info(text, text) to authenticated;
reset role;
