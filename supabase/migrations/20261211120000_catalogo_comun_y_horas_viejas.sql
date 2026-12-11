-- Catálogo: lo general, igual en todos los tipos, y sin repeticiones (11/12/2026, aprobado por Victoria)
-- · Las repetidas se desactivan (no se borran) con reemplazado_por. Lo tildado pasa a la que queda:
--   si ya estaba tildada la que queda, la repetida se borra (era la que sumaba doble) y la que queda se
--   lleva las horas más altas de las dos; si no, se mueve con sus horas de antes. La referencia sólo
--   baja donde sumaba doble.
-- · Horas viejas fuera del análisis: GDM (87 h estimadas), CRM GIWA y Portal de demos (siembra de repos).
-- · URBA: el costo del MVP de Realistic queda con su contratación (Desarrollo tercerizado).
-- Respaldos: _antes_*_1112. Cada cambio queda en admin_auditoria.
set role crm_giwa_dev;

create table crm_giwa._antes_catalogo_1112 as select * from crm_giwa.catalogo_modulos;
create table crm_giwa._antes_fun_marcas_1112 as select * from crm_giwa.fun_marcas;
create table crm_giwa._antes_desarrollos_1112 as select id, minuta from crm_giwa.desarrollos where id in ('D-0028', 'D-0084', 'D-0086');
create table crm_giwa._antes_costos_1112 as select * from crm_giwa.proyecto_costos where id = 'PC-0007';

create temp table _rep (de text primary key, a text not null);
insert into _rep values
  -- Pruebas: van en la base del agente
  ('IA-011', 'IA-112'),
  -- Manual y documentación: una sola por tipo
  ('APP-074', 'APP-069'), ('APP-075', 'APP-069'), ('APP-077', 'APP-069'),
  ('AUT-013', 'AUT-038'), ('AUT-034', 'AUT-038'), ('AUT-035', 'AUT-038'), ('AUT-036', 'AUT-038'),
  ('BI-020', 'BI-015'), ('BI-021', 'BI-015'), ('BI-023', 'BI-015'),
  ('BOT-027', 'BOT-022'), ('BOT-028', 'BOT-022'), ('BOT-030', 'BOT-022'),
  -- Dashboard: sin genéricos; BI con una sola pregunta de entrada
  ('APP-008', 'APP-066'), ('APP-009', 'APP-066'), ('BOT-008', 'BOT-040'), ('BI-009', 'BI-010'), ('BI-011', 'BI-013'),
  -- Repetidas dentro del tipo
  ('AUT-008', 'AUT-019'), ('AUT-005', 'AUT-021'), ('AUT-006', 'AUT-022'), ('AUT-018', 'AUT-027'),
  ('APP-050', 'APP-063'), ('APP-048', 'APP-045'),
  -- Entre tipos: Infraestructura IT y Discovery se quedan con lo suyo
  ('SS-008', 'IT-002'), ('SS-013', 'IT-007'), ('SS-014', 'IT-006'), ('SS-015', 'IT-005'), ('SS-016', 'IT-004'),
  ('SS-009', 'DISC-002'), ('SS-010', 'DISC-003'), ('SS-011', 'DISC-005'), ('SS-012', 'DISC-006');

do $$
declare
  yo text := 'v.gagey@giwa-ia.com';
  mot text := 'Catálogo común y sin repeticiones (11/12/2026)';
  f record; t record; base_de numeric; base_a numeric; nom_a text; inst_de boolean; inst_a boolean; tot_de numeric; tot_a numeric;
begin
  -- 1) Horas nuevas de lo general: lo ya tildado conserva las de antes
  for f in select m.* from crm_giwa.fun_marcas m join crm_giwa.catalogo_modulos c on c.id = m.modulo_id
            where m.horas is null and (c.id in ('APP-069', 'BI-015', 'BOT-022', 'MM-009', 'SS-017') and c.horas_base <> 3
                                       or c.id = 'APP-073' and c.horas_base <> 3) loop
    update crm_giwa.fun_marcas set horas = (select horas_base from crm_giwa.catalogo_modulos where id = f.modulo_id) where id = f.id;
    insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
    values (yo, 'fun_marcas', f.id::text, 'editar', to_jsonb(f), (select to_jsonb(x) from crm_giwa.fun_marcas x where x.id = f.id), mot || ': conserva sus horas');
  end loop;

  -- 2) Lo tildado en una repetida pasa a la que queda
  for f in select m.* from crm_giwa.fun_marcas m join _rep r on r.de = m.modulo_id order by m.desarrollo_id, m.id loop
    select r.a into strict nom_a from _rep r where r.de = f.modulo_id;
    select horas_base, es_por_instancia into base_de, inst_de from crm_giwa.catalogo_modulos where id = f.modulo_id;
    select horas_base, es_por_instancia into base_a, inst_a from crm_giwa.catalogo_modulos where id = nom_a;
    select * into t from crm_giwa.fun_marcas where desarrollo_id = f.desarrollo_id and modulo_id = nom_a limit 1;
    if found and (t.tiene or not f.tiene) then
      -- la que queda ya está: la repetida sobraba (su nota pasa a la que queda)
      if coalesce(f.nota, '') <> '' and position(f.nota in coalesce(t.nota, '')) = 0 then
        update crm_giwa.fun_marcas set nota = concat_ws(' · ', nullif(t.nota, ''), f.nota) where id = t.id;
      end if;
      -- se comparan totales (horas × cantidad cuando va por instancia)
      tot_de := coalesce(f.horas, base_de) * case when inst_de then coalesce(f.cantidad, 1) else 1 end;
      tot_a  := coalesce(t.horas, base_a) * case when inst_a then coalesce(t.cantidad, 1) else 1 end;
      if f.tiene and f.estado is not distinct from t.estado and tot_de > tot_a then
        update crm_giwa.fun_marcas set horas = round(tot_de / case when inst_a then greatest(coalesce(t.cantidad, 1), 1) else 1 end, 2) where id = t.id;
      end if;
      delete from crm_giwa.fun_marcas where id = f.id;
      insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
      values (yo, 'fun_marcas', f.id::text, 'borrar', to_jsonb(f), null, mot || ': repetida de ' || nom_a);
    else
      if found then   -- la que queda estaba en No y la repetida en Sí: queda la repetida, con el id nuevo
        delete from crm_giwa.fun_marcas where id = t.id;
        insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
        values (yo, 'fun_marcas', t.id::text, 'borrar', to_jsonb(t), null, mot || ': la reemplaza ' || f.modulo_id);
      end if;
      update crm_giwa.fun_marcas
         set modulo_id = nom_a,
             nombre = (select nombre from crm_giwa.catalogo_modulos where id = nom_a),
             horas = coalesce(f.horas, base_de) * case when inst_de and not inst_a then coalesce(f.cantidad, 1) else 1 end
       where id = f.id;
      insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
      values (yo, 'fun_marcas', f.id::text, 'editar', to_jsonb(f), (select to_jsonb(x) from crm_giwa.fun_marcas x where x.id = f.id), mot || ': pasa a ' || nom_a);
    end if;
  end loop;
