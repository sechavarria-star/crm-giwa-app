-- ════════════════════════════════════════════════════════════════════
-- crm_giwa · contactos de proveedores y datos del pago de un gasto · 04/12/2026
--   · contactos.proveedor_id: el contacto es de un proveedor (sin empresa).
--   · gastos_internos.ref_pago / link_pago: número de referencia de la
--     transferencia y link al comprobante (Drive «7. Gastos»).
--   · registrar_pago_gasto(ids, fecha, ref): la referencia es opcional.
--   · v_gastos_plata: + ref_pago, link_pago al final.
-- ════════════════════════════════════════════════════════════════════

alter table crm_giwa.contactos add column if not exists proveedor_id text references crm_giwa.proveedores(id);
alter table crm_giwa.gastos_internos add column if not exists ref_pago text;
alter table crm_giwa.gastos_internos add column if not exists link_pago text;

drop function if exists crm_giwa.registrar_pago_gasto(text[], date);
create or replace function crm_giwa.registrar_pago_gasto(ids text[], fecha date, ref text default null) returns jsonb language plpgsql as $$
declare x text; n int := 0;
begin
  if fecha is null then raise exception 'Falta la fecha del pago'; end if;
  foreach x in array coalesce(ids, '{}') loop
    update crm_giwa.gastos_internos set pagado = registrar_pago_gasto.fecha,
           ref_pago = coalesce(nullif(btrim(registrar_pago_gasto.ref), ''), ref_pago)
     where id = x and pagado is null and proveedor_id is not null;
    if found then n := n + 1; perform crm_giwa._alerta_pago_gasto(x); end if;
  end loop;
  if n = 0 then raise exception 'No había nada a pagar'; end if;
  return jsonb_build_object('ok', true, 'pagados', n);
end $$;
grant execute on function crm_giwa.registrar_pago_gasto(text[], date, text) to authenticated, service_role;

create or replace view crm_giwa.v_gastos_plata as
with g as (
  select g.id, g.fecha, g.categoria, g.tipo, g.mes, g.descripcion, g.moneda, g.monto_ars, g.monto_usd, g.recurrencia, g.prorratear,
         g.pagador, g.creador, g.contratacion_id, g.creado, g.actualizado, g.orden,
         crm_giwa.tc_de_fecha(g.fecha) as tc,
         to_char((coalesce(g.mes, g.fecha))::timestamp with time zone, 'YYYY-MM'::text) as mes_key,
         g.proveedor_id, g.vence, g.pagado, g.link_fc, g.proyecto_id, g.ref_pago, g.link_pago
    from crm_giwa.gastos_internos g
), x as (
  select g.*,
         (crm_giwa.norm(((coalesce(g.categoria, ''::text) || ' '::text) || coalesce(g.descripcion, ''::text))) ~ '(impuesto|monotrib|arca|afip|ingresos brutos|iibb|retenc)'::text) as es_impuesto
    from g
)
select id, fecha, categoria, tipo, descripcion, moneda, recurrencia, prorratear, pagador, contratacion_id, mes_key, tc,
       case when ((coalesce(monto_ars, (0)::numeric) = (0)::numeric) and (coalesce(monto_usd, (0)::numeric) <> (0)::numeric)) then round((monto_usd * tc))
            else coalesce(monto_ars, (0)::numeric) end as monto_ars,
       case when ((coalesce(monto_usd, (0)::numeric) = (0)::numeric) and (coalesce(monto_ars, (0)::numeric) <> (0)::numeric) and (tc > (0)::numeric)) then round((monto_ars / tc), 2)
            else coalesce(monto_usd, (0)::numeric) end as monto_usd,
       es_impuesto,
       ((not es_impuesto) or ((crm_giwa.norm(coalesce(descripcion, ''::text)) ~ 'monotrib'::text) and (exists (select 1 from crm_giwa.usuarios u
          where (u.monotributo_giwa and (crm_giwa.norm_mail(u.mail) = crm_giwa.norm_mail(x.pagador))))))) as costo_giwa,
       proveedor_id, vence, pagado, link_fc,
       ((proveedor_id is not null) and (pagado is null) and (vence is not null)) as a_pagar,
       proyecto_id, ref_pago, link_pago
  from x;
