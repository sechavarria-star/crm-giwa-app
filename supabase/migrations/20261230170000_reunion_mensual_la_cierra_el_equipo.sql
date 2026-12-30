-- crm_giwa · la reunión mensual la cierra cualquiera del equipo · pedido de Victoria 30/12/2026
-- Los responsables siguen siendo Diego y Sebastián. El resto de las tareas: sólo su responsable, como hasta ahora.
do $m$
declare def text;
  antes text := 'if not crm_giwa._es_responsable(t) then raise exception ''Solo el responsable puede finalizarla.';
  despues text := 'if not crm_giwa._es_responsable(t) and not (crm_giwa.es_equipo() and coalesce(t.tipo, '''') ~* ''reuni'' and crm_giwa.norm(t.frecuencia) ~ ''mensual'') then raise exception ''Solo el responsable puede finalizarla.';
begin
  select pg_get_functiondef(p.oid) into strict def from pg_proc p where p.pronamespace = 'crm_giwa'::regnamespace and p.proname = 'finalizar_tarea';
  if (length(def) - length(replace(def, antes, ''))) / length(antes) <> 1 then raise exception 'finalizar_tarea: la frase a cambiar no aparece una vez'; end if;
  execute replace(def, antes, despues);
end $m$;
