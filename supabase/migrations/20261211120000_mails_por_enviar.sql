-- ═══════════════════════════════════════════════════════════════════════
-- crm_giwa · Mails por enviar: una sola bandeja para todos los mails · 11/12/2026
-- ───────────────────────────────────────────────────────────────────────
-- Todo mail nace como borrador y sale recién cuando alguien lo revisa y toca «Enviar»
-- (módulo propio del menú). Excepciones que salen en el momento: «Creá tu contraseña»
-- (ingreso) y los avisos internos al equipo (nuevo-equipo, respuesta-equipo).
--
--   via = 'cola'  · Soporte: lo manda el cartero (mail_aprobar → pendiente)
--   via = 'admin' · Facturación, reclamo y aviso de pago: sale desde administracion@ por el
--                   Puente al tocar Enviar, con el PDF de Drive (mail_tomar → envío → mail_resultado)
--   El cartero toma sólo via 'cola': un borrador de Administración nunca sale por su cuenta.
--
--   mail_borrador(p)                         guarda un borrador de Administración
--   mails_revisar()                          la bandeja, por empresa y desarrollo
--   mail_aprobar(mid, para, asunto, html)    Soporte: a la cola del cartero
--   mail_tomar(mid, para, asunto, html)      Administración: lo reserva antes de mandarlo
--   mail_resultado(mid, ok, error)           Administración: enviado, o vuelve a borrador
--   soporte_mail_descartar(mid)              no sale (sin cambios)
-- Reemplaza soporte_mails_revisar, soporte_mail_aprobar y reclamo_fc_enviar (sin uso).
-- ═══════════════════════════════════════════════════════════════════════
set role crm_giwa_dev;

alter table crm_giwa.soporte_mail_cola
  add column if not exists via text not null default 'cola' check (via in ('cola', 'admin')),
  add column if not exists pdf_id text,
  add column if not exists pdf_nombre text,
  add column if not exists empresa_id text references crm_giwa.empresas (id),
  add column if not exists desarrollo_id text references crm_giwa.desarrollos (id);

-- el cartero: sólo lo suyo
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
    returning m.id, m.para, m.asunto, m.html, m.texto, m.nombre, m.responder_a, m.creado
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'para', para, 'asunto', asunto, 'html', html, 'texto', coalesce(texto, ''), 'nombre', nombre, 'responder_a', responder_a) order by creado), '[]')
    into r from u;
  return jsonb_build_object('mails', r);
end $$;

create or replace function crm_giwa.mail_borrador(p jsonb) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare mid bigint;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if coalesce(trim(p ->> 'asunto'), '') = '' or coalesce(trim(p ->> 'html'), '') = '' then raise exception 'Falta el asunto o el texto del mail.'; end if;
  insert into crm_giwa.soporte_mail_cola (tipo, para, asunto, html, nombre, responder_a, via, pdf_id, pdf_nombre, empresa_id, desarrollo_id, estado)
  values (coalesce(nullif(trim(p ->> 'tipo'), ''), 'admin'), coalesce(trim(p ->> 'para'), ''), trim(p ->> 'asunto'), p ->> 'html',
          'GIWA {IA} - Administración', crm_giwa.mi_mail(), 'admin', nullif(p ->> 'pdf_id', ''), nullif(p ->> 'pdf_nombre', ''),
          nullif(p ->> 'empresa_id', ''), nullif(p ->> 'desarrollo_id', ''), 'borrador')
  returning id into mid;
  return mid;
end $$;

create or replace function crm_giwa.mails_revisar() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'via', x.via, 'para', x.para, 'asunto', x.asunto, 'html', x.html,
             'pdf_id', x.pdf_id, 'pdf_nombre', x.pdf_nombre, 'creado', x.creado, 'error', x.error,
             'empresa', e.nombre, 'desarrollo', d.titulo,
             'de', case when x.via = 'admin' then 'administracion@giwa-ia.com' else (select c.cuenta from crm_giwa.cartero c where c.id = 1) end)
           order by e.nombre nulls last, d.titulo nulls first, x.creado)
      from (select m.*, coalesce(m.empresa_id, t.empresa_id, r.empresa_id, a.empresa_id) emp, coalesce(m.desarrollo_id, t.desarrollo_id, r.desarrollo_id) des
              from crm_giwa.soporte_mail_cola m
              left join crm_giwa.soporte_tickets t on t.id = m.ticket_id
              left join crm_giwa.soporte_reportes r on r.id = m.reporte_id
              left join crm_giwa.soporte_accesos a on m.tipo = 'invitacion' and a.mail = crm_giwa.norm_mail(m.para)
             where m.estado = 'borrador') x
      left join crm_giwa.empresas e on e.id = x.emp
      left join crm_giwa.desarrollos d on d.id = x.des), '[]'::jsonb);
end $$;

create or replace function crm_giwa.mail_aprobar(mid bigint, para text, asunto text, html text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if coalesce(trim(para), '') = '' or coalesce(trim(asunto), '') = '' or coalesce(trim(html), '') = '' then raise exception 'Falta el destinatario, el asunto o el texto del mail.'; end if;
  update crm_giwa.soporte_mail_cola m set estado = 'pendiente', para = trim(mail_aprobar.para), asunto = trim(mail_aprobar.asunto), html = mail_aprobar.html, error = null
   where m.id = mid and m.estado = 'borrador' and m.via = 'cola';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Ese mail ya no está para revisar.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Administración: lo reserva (y guarda lo corregido) antes de mandarlo, así nadie más lo manda a la vez
create or replace function crm_giwa.mail_tomar(mid bigint, para text, asunto text, html text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if coalesce(trim(para), '') = '' or coalesce(trim(asunto), '') = '' then raise exception 'Falta el destinatario o el asunto.'; end if;
  update crm_giwa.soporte_mail_cola m set estado = 'tomado', tomado_en = now(), intentos = m.intentos + 1,
         para = trim(mail_tomar.para), asunto = trim(mail_tomar.asunto), html = mail_tomar.html, error = null
   where m.id = mid and m.estado = 'borrador' and m.via = 'admin';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Ese mail ya no está para revisar.'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function crm_giwa.mail_resultado(mid bigint, ok boolean, error text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  update crm_giwa.soporte_mail_cola m
     set estado = case when ok then 'enviado' else 'borrador' end,
         enviado_en = case when ok then now() end,
         error = case when ok then null else left(mail_resultado.error, 500) end
   where m.id = mid and m.estado = 'tomado' and m.via = 'admin';
  return jsonb_build_object('ok', true);
end $$;

drop function if exists crm_giwa.soporte_mails_revisar();
drop function if exists crm_giwa.soporte_mail_aprobar(bigint, text, text);
drop function if exists crm_giwa.reclamo_fc_enviar(text, text, text, text);

revoke execute on function crm_giwa.mail_borrador(jsonb), crm_giwa.mails_revisar(), crm_giwa.mail_aprobar(bigint, text, text, text),
  crm_giwa.mail_tomar(bigint, text, text, text), crm_giwa.mail_resultado(bigint, boolean, text) from public;
grant execute on function crm_giwa.mail_borrador(jsonb), crm_giwa.mails_revisar(), crm_giwa.mail_aprobar(bigint, text, text, text),
  crm_giwa.mail_tomar(bigint, text, text, text), crm_giwa.mail_resultado(bigint, boolean, text) to authenticated;
reset role;
