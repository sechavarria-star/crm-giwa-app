-- Pedido de Vicky, 03/12/2026: el estado del ticket es automático y son tres:
-- Nuevo (al crearlo) → En proceso (primera respuesta de GIWA, ya lo hace soporte_nota) → Cerrado (botón «Cerrar ticket»).
-- Sale «Esperando cliente»: los que estaban así pasan a En proceso. No se borra ningún dato.
set role crm_giwa_dev;

update crm_giwa.cot_config set valor = 'Nuevo,En proceso,Cerrado' where clave = 'Soporte_Estado';
update crm_giwa.soporte_tickets set estado = 'En proceso', actualizado = now() where estado = 'Esperando cliente';

reset role;