end $$;

-- 3) El catálogo
update crm_giwa.catalogo_modulos c set activo = false, reemplazado_por = r.a from _rep r where c.id = r.de;
update crm_giwa.catalogo_modulos set nombre = 'Manual y documentación', pregunta = '¿Requiere manual y documentación de traspaso?', horas_base = 3
 where id in ('APP-069', 'AUT-038', 'BI-015', 'BOT-022', 'IA-086', 'MM-009', 'SS-017');
update crm_giwa.catalogo_modulos set horas_base = 3 where id = 'APP-073';   -- Administradores: 3 h, como en los otros tipos
update crm_giwa.catalogo_modulos set nombre = 'Dashboard · Incluye dashboard', pregunta = '¿Incluye dashboard?' where id = 'APP-022';
update crm_giwa.catalogo_modulos set nombre = 'Dashboard · Ejecutivo', pregunta = '¿Tablero ejecutivo?' where id in ('APP-065', 'BI-012');
update crm_giwa.catalogo_modulos set nombre = 'Dashboard · Operativo', pregunta = '¿Tablero operativo?' where id in ('APP-066', 'BI-013');
update crm_giwa.catalogo_modulos set nombre = 'Dashboard · KPIs' where id = 'APP-067';
update crm_giwa.catalogo_modulos set padre = 'BI-010' where id in ('BI-012', 'BI-013');
update crm_giwa.catalogo_modulos set nombre = 'Notificaciones y recordatorios', pregunta = '¿Envía notificaciones o recordatorios?' where id = 'AUT-027';
update crm_giwa.catalogo_modulos set nombre = 'Base de datos existente (SQL)' where id = 'APP-045';
-- lo ya tildado lleva el nombre nuevo
update crm_giwa.fun_marcas f set nombre = c.nombre from crm_giwa.catalogo_modulos c
 where c.id = f.modulo_id and f.nombre is distinct from c.nombre
   and c.id in ('APP-069', 'AUT-038', 'BI-015', 'BOT-022', 'IA-086', 'MM-009', 'SS-017', 'APP-022', 'APP-065', 'BI-012', 'APP-066', 'BI-013', 'APP-067', 'AUT-027', 'APP-045');
insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
select 'v.gagey@giwa-ia.com', 'catalogo_modulos', n.id, 'editar', to_jsonb(a), to_jsonb(n), 'Catálogo común y sin repeticiones (11/12/2026)'
  from crm_giwa.catalogo_modulos n join crm_giwa._antes_catalogo_1112 a on a.id = n.id
 where to_jsonb(a) <> to_jsonb(n);

-- 4) Horas viejas: sale lo que salía de ellas; precio, abono y estado quedan
update crm_giwa.desarrollos
   set minuta = (crm_giwa.json_seguro(minuta)::jsonb || jsonb_build_object('analisis',
         (crm_giwa.json_seguro(minuta)::jsonb -> 'analisis') - array['horas', 'referencia', 'veredicto', 'desvio_pct', 'vh_implicito',
                                                                    'vh_referencia', 'meses_abono_para_cubrir', 'fuente_horas']))::text
 where id in ('D-0028', 'D-0084', 'D-0086');

-- 5) URBA: el MVP de Realistic con su contratación
update crm_giwa.proyecto_costos set contratacion_id = 'CONT-032' where id = 'PC-0007' and contratacion_id is null;

insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
select 'v.gagey@giwa-ia.com', 'desarrollos', d.id, 'editar', jsonb_build_object('analisis', crm_giwa.json_seguro(a.minuta)::jsonb -> 'analisis'),
       jsonb_build_object('analisis', crm_giwa.json_seguro(d.minuta)::jsonb -> 'analisis'), 'Horas viejas fuera del análisis (11/12/2026)'
  from crm_giwa.desarrollos d join crm_giwa._antes_desarrollos_1112 a on a.id = d.id
union all
select 'v.gagey@giwa-ia.com', 'proyecto_costos', 'PC-0007', 'editar', jsonb_build_object('contratacion_id', null),
       jsonb_build_object('contratacion_id', 'CONT-032'), 'URBA: el MVP de Realistic con su contratación (11/12/2026)';

drop table _rep;
