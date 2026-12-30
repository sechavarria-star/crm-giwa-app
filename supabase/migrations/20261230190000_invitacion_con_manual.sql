-- La invitación al portal lleva adjunto el manual de uso (30/12/2026).
-- cartero_tomar le pasa al cartero el archivo a adjuntar; sólo en tipo 'invitacion'.
-- Lo demás de la función queda igual que en 20261211120000_mails_por_enviar.sql.
set role crm_giwa_dev;

create or replace function crm_giwa.cartero_tomar(clave text, cuenta text default null, cuota int default null, max int default 25) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb;
begin
  if not crm_giwa._cartero_ok(clave) then raise exception 'Clave inválida.'; end if;
  update crm_giwa.cartero set visto_en = now(), cuenta = coalesce(cartero_tomar.cuenta, cartero.cuenta), cuota = cartero_tomar.cuota where id = 1;
  -- los que quedaron tomados y nunca se confirmaron: a los 3 intentos, error
  update crm_giwa.soporte_mail_cola set estado = 'error', error = 'El cartero no confirmó el envío en 3 intentos.'
   where via = 'cola' and estado = 'tomado' and tomado_en < now() - interval '10 minutes' and intentos >= 3;
  with c as (
    select id from crm_giwa.soporte_mail_cola
     where via = 'cola' and (estado = 'pendiente' or (estado = 'tomado' and tomado_en < now() - interval '10 minutes'))
     order by creado limit greatest(0, least(coalesce(max, 25), 50)) for update skip locked
  ), u as (
    update crm_giwa.soporte_mail_cola m set estado = 'tomado', tomado_en = now(), intentos = m.intentos + 1 from c where m.id = c.id
    returning m.id, m.para, m.asunto, m.html, m.texto, m.nombre, m.responder_a, m.creado, m.tipo
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'para', para, 'asunto', asunto, 'html', html, 'texto', coalesce(texto, ''), 'nombre', nombre, 'responder_a', responder_a,
           'adjunto', case when tipo = 'invitacion' then jsonb_build_object('url', 'https://crm.giwa-ia.com/soporte/manual-portal-soporte-giwa.pdf', 'nombre', 'Manual de uso - Portal de Soporte GIWA.pdf') end) order by creado), '[]')
    into r from u;
  return jsonb_build_object('mails', r);
end $$;
reset role;
