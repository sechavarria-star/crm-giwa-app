-- 04/12/2026 · La línea a facturar que se crea al cerrar un ticket queda a nombre de alguien del equipo:
-- el responsable del ticket o, si no es usuario del CRM, Soporte_ResponsableCotizar. Antes tomaba la sesión
-- (alta_desarrollo usa mi_mail()) y fallaba cuando cerraba el cliente desde el portal o un proceso sin sesión.
set role crm_giwa_dev;

do $$
declare o text; n text;
begin
  o := pg_get_functiondef('crm_giwa._sop_linea_al_cerrar()'::regprocedure);
  n := replace(o, $a$    if coalesce(vh, 0) <= 0 then raise exception 'no hay valor de hora de soporte cargado'; end if;
$a$, $a$    if coalesce(vh, 0) <= 0 then raise exception 'no hay valor de hora de soporte cargado'; end if;
    -- alta_desarrollo firma con mi_mail(): que sea alguien del equipo (dura hasta el fin de esta transacción)
    perform set_config('request.jwt.claims', jsonb_build_object('email', coalesce(
      (select u.mail from crm_giwa.usuarios u where crm_giwa.norm_mail(u.mail) = crm_giwa.norm_mail(new.responsable) limit 1),
      (select valor from crm_giwa.cot_config where clave = 'Soporte_ResponsableCotizar')))::text, true);
$a$);
  if n = o then raise exception '_sop_linea_al_cerrar: no encontré dónde cambiar'; end if;
  execute n;
end $$;

reset role;
