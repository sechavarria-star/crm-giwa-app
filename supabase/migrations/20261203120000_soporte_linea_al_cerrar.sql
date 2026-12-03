-- Pedido de Vicky, 03/12/2026
-- Al cerrar un ticket Facturable con horas, se crea sola la línea de horas de soporte (SOP) en el CRM,
-- igual a las que se cargan a mano: en Nuevo, cubriendo el desarrollo del ticket, con las horas del ticket.
-- Valor hora: soporte_valor_hora_sugerido (último valor del desarrollo o de su último soporte, con IPC),
-- redondeado al peso; si no hay, VHSOPORTEGIWA<moneda>. Queda editable en el CRM.
-- Cubre los tres cierres (Resolver, cargar resuelto, el cliente desde el portal): trigger diferido al
-- final de la transacción, así ya están las horas del cierre. Si no puede crearla, no frena el cierre:
-- deja una nota interna en el ticket.
-- «Marcar facturado» del Tablero se saca de la pantalla; lo ya marcado queda como está.
set role crm_giwa_dev;

create or replace function crm_giwa._sop_linea_al_cerrar() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  hs numeric; cl text; d crm_giwa.desarrollos; s jsonb; vh numeric; r jsonb; sop text;
begin
  if new.estado <> 'Cerrado' or (tg_op = 'UPDATE' and old.estado = 'Cerrado') or new.desarrollo_id is null then return null; end if;
  select clasificacion into cl from crm_giwa.v_soporte_clasif where ticket_id = new.id;
  if cl is distinct from 'Facturable' then return null; end if;
  select sum(horas) into hs from crm_giwa.soporte_notas where ticket_id = new.id and coalesce(horas, 0) > 0;
  if coalesce(hs, 0) <= 0 then return null; end if;
  begin
    select * into d from crm_giwa.desarrollos where id = new.desarrollo_id;
    if d.moneda = 'USD' then
      select crm_giwa.num(valor) into vh from crm_giwa.cot_config where clave = 'VHSOPORTEGIWAUSD';
    else
      s := crm_giwa.soporte_valor_hora_sugerido(d.id);
      vh := case when (s ->> 'ok')::boolean then round((s ->> 'valor')::numeric) end;
      if coalesce(vh, 0) <= 0 then select round(crm_giwa.num(valor)) into vh from crm_giwa.cot_config where clave = 'VHSOPORTEGIWAARS'; end if;
    end if;
    if coalesce(vh, 0) <= 0 then raise exception 'no hay valor de hora de soporte cargado'; end if;
    r := crm_giwa.alta_desarrollo(jsonb_build_object(
           'padre', d.id, 'clase', 'soporte', 'moneda', coalesce(d.moneda, 'ARS'), 'horas', hs, 'monto', round(hs * vh, 2),
           'titulo', left('Horas de Soporte – ' || new.id || ' ' || new.titulo, 200),
           'descripcion', 'Creada al cerrar ' || new.id || ': ' || hs || ' h × ' || vh || '.'));
    sop := r ->> 'id';
    update crm_giwa.desarrollos set creador = coalesce(new.responsable, creador) where id = sop;
    insert into crm_giwa.soporte_notas (id, ticket_id, autor, texto, interna, origen)
    values (crm_giwa._soporte_nuevo_id('N', 5), new.id, coalesce(new.responsable, crm_giwa.mi_mail()),
            'Línea a facturar ' || sop || ' creada en Nuevo: ' || hs || ' h × ' || vh || '.', true, 'crm');
  exception when others then
    insert into crm_giwa.soporte_notas (id, ticket_id, autor, texto, interna, origen)
    values (crm_giwa._soporte_nuevo_id('N', 5), new.id, coalesce(new.responsable, crm_giwa.mi_mail()),
            'No se pudo crear la línea a facturar: ' || sqlerrm || '. Cargala a mano en el CRM.', true, 'crm');
  end;
  return null;
end $$;

drop trigger if exists linea_al_cerrar on crm_giwa.soporte_tickets;
create constraint trigger linea_al_cerrar after insert or update of estado on crm_giwa.soporte_tickets
  deferrable initially deferred for each row execute function crm_giwa._sop_linea_al_cerrar();

reset role;
