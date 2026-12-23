-- 18/12/2026: la pantalla única de proyecto (Cotizador) guarda todo junto, en una sola operación: lo de cot_guardar
-- más probabilidad, contactos del cliente, cuotas, ajuste por IPC, monto en dólares y duración del MMR.
-- Sólo toca desarrollos en Nuevo y sólo lo que la pantalla manda como cambiado (ex_igual = sin cambios).
set role crm_giwa_dev;
create or replace function crm_giwa.cot_guardar_pantalla(d jsonb, crear boolean default false) returns jsonb
language plpgsql as $function$
declare r jsonb := crm_giwa.cot_guardar(d); c jsonb; v jsonb; ex jsonb; i int := 0; did text; mid text; pb numeric; x crm_giwa.desarrollos; si boolean;
begin
  if d ? 'probabilidad' then
    pb := crm_giwa.num_ar(d ->> 'probabilidad');
    if pb is null or pb < 1 or pb > 100 then raise exception 'La probabilidad va de 1 a 100'; end if;
    update crm_giwa.proyectos set probabilidad = pb where id = r ->> 'pid';
  end if;
  if d ? 'contactos' then
    update crm_giwa.proyectos set contactos = nullif(array_to_string(crm_giwa.lista_csv(d ->> 'contactos'), ','), '') where id = r ->> 'pid';
  end if;
  for v in select * from jsonb_array_elements(coalesce(d -> 'devs', '[]')) loop
    did := r -> 'devs' -> i ->> 'id'; mid := nullif(r -> 'devs' -> i ->> 'mant_id', ''); i := i + 1; ex := v -> 'ex';
    continue when ex is null or coalesce((v ->> 'ex_igual')::boolean, false);
    select * into x from crm_giwa.desarrollos where id = did;
    if crm_giwa.estado_canonico(x.estado_id) = 'nueva' then
      si := coalesce(x.ajuste, '') ~* 'ipc|ajuste' and coalesce(x.ajuste, '') !~* 'sin';
      update crm_giwa.desarrollos set
        q_cuotas = coalesce(nullif((ex ->> 'cuotas')::numeric, 0), q_cuotas),
        ajuste = case when (ex ->> 'ipc')::boolean is distinct from si then case when (ex ->> 'ipc')::boolean then 'Ajuste' else 'Sin Ajuste' end else ajuste end,
        total_usd = case when moneda = 'USD' and (ex ->> 'usd')::numeric > 0 then (ex ->> 'usd')::numeric else total_usd end
      where id = did;
    end if;
    select * into x from crm_giwa.desarrollos where id = mid;
    if mid is not null and crm_giwa.estado_canonico(x.estado_id) = 'nueva' and (ex ->> 'meses')::numeric > 0 then
      update crm_giwa.desarrollos set
        q_cuotas = (ex ->> 'meses')::numeric,
        total_ars = round(coalesce(nullif(valor_cuota_actual, 0), cuota, 0) * (ex ->> 'meses')::numeric, 2),
        total_usd = case when coalesce(tipo_cambio, 0) > 0 then round(coalesce(nullif(valor_cuota_actual, 0), cuota, 0) * (ex ->> 'meses')::numeric / tipo_cambio, 2) else total_usd end,
        minuta = case when (ex ->> 'mmr_usd')::numeric > 0 then (crm_giwa._cot_j(minuta) || jsonb_build_object('moneda_carga', 'USD', 'cuota_usd', (ex ->> 'mmr_usd')::numeric))::text else minuta end
      where id = mid;
    end if;
  end loop;
  if crear then c := crm_giwa.cot_crear(r ->> 'pid'); r := r || jsonb_build_object('estado', c ->> 'estado', 'costos', c -> 'costos', 'tareas', c -> 'tareas'); end if;
  return r;
end $function$;
revoke all on function crm_giwa.cot_guardar_pantalla(jsonb, boolean) from public, anon;
grant execute on function crm_giwa.cot_guardar_pantalla(jsonb, boolean) to authenticated;
reset role;
