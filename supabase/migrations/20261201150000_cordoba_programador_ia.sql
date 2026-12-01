-- Córdoba con dos referencias (Vicky, 01/12/2026): Implementador de Sistema y Programador IA / Prompt Engineering.
-- Tabla CPCIPC actualizada a 10-2026 (la de noviembre todavía no se publicó). Funcionalidades compara contra las cuatro.
set role crm_giwa_dev;

insert into crm_giwa.mercado_referencias (id, fuente, rol, tipo, unidad, valor_min, valor_ref, valor_max, fecha, revisar_dias, url, nota, orden)
values ('CPCIPC-IA', 'CPCIPC (Córdoba) · Honorarios recomendados', 'Programador IA / Prompt Engineering', 'venta', 'ARS/hora', 115026.53, 115026.53, 115026.53, '2026-10-01', 90,
        'https://cpcipc.org.ar/honorarios-recomendados/', 'Hora a demanda, actualizada a 10-2026 por IPIM CPCE.',
        (select orden + 1 from crm_giwa.mercado_referencias where id = 'CPCIPC-IMPL'))
on conflict (id) do nothing;
-- Buenos Aires va después de las dos de Córdoba
update crm_giwa.mercado_referencias set orden = (select orden + 1 from crm_giwa.mercado_referencias where id = 'CPCIPC-IA') where id = 'CPCIBA-IA';

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('crm_giwa.fun_resumen(text)'::regprocedure);
  n := replace(f, $a$where r.id in ('CPCIPC-IMPL', 'CPCIBA-IA', 'TAR-11')$a$, $a$where r.id in ('CPCIPC-IMPL', 'CPCIPC-IA', 'CPCIBA-IA', 'TAR-11')$a$);
  if n = f then raise exception 'fun_resumen: referencias'; end if;
  execute n;
end $$;
