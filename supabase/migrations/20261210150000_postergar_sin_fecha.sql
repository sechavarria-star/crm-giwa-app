-- Postergar «Sin fecha» (10/12/2026): la tarea que no se hace en el corto plazo sale de Vencidas y queda en «Más adelante».
-- Sin fecha no hay recordatorio. No vale para alertas ni para reuniones que se repiten: su fecha marca la próxima.
create or replace function crm_giwa.posponer_tarea(tid text, fecha date)
returns jsonb language plpgsql as $function$
declare t crm_giwa.tareas := crm_giwa._tarea(tid);
begin
  if fecha is null then
    if coalesce(t.tipo, '') ~* 'administr'
       or (coalesce(t.tipo, '') ~* 'reuni' and crm_giwa.norm(t.frecuencia) <> '' and crm_giwa.norm(t.frecuencia) !~ 'unica') then
      raise exception 'Falta la fecha';
    end if;
    update crm_giwa.tareas set vencimiento = null, canal_envio = null, recordatorio = null, enviada = false where id = t.id;
  else
    update crm_giwa.tareas set vencimiento = fecha where id = t.id;
  end if;
  return jsonb_build_object('ok', true);
end $function$;
