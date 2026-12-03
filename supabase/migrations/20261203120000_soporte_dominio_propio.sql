-- Portal de soporte en su propio dominio: soporte.giwa-ia.com (repo soporte-pages, 03/12/2026).
-- Los links de los mails a los clientes van ahí. crm.giwa-ia.com/soporte/ sigue andando (y el «Ver como» del equipo).
create or replace function crm_giwa._sop_url(tid text)
 returns text
 language sql
 immutable
as $function$
  select 'https://soporte.giwa-ia.com/' || case when coalesce(tid, '') <> '' then '?t=' || tid else '' end
$function$;

create or replace function crm_giwa.soporte_mail_invitacion(mail text, link text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare a crm_giwa.soporte_accesos; nom text;
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role' then raise exception 'No tenés permiso.'; end if;
  select * into a from crm_giwa.soporte_accesos where soporte_accesos.mail = crm_giwa.norm_mail(soporte_mail_invitacion.mail) and habilitado;
  if a.id is null then raise exception 'Ese mail no tiene acceso al portal.'; end if;
  nom := split_part(crm_giwa._sop_nombre(a.mail), ' ', 1);
  insert into crm_giwa.soporte_mail_cola (tipo, para, asunto, html, nombre, responder_a)
  values ('invitacion', a.mail, 'Activá tu portal de soporte de GIWA',
    crm_giwa._sop_mail_acceso('Tu portal de soporte',
      '<p>Hola' || case when nom <> a.mail then ' ' || crm_giwa._sop_esc(nom) else '' end || ',</p>' ||
      '<p>Desde ahora cargás y seguís tus pedidos a GIWA en tu portal de soporte: ves en qué estamos trabajando, qué ya resolvimos y los reportes de mantenimiento.</p>' ||
      '<p>Tocá el botón, creá tu contraseña y listo: quedás adentro. Las próximas veces entrás en <a href="https://soporte.giwa-ia.com/">soporte.giwa-ia.com</a> con <b>' || crm_giwa._sop_esc(a.mail) || '</b> y tu contraseña.</p>', link, 'Activar portal',
      'El botón funciona durante 7 días. Si vence, en el portal tocá «Olvidé mi contraseña».'),
    coalesce((select valor from crm_giwa.cot_config where clave = 'Soporte_MailNombre'), 'Soporte GIWA'),
    (select valor from crm_giwa.cot_config where clave = 'Soporte_MailResponderA'));
  return jsonb_build_object('ok', true);
end $function$;
