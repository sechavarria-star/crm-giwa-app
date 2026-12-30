-- Pedido de Vicky, 30/12/2026: la cuota que sigue a la primera se factura al entregar, no al mes.
-- Antes (24/11/2026) la alerta corría un mes por calendario: URBA figuraba atrasada sin estar entregada y
-- Prodigy Lector, ya en garantía, había quedado para febrero.
-- 1 · Con algo ya facturado y en curso, la alerta queda abierta y sin fecha. Una postergada a futuro a mano se respeta.
-- 2 · Al pasar a En Garantía o Finalizado con saldo, por el camino que sea, la alerta vence ese día; si no hay, se crea.
--     Si vuelve a En Curso (Deshacer), queda sin fecha otra vez. Los abonos mensuales no cambian.
set role crm_giwa_dev;
set search_path = crm_giwa, public;

-- desarrollo (no abono) en curso, con una parte facturada y saldo: espera la entrega
create or replace function crm_giwa._espera_entrega(did text) returns boolean
language sql stable as $function$
  select exists (select 1 from crm_giwa.v_desarrollos_plata d join crm_giwa.v_facturar_saldos s on s.item_id = d.id
                  where d.id = did and not d.es_mantenimiento and s.facturado > 1
                    and crm_giwa.estado_canonico(d.estado_id) = 'curso')
$function$;

do $$
declare o text; n text;
begin
  o := pg_get_functiondef('crm_giwa._procesar_alerta(text,text)'::regprocedure);
  n := replace(o, $a$due date; nxt date; fin date; cierra boolean;$a$, $a$due date; nxt date; fin date; cierra boolean; espera boolean := false;$a$);
  if n = o then raise exception '_procesar_alerta: declare'; end if; o := n;
  n := replace(o, $a$    nxt := (due + interval '1 month')::date;$a$, $a$    espera := crm_giwa._espera_entrega((crm_giwa.refs_tarea(t.proyecto_id, t.desarrollo_id)).iids[1]);   -- al entregar (30/12/2026)
    nxt := (due + interval '1 month')::date;$a$);
  if n = o then raise exception '_procesar_alerta: espera'; end if; o := n;
  n := replace(o, $a$  cierra := nxt is null or (fin is not null and nxt > fin);$a$, $a$  cierra := not espera and (nxt is null or (fin is not null and nxt > fin));
  if espera then nxt := null; end if;$a$);
  if n = o then raise exception '_procesar_alerta: cierra'; end if; o := n;
  n := replace(o, $a$else ' · próxima ' || nxt end);$a$, $a$when espera then ' · la próxima cuota, al entregar' else ' · próxima ' || nxt end);$a$);
  if n = o then raise exception '_procesar_alerta: comentario'; end if; o := n;
  n := replace(o, $a$case when cierra then '' else nxt::text end$a$, $a$case when cierra then '' else coalesce(nxt::text, '') end$a$);
  if n = o then raise exception '_procesar_alerta: next'; end if;
  execute n;

  o := pg_get_functiondef('crm_giwa.sincronizar_alertas_facturacion()'::regprocedure);
  n := replace(o, $a$      cerradas := cerradas + 1;
    end if;
  end loop;$a$, $a$      cerradas := cerradas + 1;
    elsif x.vencimiento is not null and crm_giwa._espera_entrega(x.item) then   -- la próxima cuota, al entregar (30/12/2026)
      update crm_giwa.tareas set vencimiento = null, estado = 'En progreso', enviada = false
       where id = x.id and (coalesce(estado, '') <> 'Pospuesta' or vencimiento <= crm_giwa.hoy());
    end if;
  end loop;$a$);
  if n = o then raise exception 'sincronizar_alertas_facturacion'; end if;
  execute n;
end $$;

create or replace function crm_giwa._cuota_al_entregar() returns trigger
language plpgsql as $function$
declare
  a text := crm_giwa.estado_canonico(old.estado_id); b text := crm_giwa.estado_canonico(new.estado_id);
  tid text; m record;
begin
  if a = b or crm_giwa.es_mantenimiento(new.modelo_pago_id, new.tipo_id) then return new; end if;
  select r.id into tid from crm_giwa.v_reglas_facturacion r where r.item = new.id limit 1;
  if b in ('garantia', 'finalizada') then
    select s.* into m from crm_giwa.v_facturar_saldos s where s.item_id = new.id;
    if not found then return new; end if;
    if tid is not null then
      -- de garantía a finalizado, una fecha ya puesta se respeta
      update crm_giwa.tareas set vencimiento = crm_giwa.hoy(), estado = 'En progreso', enviada = false
       where id = tid and (vencimiento is null or (a <> 'garantia' and vencimiento > crm_giwa.hoy()));
    elsif not exists (select 1 from crm_giwa.v_cobertura_facturacion c where c.tipo = 'cubierto' and c.item = new.id) then
      perform crm_giwa._alta_tarea(jsonb_build_object('type', 'Administración', 'alertType', 'Facturación',
        'title', 'Facturación · ' || coalesce(m.empresa, '') || ' · ' || coalesce(m.titulo, ''),
        'detail', 'Saldo del desarrollo. El monto sale del cálculo de facturación.', 'projectId', new.proyecto_id, 'itemIds', new.id,
        'priority', 'Media', 'assignees', coalesce(crm_giwa.mail_admin(), ''), 'due', crm_giwa.hoy(), 'frequency', 'Única'));
    end if;
  elsif b = 'curso' and a in ('garantia', 'finalizada') and tid is not null and crm_giwa._espera_entrega(new.id) then
    update crm_giwa.tareas set vencimiento = null, enviada = false where id = tid;
  end if;
  return new;
end $function$;

drop trigger if exists cuota_al_entregar on crm_giwa.desarrollos;
create trigger cuota_al_entregar after update of estado_id on crm_giwa.desarrollos
  for each row execute function crm_giwa._cuota_al_entregar();

grant execute on function crm_giwa._espera_entrega(text), crm_giwa._cuota_al_entregar() to authenticated, service_role;

reset role;
