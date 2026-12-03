-- Gemini en un solo lugar: la base (Vicky, 02/12/2026). Una sola clave, la de Configuración (crm_giwa.secretos),
-- que nunca sale de la base. Se llama con pg_net: el pedido devuelve un número y el resultado se consulta después.
--   _gemini_pedir(partes, buscar, es_json)   interno: arma el pedido con el modelo de cot_config (gemini_modelo)
--   gemini_resultado(id)                    {listo:false} mientras espera; después {ok, texto, json}. Sólo el equipo.
--   factura_leer_pedir(b64, mime)           leer una factura (Administración y Gastos)
--   cot_interpretar_pedir(texto, tipo)      tildar desde el texto (Cotizador › En la reunión)
--   mercado_gemini_pedir(rol, fuente, urls) proponer un valor de mercado (con búsqueda web)
--   enl_buscar(act, ya)                     buscar enlatados (con búsqueda web)
-- La búsqueda web de Google necesita la facturación activa de la API de Gemini; sin ella, Google responde 429.
set role crm_giwa_dev;

insert into crm_giwa.cot_config (clave, valor, aclaracion) values ('gemini_modelo', 'gemini-3.5-flash-lite', 'Modelo de Gemini que usa la base')
on conflict (clave) do nothing;

create or replace function crm_giwa._gemini_pedir(partes jsonb, buscar boolean default false, es_json boolean default false) returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare k text; m text; cfg jsonb; rid bigint;
begin
  select valor into k from crm_giwa.secretos where clave = 'gemini_api_key';
  if coalesce(k, '') = '' then raise exception 'Falta cargar la clave de Gemini (Configuración › Telegram).'; end if;
  m := coalesce(nullif(trim((select valor from crm_giwa.cot_config where clave = 'gemini_modelo')), ''), 'gemini-3.5-flash-lite');
  cfg := jsonb_build_object('temperature', 0.2) || case when es_json then jsonb_build_object('responseMimeType', 'application/json') else '{}'::jsonb end;
  select net.http_post(
    url := 'https://generativelanguage.googleapis.com/v1beta/models/' || m || ':generateContent',
    body := jsonb_build_object('contents', jsonb_build_array(jsonb_build_object('parts', partes)), 'generationConfig', cfg) ||
            case when buscar then jsonb_build_object('tools', jsonb_build_array(jsonb_build_object('google_search', '{}'::jsonb))) else '{}'::jsonb end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-goog-api-key', k),
    timeout_milliseconds := 120000) into rid;
  return rid;
end $$;
revoke all on function crm_giwa._gemini_pedir(jsonb, boolean, boolean) from public, anon, authenticated;

create or replace function crm_giwa.gemini_resultado(rid bigint) returns jsonb
language plpgsql stable security definer set search_path = crm_giwa, public as $$
declare r record; t text; m text; j jsonb;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('listo', false); end if;
  if coalesce(r.timed_out, false) then return jsonb_build_object('listo', true, 'ok', false, 'msg', 'Gemini tardó demasiado: probá de nuevo.'); end if;
  if r.status_code = 429 then return jsonb_build_object('listo', true, 'ok', false, 'msg', 'Google no permite esta consulta con la clave actual: la búsqueda web necesita la facturación activa de la API de Gemini.'); end if;
  if r.status_code is distinct from 200 then return jsonb_build_object('listo', true, 'ok', false, 'msg', 'Gemini respondió ' || coalesce(r.status_code::text, coalesce(r.error_msg, 'sin respuesta'))); end if;
  select string_agg(x ->> 'text', '') into t from jsonb_array_elements(coalesce(r.content::jsonb -> 'candidates' -> 0 -> 'content' -> 'parts', '[]')) x;
  m := substring(coalesce(t, '') from '\{.*\}');
  begin j := m::jsonb; exception when others then j := null; end;
  return jsonb_build_object('listo', true, 'ok', true, 'texto', coalesce(t, ''), 'json', j);
end $$;

-- Leer una factura (PDF o imagen). Devuelve lo que figura; la validación (CUIT, totales, CAE) la hace la pantalla.
create or replace function crm_giwa.factura_leer_pedir(b64 text, mime text) returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare p text;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if coalesce(mime, '') !~ '^(application/pdf|image/(png|jpe?g|webp))$' then raise exception 'Tiene que ser un PDF o una imagen (JPG, PNG).'; end if;
  if length(coalesce(b64, '')) > 14000000 then raise exception 'El archivo es muy grande (máximo 10 MB).'; end if;
  p := 'Sos un lector de comprobantes fiscales argentinos (AFIP/ARCA). Leé el documento y devolvé SOLO lo que figura escrito en él. ' ||
       'Si un dato no se ve o no se puede leer con certeza, devolvé null: nunca lo deduzcas ni lo inventes. ' ||
       'tipo: uno de Factura A, Factura B, Factura C, Nota de crédito A, Nota de crédito B, Nota de crédito C, Nota de débito A, Nota de débito B, Nota de débito C, Factura E, Recibo, Factura del exterior ' ||
       '(la letra sale del recuadro grande A/B/C; el código 01/06/11 es factura, 03/08/13 nota de crédito, 02/07/12 nota de débito). ' ||
       'Si la emite una empresa del exterior (sin CUIT argentino ni CAE, ej. un invoice de Supabase o Google), tipo = «Factura del exterior» y numero = el número del invoice. ' ||
       'numero: «punto de venta-número», ej. 00005-00000048. fecha, cae_vto y vence_pago (vencimiento para el pago, «Due date»): AAAA-MM-DD. CUIT: sólo los 11 dígitos. ' ||
       'moneda: ARS o USD. Importes como número con punto decimal, sin separador de miles. ' ||
       'iva: una línea por alícuota discriminada (alicuota en %, base y monto); vacío si no discrimina IVA. otros: percepciones u otros impuestos. ' ||
       'JSON: {"tipo":"","numero":"","fecha":"","emisor_cuit":"","emisor_razon_social":"","emisor_condicion_iva":"","receptor_cuit":"","receptor_razon_social":"","receptor_condicion_iva":"",' ||
       '"moneda":"","neto_gravado":0,"no_gravado":0,"iva":[{"alicuota":21,"base":0,"monto":0}],"otros":[{"concepto":"","monto":0}],"total":0,"cae":"","cae_vto":"","vence_pago":"","detalle":""}';
  return crm_giwa._gemini_pedir(jsonb_build_array(jsonb_build_object('inline_data', jsonb_build_object('mime_type', mime, 'data', b64)), jsonb_build_object('text', p)), false, true);
