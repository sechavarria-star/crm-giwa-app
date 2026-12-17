-- Leer una factura esperaba hasta 120 segundos cuando Gemini no contestaba (15/12/2026).
-- Los pedidos con archivo adjunto cortan a los 30 segundos. Si el modelo principal está saturado (503), el reintento
-- (js/cobro.js) va al de respaldo: cot_config «gemini_modelo_respaldo». El resto de los pedidos sigue igual.
set role crm_giwa_dev;
begin;
insert into crm_giwa.cot_config (clave, valor, aclaracion) values ('gemini_modelo_respaldo', 'gemini-3.1-flash-lite', 'Modelo de Gemini que lee las facturas cuando el principal está saturado')
on conflict (clave) do nothing;
drop function crm_giwa._gemini_pedir(jsonb, boolean, boolean);
create or replace function crm_giwa._gemini_pedir(partes jsonb, buscar boolean default false, es_json boolean default false, respaldo boolean default false) returns bigint
language plpgsql volatile security definer set search_path = crm_giwa, public as $$
declare k text; m text; cfg jsonb; rid bigint;
begin
  select valor into k from crm_giwa.secretos where clave = 'gemini_api_key';
  if coalesce(k, '') = '' then raise exception 'Falta cargar la clave de Gemini (Configuración › Integraciones).'; end if;
  m := coalesce(nullif(trim((select valor from crm_giwa.cot_config where clave = case when respaldo then 'gemini_modelo_respaldo' else 'gemini_modelo' end)), ''), 'gemini-3.5-flash-lite');
  cfg := jsonb_build_object('temperature', 0.2) || case when es_json then jsonb_build_object('responseMimeType', 'application/json') else '{}'::jsonb end;
  select net.http_post(
    url := 'https://generativelanguage.googleapis.com/v1beta/models/' || m || ':generateContent',
    body := jsonb_build_object('contents', jsonb_build_array(jsonb_build_object('parts', partes)), 'generationConfig', cfg) ||
            case when buscar then jsonb_build_object('tools', jsonb_build_array(jsonb_build_object('google_search', '{}'::jsonb))) else '{}'::jsonb end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-goog-api-key', k),
    timeout_milliseconds := case when partes -> 0 ? 'inline_data' then 30000 else 120000 end) into rid;
  return rid;
end $$;
revoke all on function crm_giwa._gemini_pedir(jsonb, boolean, boolean, boolean) from public, anon, authenticated;
-- factura_leer_pedir: el mismo texto de siempre, con el parámetro «respaldo»
do $m$
declare d text := pg_get_functiondef('crm_giwa.factura_leer_pedir(text,text)'::regprocedure);
begin
  d := replace(d, '(b64 text, mime text)', '(b64 text, mime text, respaldo boolean DEFAULT false)');
  d := replace(d, $q$jsonb_build_object('text', p)), false, true);$q$, $q$jsonb_build_object('text', p)), false, true, respaldo);$q$);
  if position('true, respaldo)' in d) = 0 then raise exception 'factura_leer_pedir cambió: revisar el reemplazo'; end if;
  drop function crm_giwa.factura_leer_pedir(text, text);
  execute d;
end $m$;
revoke all on function crm_giwa.factura_leer_pedir(text, text, boolean) from public, anon;
grant execute on function crm_giwa.factura_leer_pedir(text, text, boolean) to authenticated, service_role;
grant execute on function crm_giwa._gemini_pedir(jsonb, boolean, boolean, boolean) to service_role;
commit;
