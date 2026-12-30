-- Transferí de más (30/12/2026): lo que se le transfirió de más a Diego se descuenta solo de lo próximo.
--   · socio_saldos: cada importe de más (fecha, monto, nota, quién). Se anula, no se borra.
--   · socio_saldo_usos: cuánto se descontó en cada cobro transferido.
--   · Al poner transf_fecha en un cobro se aplica el saldo, del más viejo al más nuevo; lo que sobra queda.
--     Si la transferencia se deshace, el descuento vuelve al saldo.
--   · Sólo de Victoria o Sebastián hacia Diego (D1): cuando transfiere Diego no se descuenta ni se muestra.
-- No cambia cobros, facturas, gastos ni v_reparto_socio.
set role crm_giwa_dev;

create table if not exists crm_giwa.socio_saldos (
  id          bigint generated always as identity primary key,
  fecha       date not null,
  monto       numeric(14,2) not null check (monto > 0),
  nota        text,
  quien       text not null,
  creado      timestamptz not null default now(),
  anulado_por text,
  anulado_en  timestamptz
);
create table if not exists crm_giwa.socio_saldo_usos (
  cobro_id text primary key references crm_giwa.cobros(id) on update cascade on delete cascade,
  monto    numeric(14,2) not null check (monto > 0),
  creado   timestamptz not null default now()
);
-- Se leen desde la app; se escriben sólo con las funciones de abajo
alter table crm_giwa.socio_saldos enable row level security;
alter table crm_giwa.socio_saldo_usos enable row level security;
drop policy if exists equipo on crm_giwa.socio_saldos;
create policy equipo on crm_giwa.socio_saldos for select to authenticated using ((select crm_giwa.es_equipo()));
drop policy if exists equipo on crm_giwa.socio_saldo_usos;
create policy equipo on crm_giwa.socio_saldo_usos for select to authenticated using ((select crm_giwa.es_equipo()));
revoke insert, update, delete on crm_giwa.socio_saldos, crm_giwa.socio_saldo_usos from authenticated;
grant select on crm_giwa.socio_saldos, crm_giwa.socio_saldo_usos to authenticated;

create or replace function crm_giwa._transfiere_diego() returns boolean
language sql stable security definer set search_path to 'crm_giwa', 'public' as $$
  select exists (select 1 from crm_giwa.usuarios where id = 'D1' and crm_giwa.norm_mail(mail) = coalesce(crm_giwa.mi_mail(), ''))
$$;

-- Lo que queda de cada saldo, consumido del más viejo al más nuevo
create or replace view crm_giwa.v_socio_saldos with (security_invoker = true) as
with u as (select coalesce(sum(monto), 0) as usado from crm_giwa.socio_saldo_usos),
s as (
  select x.*, sum(x.monto) over (order by x.fecha, x.id) as acum from crm_giwa.socio_saldos x where x.anulado_en is null
), r as (
  select s.id, s.fecha, s.monto, s.nota, s.quien, least(s.monto, greatest(0, s.acum - u.usado)) as resta from s cross join u
)
select * from r where resta > 0 and not crm_giwa._transfiere_diego();
grant select on crm_giwa.v_socio_saldos to authenticated;

create or replace function crm_giwa.registrar_saldo_socio(p_monto numeric, p_fecha date, p_nota text default null) returns jsonb
language plpgsql security definer set search_path to 'crm_giwa', 'public' as $$
declare nid bigint;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if crm_giwa._transfiere_diego() then raise exception 'El saldo a favor es sólo de lo que se le transfiere a Diego.'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'Falta el monto'; end if;
  if p_fecha is null then raise exception 'Falta la fecha'; end if;
  perform pg_advisory_xact_lock(hashtext('crm_giwa.socio_saldos'));
  insert into crm_giwa.socio_saldos (fecha, monto, nota, quien)
  values (p_fecha, round(p_monto, 2), nullif(btrim(p_nota), ''), coalesce(crm_giwa.mi_mail(), 'base')) returning id into nid;
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function crm_giwa.anular_saldo_socio(p_id bigint) returns jsonb
language plpgsql security definer set search_path to 'crm_giwa', 'public' as $$
declare s record;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  perform pg_advisory_xact_lock(hashtext('crm_giwa.socio_saldos'));
  select * into s from crm_giwa.v_socio_saldos where id = p_id;
  if not found then raise exception 'Ese saldo ya se descontó o se anuló.'; end if;
  if s.resta < s.monto then raise exception 'Ya se descontó una parte en una transferencia: no se puede anular.'; end if;
  update crm_giwa.socio_saldos set anulado_por = coalesce(crm_giwa.mi_mail(), 'base'), anulado_en = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Al transferir se descuenta el saldo; al deshacer la transferencia, vuelve
create or replace function crm_giwa._cobro_usa_saldo() returns trigger
language plpgsql security definer set search_path to 'crm_giwa', 'public' as $$
declare disp numeric; toca numeric;
begin
  if new.transf_fecha is null and old.transf_fecha is not null then
    delete from crm_giwa.socio_saldo_usos where cobro_id = new.id;
  elsif new.transf_fecha is not null and old.transf_fecha is null and not crm_giwa._transfiere_diego() then
    perform pg_advisory_xact_lock(hashtext('crm_giwa.socio_saldos'));
    select coalesce(sum(resta), 0) into disp from crm_giwa.v_socio_saldos;
    if disp > 0 then
      select socio into toca from crm_giwa.v_reparto_socio where id = new.id;
      if coalesce(toca, 0) > 0 then
        insert into crm_giwa.socio_saldo_usos (cobro_id, monto) values (new.id, least(disp, toca));
      end if;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists usa_saldo on crm_giwa.cobros;
create trigger usa_saldo after update of transf_fecha on crm_giwa.cobros
  for each row execute function crm_giwa._cobro_usa_saldo();

revoke all on function crm_giwa.registrar_saldo_socio(numeric, date, text), crm_giwa.anular_saldo_socio(bigint), crm_giwa._cobro_usa_saldo() from public;
grant execute on function crm_giwa._transfiere_diego(), crm_giwa.registrar_saldo_socio(numeric, date, text), crm_giwa.anular_saldo_socio(bigint) to authenticated;

-- El aviso a Diego dice lo que realmente se le transfirió
do $mig$
declare o text := pg_get_functiondef('crm_giwa._avisar_cobro(text[],text,date)'::regprocedure); n text;
begin
  n := replace(o, $a$coalesce(sum(r.socio), 0) as socio,$a$, $b$coalesce(sum(r.socio), 0) as socio,
           coalesce(sum((select sum(u.monto) from crm_giwa.socio_saldo_usos u where u.cobro_id = v.id)), 0) as usado,$b$);
  if n = o then raise exception '_avisar_cobro: usado'; end if; o := n;
  n := replace(o, $a$then x.monto else x.socio end,$a$, $b$then x.monto else x.socio - x.usado end,$b$);
  if n = o then raise exception '_avisar_cobro: plata'; end if; o := n;
  n := replace(o, $a$', el ' || to_char(fecha, 'DD/MM') || '.' end;$a$, $b$', el ' || to_char(fecha, 'DD/MM') ||
                             case when x.usado > 0 then ' (ya descontados $ ' || translate(to_char(x.usado, 'FM999,999,999,990.00'), ',.', '.,') || ' que te había transferido de más)' else '' end || '.' end;$b$);
  if n = o then raise exception '_avisar_cobro: texto'; end if;
  execute n;
end $mig$;

reset role;
