-- Catálogo: funcionalidades que faltaban, BI ordenado y Red neuronal como tipo nuevo (11/12/2026, aprobado por Victoria)
-- · Horas tomadas de la misma funcionalidad en otro tipo; Servidor MCP y Red neuronal, horas propuestas y aprobadas.
-- · BI: conexión, visualizaciones, validación y publicación son la base; la entrada de dashboards es la misma que en los
--   otros tipos; dashboards y exportación iguales a Web App («Reportes con exportación» queda inactiva).
-- Respaldo: _antes_catalogo_1112b. Cada alta y cambio queda en admin_auditoria. No se tocan montos ni lo ya tildado.
set role crm_giwa_dev;

create table crm_giwa._antes_catalogo_1112b as select * from crm_giwa.catalogo_modulos;
create table crm_giwa._antes_tipos_1112b as select * from crm_giwa.tipos_desarrollo;

insert into crm_giwa.tipos_desarrollo (id, nombre, descripcion, orden) values
  ('RN', 'Red neuronal', 'Diseño, entrenamiento y puesta en producción de modelos de redes neuronales (predicción, clasificación o '
   || 'reconocimiento) con los datos del cliente.', 13);

insert into crm_giwa.catalogo_modulos (id, tipo_desarrollo_id, etapa, orden, nombre, bloque_comercial, entregable, pregunta, sugerido, horas_base,
  es_relevamiento, es_replicable, es_por_instancia, padre, factor, efecto, alcance, nivel, grupo, activo) values
  -- Automatización: panel web
  ('AUT-053', 'AUT', 'Configuración', 361, 'Panel web', 'Panel web', 'Desarrollo', '¿El equipo necesita un panel web?', false, 0, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('AUT-054', 'AUT', 'Configuración', 362, 'Ingreso con usuario y roles', 'Panel web', 'Desarrollo', '¿Ingreso con usuario y roles?', false, 8, false, true, false, 'AUT-053', 1, 'Horas', 'Opcional', null, null, true),
  ('AUT-055', 'AUT', 'Configuración', 363, 'Pantallas de alta y edición', 'Panel web', 'Desarrollo', '¿Pantallas de alta y edición? (cantidad)', false, 3, false, true, true, 'AUT-053', 1, 'Horas', 'Opcional', null, null, true),
  -- BI
  ('BI-024', 'BI', 'Configuración', 59, 'Accesos por usuario', 'Seguridad', 'Cada usuario ve sólo lo suyo', '¿Cada perfil ve datos distintos? (cantidad de roles)', false, 1, false, true, true, null, 1, 'Horas', 'Opcional', null, null, true),
  ('BI-025', 'BI', 'Configuración', 60, 'Actualización automática de datos', 'Datos', 'Datos que se actualizan solos', '¿Los datos se actualizan solos?', false, 3, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('BI-026', 'BI', 'Diseño', 249, 'Dashboard · KPIs', 'Dashboard', 'Tablero de seguimiento', '¿Necesita KPIs?', true, 4, true, false, false, 'BI-010', 1, 'Horas', 'Básico', null, null, true),
  ('BI-027', 'BI', 'Configuración', 337, 'Dashboard · Comercial', 'Dashboard', 'Tablero de seguimiento', '¿Tablero comercial? (cantidad)', false, 8, false, true, true, 'BI-010', 1, 'Horas', 'Opcional', null, null, true),
  ('BI-028', 'BI', 'Configuración', 338, 'Dashboard · Productividad', 'Dashboard', 'Tablero de seguimiento', '¿Tablero de productividad? (cantidad)', false, 8, false, true, true, 'BI-010', 1, 'Horas', 'Opcional', null, null, true),
  ('BI-029', 'BI', 'Configuración', 339, 'Dashboard · Personalizado', 'Dashboard', 'Tablero de seguimiento', '¿Tablero a medida? (cantidad)', false, 12, false, true, true, 'BI-010', 1, 'Horas', 'Opcional', null, null, true),
  ('BI-030', 'BI', 'Configuración', 340, 'Dashboard · Exportar a Excel', 'Dashboard', 'Tablero de seguimiento', '¿Exporta a Excel?', false, 2, false, true, false, 'BI-010', 1, 'Horas', 'Básico', null, null, true),
  ('BI-031', 'BI', 'Configuración', 341, 'Dashboard · Exportar a PDF', 'Dashboard', 'Tablero de seguimiento', '¿Exporta a PDF?', false, 3, false, true, false, 'BI-010', 1, 'Horas', 'Opcional', null, null, true),
  ('BI-032', 'BI', 'Configuración', 342, 'Dashboard · Envío por email', 'Dashboard', 'Tablero de seguimiento', '¿Se envía por email?', false, 3, false, true, false, 'BI-010', 1, 'Horas', 'Opcional', null, null, true),
  -- Agente IA
  ('IA-129', 'IA', 'Configuración', 405, 'Servidor MCP', 'Integraciones', 'Desarrollo', 'Servidor MCP: el agente usa herramientas o datos de la empresa', false, 8, false, false, false, 'IA-105', 1, 'Integración', 'Opcional', 'opcion', 'Integraciones', true),
  -- Web App
  ('APP-094', 'APP', 'Configuración', 208, 'Notificaciones y recordatorios', 'Automatización', 'Desarrollo', '¿Envía notificaciones o recordatorios?', false, 3, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('APP-095', 'APP', 'Configuración', 209, 'Tareas programadas', 'Automatización', 'Desarrollo', '¿Ejecuta tareas programadas?', false, 3, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  -- Red neuronal: base
  ('RN-001', 'RN', 'Diseño', 1, 'Definición del problema y métricas', 'Base del modelo', 'Problema, datos de entrada y métrica de éxito definidos', '', true, 6, true, false, false, null, 1, 'Horas', 'Básico', 'base', null, true),
  ('RN-002', 'RN', 'Diseño', 2, 'Relevamiento y preparación de datos', 'Base del modelo', 'Datos limpios y listos para entrenar', '', true, 12, false, false, false, null, 1, 'Horas', 'Básico', 'base', null, true),
  ('RN-003', 'RN', 'Configuración', 3, 'Diseño y entrenamiento del modelo', 'Base del modelo', 'Modelo entrenado', '', true, 16, false, false, false, null, 1, 'Horas', 'Básico', 'base', null, true),
  ('RN-004', 'RN', 'Pruebas', 4, 'Evaluación y ajuste', 'Base del modelo', 'Modelo validado contra la métrica', '', true, 8, false, false, false, null, 1, 'Horas', 'Básico', 'base', null, true),
  ('RN-005', 'RN', 'Producción', 5, 'Puesta en producción (API)', 'Base del modelo', 'Modelo publicado como servicio', '', true, 6, false, false, false, null, 1, 'Horas', 'Básico', 'base', null, true),
  -- Red neuronal: opcionales
  ('RN-006', 'RN', 'Diseño', 10, 'Etiquetado de datos', 'Datos', 'Datos etiquetados', '¿Hay que etiquetar datos? (cantidad: miles de registros)', false, 4, false, true, true, null, 1, 'Horas', 'Opcional', null, null, true),
  ('RN-007', 'RN', 'Producción', 20, 'Reentrenamiento programado', 'Operación', 'El modelo se reentrena solo', '¿Se reentrena en forma periódica?', false, 6, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('RN-008', 'RN', 'Producción', 21, 'Monitoreo del modelo', 'Operación', 'Aviso cuando baja la precisión', '¿Se monitorea la precisión del modelo?', false, 4, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('RN-009', 'RN', 'Configuración', 30, 'Integración con sistema de la empresa', 'Integraciones', 'Desarrollo', '¿Se conecta con un sistema de la empresa? (anotá el nombre en la nota)', false, 8, false, true, false, null, 1, 'Integración', 'Opcional', null, null, true),
  -- Red neuronal: lo común
  ('RN-010', 'RN', 'Configuración', 139, 'Dashboard · Incluye dashboard', 'Dashboard', 'Desarrollo', '¿Incluye dashboard?', true, 0, false, true, false, null, 1, 'Horas', 'Opcional', null, null, true),
  ('RN-011', 'RN', 'Configuración', 246, 'Dashboard · Ejecutivo', 'Dashboard', 'Tablero de seguimiento', '¿Tablero ejecutivo?', false, 8, false, true, false, 'RN-010', 1, 'Horas', 'Opcional', null, null, true),
  ('RN-012', 'RN', 'Configuración', 248, 'Dashboard · Operativo', 'Dashboard', 'Tablero de seguimiento', '¿Tablero operativo?', false, 8, false, true, false, 'RN-010', 1, 'Horas', 'Opcional', null, null, true),
  ('RN-013', 'RN', 'Diseño', 249, 'Dashboard · KPIs', 'Dashboard', 'Tablero de seguimiento', '¿Necesita KPIs?', true, 4, true, false, false, 'RN-010', 1, 'Horas', 'Básico', null, null, true),
  ('RN-014', 'RN', 'Producción', 285, 'Capacitación · Incluye capacitación', 'Capacitación', 'Capacitación', '¿Incluye capacitación?', false, 0, false, false, false, null, 1, 'Horas', 'Básico', null, null, true),
  ('RN-015', 'RN', 'Producción', 286, 'Capacitación · Usuario final', 'Capacitación', 'Capacitación', '¿Sesiones para usuario final?', false, 2, false, false, true, 'RN-014', 1, 'Horas', 'Básico', null, null, true),
  ('RN-016', 'RN', 'Producción', 287, 'Capacitación · Operadores', 'Capacitación', 'Capacitación', '¿Sesiones para operadores?', false, 2, false, false, true, 'RN-014', 1, 'Horas', 'Básico', null, null, true),
  ('RN-017', 'RN', 'Producción', 288, 'Capacitación · Administradores', 'Capacitación', 'Capacitación', '¿Sesiones para administradores?', false, 3, false, false, true, 'RN-014', 1, 'Horas', 'Opcional', null, null, true),
  ('RN-018', 'RN', 'Producción', 291, 'Capacitación · Grabación', 'Capacitación', 'Capacitación', '¿Se graban las sesiones?', false, 1, false, false, false, 'RN-014', 1, 'Horas', 'Opcional', null, null, true),
  ('RN-019', 'RN', 'Producción', 262, 'Manual y documentación', 'Capacitación', 'Documentación', '¿Requiere manual y documentación de traspaso?', false, 3, false, true, false, 'RN-014', 1, 'Horas', 'Opcional', null, null, true);

-- BI: la base del desarrollo, sin colgar de la pregunta de dashboards
update crm_giwa.catalogo_modulos set padre = null, nivel = 'base', sugerido = true, pregunta = 'Conexión a las fuentes de datos (por fuente)' where id = 'BI-003';
update crm_giwa.catalogo_modulos set padre = null, pregunta = '¿Requiere transformación o limpieza de datos (ETL)?' where id = 'BI-004';
update crm_giwa.catalogo_modulos set padre = null, nivel = 'base', sugerido = true, pregunta = 'Visualizaciones interactivas' where id = 'BI-005';
update crm_giwa.catalogo_modulos set padre = null, nivel = 'base', sugerido = true, pregunta = 'Validación contra la fuente' where id = 'BI-006';
update crm_giwa.catalogo_modulos set padre = null, nivel = 'base', sugerido = true, pregunta = 'Publicación y permisos' where id = 'BI-007';
update crm_giwa.catalogo_modulos set nombre = 'Dashboard · Incluye dashboard', pregunta = '¿Incluye dashboard?', bloque_comercial = 'Dashboard', sugerido = true where id = 'BI-010';
update crm_giwa.catalogo_modulos set bloque_comercial = 'Dashboard' where id in ('BI-012', 'BI-013');
update crm_giwa.catalogo_modulos set activo = false, reemplazado_por = 'BI-030' where id = 'BI-014';
update crm_giwa.catalogo_modulos set pregunta = '¿Qué herramienta de BI usa? (anotá cuál en la nota)' where id = 'BI-008';

-- lo ya tildado lleva el nombre nuevo
update crm_giwa.fun_marcas f set nombre = c.nombre from crm_giwa.catalogo_modulos c
 where c.id = f.modulo_id and c.id = 'BI-010' and f.nombre is distinct from c.nombre;

insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
select 'v.gagey@giwa-ia.com', 'catalogo_modulos', n.id, 'editar', to_jsonb(a), to_jsonb(n), 'Catálogo: faltantes, BI y Red neuronal (11/12/2026)'
  from crm_giwa.catalogo_modulos n left join crm_giwa._antes_catalogo_1112b a on a.id = n.id
 where a.id is null or to_jsonb(a) <> to_jsonb(n)
union all
select 'v.gagey@giwa-ia.com', 'tipos_desarrollo', 'RN', 'editar', null, to_jsonb(t), 'Catálogo: faltantes, BI y Red neuronal (11/12/2026)'
  from crm_giwa.tipos_desarrollo t where t.id = 'RN';
