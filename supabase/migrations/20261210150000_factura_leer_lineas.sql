-- crm_giwa · Leer una factura: también las líneas del detalle y el domicilio del receptor · 10/12/2026
-- Sólo suma campos al pedido: quien ya usaba la lectura (Gastos) sigue igual. Si una frase no está exactamente una vez, corta y no aplica nada.
do $m$
declare x record; def text;
begin
  select pg_get_functiondef('crm_giwa.factura_leer_pedir(text,text)'::regprocedure) into def;
  for x in select * from (values
    ('''JSON: {"tipo":""', '''items: una entrada por cada renglón del detalle («Producto / Servicio»), en orden, aunque el texto ocupe varias líneas: concepto = la descripción completa sin el código, importe = su subtotal. '' ||
       ''El PDF suele repetir la misma factura (ORIGINAL, DUPLICADO, TRIPLICADO): leé sólo la primera copia. receptor_domicilio: el domicilio de quien recibe la factura, no el del emisor. '' ||
       ''No cruces emisor y receptor: el emisor es el del encabezado, junto a la letra y «Ingresos Brutos»; el receptor es el del recuadro «Apellido y Nombre / Razón Social», con su CUIT. '' ||
       ''JSON: {"tipo":""'),
    ('"receptor_condicion_iva":"",', '"receptor_condicion_iva":"","receptor_domicilio":"",'),
    ('"vence_pago":"","detalle":""}', '"vence_pago":"","detalle":"","items":[{"concepto":"","importe":0}]}')
  ) c(antes, despues) loop
    if (length(def) - length(replace(def, x.antes, ''))) / length(x.antes) <> 1 then raise exception 'La frase a cambiar no aparece una sola vez: %', x.antes; end if;
    def := replace(def, x.antes, x.despues);
  end loop;
  execute def;
end $m$;
