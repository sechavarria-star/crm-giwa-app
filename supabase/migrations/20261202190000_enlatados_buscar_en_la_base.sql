-- Buscar enlatados desde la base (Vicky, 02/12/2026): Gemini con búsqueda de Google, llamado con pg_net.
-- La clave es la de Configuración (crm_giwa.secretos): se lee acá adentro y nunca va al navegador.
--   enl_buscar(act, ya)          pide la búsqueda; devuelve el número de pedido. Sólo el equipo.
--   enl_buscar_resultado(id)     {listo:false} mientras espera; después las opciones propuestas. No guarda nada:
--                                la persona elige en el Cotizador cuáles van a crm_giwa.enlatados.
set role crm_giwa_dev;

create or replace function crm_giwa.enl_buscar(act text, ya text[] default '{}') returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare k text; p text; a text := trim(coalesce(act, '')); rid bigint;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if length(a) < 3 then raise exception 'Falta la actividad del cliente.'; end if;
  select valor into k from crm_giwa.secretos where clave = 'gemini_api_key';
  if coalesce(k, '') = '' then raise exception 'Falta cargar la clave de Gemini (Configuración › Telegram).'; end if;
  p := 'Buscá en la web software enlatado (SaaS) que usen en Argentina las empresas chicas de esta actividad: «' || a || '». ' ||
       'Interesan los que cubren la operación del rubro (agenda, visitas, clientes, documentos del rubro, facturación). ' ||
       case when coalesce(array_length(ya, 1), 0) > 0 then 'Ya tenemos: ' || array_to_string(ya, ', ') || '. Proponé otros. ' else '' end ||
       'Para cada uno: el plan más barato con su precio mensual publicado (si es anual, dividilo por 12), la moneda, cuántos usuarios incluye y la página donde figura el precio. ' ||
       'Si no publica precio, precio_mes = null. No inventes precios. Máximo 6. ' ||
       'Respondé SÓLO con JSON: {"opciones":[{"nombre":"producto y plan","cubre":"qué cubre, corto","precio_mes":numero o null,"moneda":"ARS" o "USD","usuarios":numero o null,"url":"...","nota":"aclaración corta"}]}';
  select net.http_post(
    url := 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    body := jsonb_build_object('contents', jsonb_build_array(jsonb_build_object('parts', jsonb_build_array(jsonb_build_object('text', p)))),
                               'tools', jsonb_build_array(jsonb_build_object('google_search', '{}'::jsonb)),
                               'generationConfig', jsonb_build_object('temperature', 0.2)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-goog-api-key', k),
    timeout_milliseconds := 90000) into rid;
  return rid;
end $$;

create or replace function crm_giwa.enl_buscar_resultado(rid bigint) returns jsonb
language plpgsql stable security definer set search_path = crm_giwa, public as $$
declare r record; t text; m text; j jsonb;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('listo', false); end if;
  if coalesce(r.timed_out, false) or r.status_code is distinct from 200 then
    return jsonb_build_object('listo', true, 'ok', false, 'msg',
      case when r.timed_out then 'Gemini tardó demasiado: probá de nuevo.' else 'Gemini respondió ' || coalesce(r.status_code::text, coalesce(r.error_msg, 'sin respuesta')) end);
  end if;
  select string_agg(x ->> 'text', '') into t from jsonb_array_elements(coalesce(r.content::jsonb -> 'candidates' -> 0 -> 'content' -> 'parts', '[]')) x;
  m := substring(coalesce(t, '') from '\{.*\}');
  begin j := m::jsonb; exception when others then j := null; end;
  if j is null then return jsonb_build_object('listo', true, 'ok', false, 'msg', 'Gemini no devolvió opciones.'); end if;
  return jsonb_build_object('listo', true, 'ok', true, 'opciones', coalesce(j -> 'opciones', '[]'));
end $$;

revoke all on function crm_giwa.enl_buscar(text, text[]), crm_giwa.enl_buscar_resultado(bigint) from public, anon;
grant execute on function crm_giwa.enl_buscar(text, text[]), crm_giwa.enl_buscar_resultado(bigint) to authenticated;
