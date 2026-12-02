-- ═══════════════════════════════════════════════════════════════════════
-- crm_giwa · Soporte: avisos al equipo sin revisión y portal habilitado a los
-- clientes con proyecto en curso · 01/12/2026 (pedido de Vicky)
-- ───────────────────────────────────────────────────────────────────────
-- 1. Los avisos al equipo («llegó un ticket», «respondió el cliente») salen directo
--    a Soporte_MailEquipo. Los mails a clientes siguen pasando por «Mails por enviar».
-- 2. Portal habilitado para Hospital San Justo (EMP-005, P-0006 Activo) y Prune
--    (EMP-006, P-0029 Aprobado). No crea accesos ni manda mails.
-- ═══════════════════════════════════════════════════════════════════════
set role crm_giwa_dev;

create or replace function crm_giwa._sop_mail_borrador() returns trigger
language plpgsql as $$
begin
  if coalesce(new.tipo, '') not in ('ingreso', 'nuevo-equipo', 'respuesta-equipo') and new.estado = 'pendiente' then new.estado := 'borrador'; end if;
  return new;
end $$;

insert into crm_giwa.soporte_empresas (empresa_id, activo)
select id, true from crm_giwa.empresas where id in ('EMP-005', 'EMP-006')
on conflict (empresa_id) do update set activo = true;

insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
select 'v.gagey@giwa-ia.com', 'soporte_empresas', s.empresa_id, 'editar', null, to_jsonb(s),
       'Pedido de Vicky 01/12/2026: portal habilitado para los clientes con proyecto en curso'
  from crm_giwa.soporte_empresas s where s.empresa_id in ('EMP-005', 'EMP-006');

reset role;
