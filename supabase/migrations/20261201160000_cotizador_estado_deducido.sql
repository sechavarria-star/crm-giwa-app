-- Pedido de Vicky, 01/12/2026
-- El Cotizador muestra el mismo estado que Proyectos: el deducido de v_proyectos_plata (no el guardado) y si está detenido.
-- Qué se puede editar no cambia: _cot_editable sigue mirando el estado guardado (hoy todos los que difieren son editables igual).
-- Para volver atrás: los mismos replace al revés.
set role crm_giwa_dev;
set search_path = crm_giwa, public;

do $$
declare o text; n text;
begin
  o := pg_get_functiondef('crm_giwa.cot_listar'::regproc);
  n := replace(o, $a$'estado', p.estado_id, 'borrador'$a$,
                  $a$'estado', coalesce(v.estado_proyecto, p.estado_id), 'detenido', coalesce(p.detenido, false), 'borrador'$a$);
  n := replace(n, $a$left join crm_giwa.empresas e on e.id = p.empresa_id$a$,
                  $a$left join crm_giwa.empresas e on e.id = p.empresa_id left join crm_giwa.v_proyectos_plata v on v.id = p.id$a$);
  if (length(n) - length(o)) <> (length($a$coalesce(v.estado_proyecto, p.estado_id), 'detenido', coalesce(p.detenido, false), 'borrador'$a$) - length($a$p.estado_id, 'borrador'$a$))
                               + length($a$ left join crm_giwa.v_proyectos_plata v on v.id = p.id$a$) then raise exception 'cot_listar: no encontré lo que había que cambiar'; end if;
  execute n;

  o := pg_get_functiondef('crm_giwa.cot_leer'::regproc);
  n := replace(o, $a$'estado', p.estado_id, 'editable'$a$,
                  $a$'estado', coalesce((select v.estado_proyecto from crm_giwa.v_proyectos_plata v where v.id = p.id), p.estado_id), 'detenido', coalesce(p.detenido, false), 'editable'$a$);
  if n = o then raise exception 'cot_leer: no encontré lo que había que cambiar'; end if;
  execute n;
end $$;

reset role;
