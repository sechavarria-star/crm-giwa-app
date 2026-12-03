-- Pedido de Vicky, 03/12/2026: los mails de soporte llevan el logo de GIWA (img/logo-giwa.png del sitio)
-- en lugar del texto «GIWA {IA}» del encabezado. No cambia nada más de la plantilla.
set role crm_giwa_dev;

do $$
declare o text; n text;
begin
  o := pg_get_functiondef('crm_giwa._sop_plantilla(text, text, text)'::regprocedure);
  n := replace(o,
    $a$color:#fff;font-size:20px;font-weight:600;letter-spacing:.02em">GIWA <span style="color:#A855F7;font-family:Courier New,monospace">{IA}</span></div>$a$,
    $a$line-height:0"><img src="https://crm.giwa-ia.com/img/logo-giwa.png" alt="GIWA {IA}" height="32" style="height:32px;width:auto;border:0"></div>$a$);
  if n = o then raise exception '_sop_plantilla: no encontré el encabezado'; end if;
  execute n;
end $$;

reset role;
