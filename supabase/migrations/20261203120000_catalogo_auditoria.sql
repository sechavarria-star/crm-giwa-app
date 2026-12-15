-- Auditoría del catálogo de funcionalidades (03/12/2026, aprobada por Victoria)
-- Nuevos: lo que se vende y no estaba. Desactivados (no borrados): repetidos o sin horas propias.
create table if not exists crm_giwa._antes_catalogo_0312 as select * from crm_giwa.catalogo_modulos;

insert into crm_giwa.catalogo_modulos (id,tipo_desarrollo_id,etapa,orden,nombre,bloque_comercial,entregable,pregunta,sugerido,horas_base,es_relevamiento,es_replicable,es_por_instancia,padre,factor,efecto,alcance,nivel,grupo,activo) values
('APP-090','APP','Configuración',205,'Lectura de PDF / OCR','Documentos','Desarrollo','¿Debe leer PDFs o imágenes?',false,6,false,true,false,null,1.3,'Horas','Opcional',null,null,true),
('APP-091','APP','Configuración',206,'Emails automáticos','Automatización','Desarrollo','¿Envía emails automáticos?',false,3,false,true,false,null,1,'Horas','Opcional',null,null,true),
('APP-092','APP','Configuración',207,'Envío por WhatsApp','Integraciones','Desarrollo','¿Envía mensajes o reportes por WhatsApp?',false,4,false,true,false,null,1,'Horas','Opcional',null,null,true),
('APP-093','APP','Configuración',32,'App de escritorio para Mac','Arquitectura','Desarrollo','¿Necesita una app instalable en Mac?',false,12,false,true,false,null,1,'Horas','Opcional',null,null,true),
('IA-126','IA','Configuración',610,'Autoasignación por perfil','Agenda y operaciones','Desarrollo','Asigna tickets o casos según perfil y carga',false,8,false,true,false,'IA-107',1,'Horas','Opcional','opcion','Agenda y operaciones',true),
('IA-127','IA','Configuración',510,'Multi-cliente','Datos e infraestructura','Datos aislados por cliente','Atiende a varios clientes con datos separados',false,10,false,true,false,null,1,'Horas','Opcional','opcion','Datos e infraestructura',true),
('IA-128','IA','Producción',703,'Monitoreo y avisos','Tablero y reportes','Monitoreo de ejecuciones y avisos de error','Monitoreo y avisos',false,4,false,true,false,'IA-046',1,'Horas','Opcional','opcion','Seguimiento y reportes',true);

-- Un solo módulo de email en Automatización (Redes ya lo usa)
update crm_giwa.catalogo_modulos set nombre = 'Email: envío, lectura y aprobaciones', pregunta = '¿Envía, lee o aprueba por email?' where id = 'AUT-017';
update crm_giwa.catalogo_modulos set activo = false, reemplazado_por = 'AUT-017' where id in ('AUT-004','AUT-028');
-- Multisede una sola vez
update crm_giwa.catalogo_modulos set activo = false, reemplazado_por = 'APP-010' where id = 'APP-034';
-- Excel no depende de Turnos
update crm_giwa.catalogo_modulos set padre = null where id = 'APP-047';
-- Sin horas propias: se desactivan; la auditoría de conversaciones pasa a tener horas
update crm_giwa.catalogo_modulos set activo = false where id in ('APP-003','APP-004','APP-024');
update crm_giwa.catalogo_modulos set horas_base = 3 where id = 'IA-098';