end $$;

-- Tildar desde el texto (minuta o README): módulos del catálogo del tipo. La pantalla descarta ids que no existan.
create or replace function crm_giwa.cot_interpretar_pedir(texto text, tipo text) returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare lista text; p text;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if length(trim(coalesce(texto, ''))) < 40 then raise exception 'Escribí o pegá un poco más de texto.'; end if;
  select string_agg(id || ' | ' || coalesce(etapa, '') || ' | ' || coalesce(nombre, '') || ' | ' || coalesce(pregunta, ''), E'\n' order by orden) into lista
    from crm_giwa.catalogo_modulos where activo is not false and tipo_desarrollo_id = coalesce(nullif(tipo, ''), 'IA');
  if lista is null then raise exception 'No hay catálogo para ese tipo de desarrollo.'; end if;
  p := 'Sos el cotizador de GIWA. Del texto elegí SOLO módulos de este catálogo (id | etapa | nombre | pregunta):' || E'\n' || lista ||
       E'\n\nReglas: marcá sólo lo que el texto pide o da a entender con claridad; nada de infraestructura que no pida; varios roles = un solo portal con vistas; ' ||
       'lo avanzado que el texto no detalla (OCR, RAG) va con opcional=true; WhatsApp e Instagram sólo si el texto los menciona. ' ||
       'Listá los sistemas externos que nombra, con lo que dice de cada uno. wa_mensajes_mes: 0 si no lo dice.' || E'\n' ||
       'Devolvé JSON: {"titulo":"...","modulos":[{"id":"...","opcional":bool,"motivo":"..."}],"sistemas":[{"nombre":"...","comentario":"..."}],"wa_mensajes_mes":n,' ||
       '"propuesta":"texto corto para el cliente, lenguaje simple, sin tecnicismos, que destaque el mantenimiento mensual como lo que mantiene el sistema estable"}' ||
       E'\n\nTEXTO:\n' || left(texto, 30000);
  return crm_giwa._gemini_pedir(jsonb_build_array(jsonb_build_object('text', p)), false, true);
end $$;

-- Valor de mercado: busca en las webs de la fuente y propone. No guarda nada.
create or replace function crm_giwa.mercado_gemini_pedir(rol text, fuente text, urls text[] default '{}') returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  return crm_giwa._gemini_pedir(jsonb_build_array(jsonb_build_object('text',
    'Buscá el valor hora de mercado, en USD por hora, para este rol: ' || coalesce(rol, '') || '. Fuente de referencia: ' || coalesce(fuente, '') ||
    '. Webs a consultar: ' || array_to_string(coalesce(urls, '{}'), ', ') || '. Usá sólo lo que esas webs publican; no inventes valores. ' ||
    'Devolvé únicamente JSON: {"min":numero o null,"max":numero o null,"nota":"de dónde sale, en una línea"}')), true, false);
end $$;

-- Enlatados: ahora con el pedido común
create or replace function crm_giwa.enl_buscar(act text, ya text[] default '{}') returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare a text := trim(coalesce(act, ''));
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if length(a) < 3 then raise exception 'Falta la actividad del cliente.'; end if;
  return crm_giwa._gemini_pedir(jsonb_build_array(jsonb_build_object('text',
    'Buscá en la web software enlatado (SaaS) que usen en Argentina las empresas chicas de esta actividad: «' || a || '». ' ||
    'Interesan los que cubren la operación del rubro (agenda, visitas, clientes, documentos del rubro, facturación). ' ||
    case when coalesce(array_length(ya, 1), 0) > 0 then 'Ya tenemos: ' || array_to_string(ya, ', ') || '. Proponé otros. ' else '' end ||
    'Para cada uno: el plan más barato con su precio mensual publicado (si es anual, dividilo por 12), la moneda, cuántos usuarios incluye y la página donde figura el precio. ' ||
    'Si no publica precio, precio_mes = null. No inventes precios. Máximo 6. ' ||
    'Respondé SÓLO con JSON: {"opciones":[{"nombre":"producto y plan","cubre":"qué cubre, corto","precio_mes":numero o null,"moneda":"ARS" o "USD","usuarios":numero o null,"url":"...","nota":"aclaración corta"}]}')), true, false);
end $$;

drop function if exists crm_giwa.enl_buscar_resultado(bigint);

revoke all on function crm_giwa.factura_leer_pedir(text, text), crm_giwa.cot_interpretar_pedir(text, text), crm_giwa.mercado_gemini_pedir(text, text, text[]),
  crm_giwa.enl_buscar(text, text[]), crm_giwa.gemini_resultado(bigint) from public, anon;
grant execute on function crm_giwa.factura_leer_pedir(text, text), crm_giwa.cot_interpretar_pedir(text, text), crm_giwa.mercado_gemini_pedir(text, text, text[]),
  crm_giwa.enl_buscar(text, text[]), crm_giwa.gemini_resultado(bigint) to authenticated;
