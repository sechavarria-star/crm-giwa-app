-- Web de GIWA (14/12/2026): el portal de demos (app.giwa-ia.com) y el cotizador de la web guardan acá,
-- a través de la API de «GIWA - WEB/api» (Apps Script, clave secreta). Antes vivían en la planilla
-- «GIWA · Accesos Demos». Las tablas se crearon el 13/12 directo en la base; este archivo las deja registradas.
set role crm_giwa_dev;

create table if not exists crm_giwa.web_demos (
  id text primary key,
  titulo text not null,
  tipo text,
  descripcion text,
  stack text,
  preview text,
  url text,
  estado text not null default 'Próximamente' check (estado in ('Activa','Próximamente','Oculta')),
  orden int,
  para text,
  acceso text not null default 'Registro' check (acceso in ('Abierta','Registro','Privada'))
);
comment on table crm_giwa.web_demos is 'Demos del portal app.giwa-ia.com (antes hoja Demos de GIWA · Accesos Demos).';

-- Un ingreso por fila: quien ya se registró vuelve a entrar sin el formulario y suma otra fila.
create table if not exists crm_giwa.web_solicitudes (
  id text primary key,
  fecha timestamptz not null default now(),
  nombre text not null,
  empresa text,
  email text not null,
  telefono text,
  demo_id text references crm_giwa.web_demos(id) on update cascade,
  estado text not null default 'Registro'
);
create index if not exists web_solicitudes_lower_idx on crm_giwa.web_solicitudes (lower(email));
comment on table crm_giwa.web_solicitudes is 'Registros del portal de demos (leads).';

create table if not exists crm_giwa.web_presupuestos (
  id text primary key,
  fecha timestamptz not null default now(),
  nombre text not null,
  empresa text,
  email text not null,
  telefono text,
  servicios text not null,
  detalle text,
  plazo text,
  idea text
);
create index if not exists web_presupuestos_fecha_idx on crm_giwa.web_presupuestos (fecha);
comment on table crm_giwa.web_presupuestos is 'Pedidos del cotizador de la web.';

-- Cada pedido queda como solicitud: se pasa al Cotizador (y queda vinculado al borrador) o se descarta.
alter table crm_giwa.web_presupuestos
  add column if not exists estado text not null default 'Pendiente' check (estado in ('Pendiente','En cotizador','Descartado')),
  add column if not exists proyecto_id text references crm_giwa.proyectos(id) on delete set null;

alter table crm_giwa.web_demos enable row level security;
alter table crm_giwa.web_solicitudes enable row level security;
alter table crm_giwa.web_presupuestos enable row level security;
drop policy if exists equipo on crm_giwa.web_demos;
drop policy if exists equipo on crm_giwa.web_solicitudes;
drop policy if exists equipo on crm_giwa.web_presupuestos;
create policy equipo on crm_giwa.web_demos for all to authenticated using ((select crm_giwa.es_equipo())) with check ((select crm_giwa.es_equipo()));
create policy equipo on crm_giwa.web_solicitudes for all to authenticated using ((select crm_giwa.es_equipo())) with check ((select crm_giwa.es_equipo()));
create policy equipo on crm_giwa.web_presupuestos for all to authenticated using ((select crm_giwa.es_equipo())) with check ((select crm_giwa.es_equipo()));

-- Configuración de la web, sección Web de cot_config (la API lee el mail de aviso de acá)
insert into crm_giwa.cot_config (clave, valor, aclaracion, hoja, orden) values
  ('Web_MailAviso', 'contacto@giwa-ia.com', 'Recibe los avisos de registros del portal de demos y de pedidos de presupuesto de la web.', 'Web', 1005619),
  ('Web_DiasLimite', '7', 'Días que dura el acceso a las demos. Todavía sin uso.', 'Web', 1005620),
  ('Web_IngresosLimite', '10', 'Ingresos permitidos a las demos. Todavía sin uso.', 'Web', 1005621)
on conflict (clave) do nothing;

-- Estadísticas del portal de demos: una fila por demo y una con el total (las personas no se suman entre demos)
create or replace view crm_giwa.v_web_demos_resumen with (security_invoker = true) as
select d.id as demo_id, d.titulo, d.orden, d.estado, d.acceso,
       count(s.id)::int as ingresos,
       count(distinct lower(s.email))::int as personas,
       count(s.id) filter (where s.fecha > now() - interval '30 days')::int as ingresos_30d,
       max(s.fecha) as ultimo
from crm_giwa.web_demos d
left join crm_giwa.web_solicitudes s on s.demo_id = d.id
where d.estado <> 'Oculta'
group by d.id, d.titulo, d.orden, d.estado, d.acceso;

create or replace view crm_giwa.v_web_demos_total with (security_invoker = true) as
select count(*)::int as ingresos,
       count(distinct lower(email))::int as personas,
       count(*) filter (where fecha > now() - interval '30 days')::int as ingresos_30d,
       count(distinct lower(email)) filter (where fecha > now() - interval '30 days')::int as personas_30d
from crm_giwa.web_solicitudes;

reset role;
