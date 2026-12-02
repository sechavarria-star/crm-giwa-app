// Busca enlatados (SaaS) de una actividad en Argentina con Gemini y la búsqueda de Google (02/12/2026).
// Sólo propone: el Cotizador muestra las opciones y la persona elige cuáles se guardan en crm_giwa.enlatados.
// La clave de Gemini es la que carga Victoria en Configuración (crm_giwa.secretos), leída con service_role
// (crm_giwa._clave_gemini); si no está, el secreto GEMINI_API_KEY. Nunca va al navegador.
// Sólo para el equipo: se pregunta a crm_giwa.es_equipo() con la sesión de quien llama.
const ORIGENES = ['https://crm.giwa-ia.com', 'http://localhost:5173'];
const cors = (o: string | null) => ({
  'Access-Control-Allow-Origin': o && ORIGENES.includes(o) ? o : ORIGENES[0],
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
});
async function claveGemini() {
  const sr = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/_clave_gemini', {
    method: 'POST', body: '{}',
    headers: { Authorization: 'Bearer ' + sr, apikey: sr, 'Content-Type': 'application/json', 'Content-Profile': 'crm_giwa', 'Accept-Profile': 'crm_giwa' },
  }).catch(() => null);
  const k = r && r.ok ? await r.json() : '';
  return (typeof k === 'string' && k) || Deno.env.get('GEMINI_API_KEY') || '';
}
const num = (x: unknown) => (x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Number(x));
const txt = (x: unknown) => (x === null || x === undefined ? '' : String(x).trim());

Deno.serve(async (req: Request) => {
  const H = { ...cors(req.headers.get('Origin')), 'Content-Type': 'application/json' };
  const res = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: H });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: H });
  try {
    const key = await claveGemini();
    if (!key) return res({ ok: false, msg: 'Falta cargar la clave de Gemini (Configuración › Telegram).' });
    const eq = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/es_equipo', {
      method: 'POST', body: '{}',
      headers: { Authorization: req.headers.get('Authorization') || '', apikey: Deno.env.get('SUPABASE_ANON_KEY') || '',
        'Content-Type': 'application/json', 'Content-Profile': 'crm_giwa', 'Accept-Profile': 'crm_giwa' },
    });
    if (!eq.ok || (await eq.text()).trim() !== 'true') return res({ ok: false, msg: 'Sin acceso.' }, 403);

    const { actividad, ya } = await req.json();
    const act = txt(actividad);
    if (act.length < 3) return res({ ok: false, msg: 'Falta la actividad del cliente.' });
    const tenemos = (Array.isArray(ya) ? ya : []).map(txt).filter(Boolean);
    const prompt = 'Buscá en la web software enlatado (SaaS) que usen en Argentina las empresas chicas de esta actividad: «' + act + '». ' +
      'Interesan los que cubren la operación del rubro (agenda, visitas, clientes, documentos del rubro, facturación). ' +
      (tenemos.length ? 'Ya tenemos: ' + tenemos.join(', ') + '. Proponé otros. ' : '') +
      'Para cada uno: el plan más barato con su precio mensual publicado (si es anual, dividilo por 12), la moneda, cuántos usuarios incluye y la página donde figura el precio. ' +
      'Si no publica precio, precio_mes = null. No inventes precios. Máximo 6.\n' +
      'Respondé SÓLO con JSON: {"opciones":[{"nombre":"producto y plan","cubre":"qué cubre, corto","precio_mes":numero o null,"moneda":"ARS" o "USD","usuarios":numero o null,"url":"...","nota":"aclaración corta"}]}';
    const g = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2 } }),
    });
    if (!g.ok) return res({ ok: false, msg: 'Gemini respondió ' + g.status });
    const j = await g.json();
    const t = (j?.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || '').join('');
    const m = t.match(/\{[\s\S]*\}/);
    if (!m) return res({ ok: false, msg: 'Gemini no devolvió opciones.' });
    const opciones = (JSON.parse(m[0]).opciones || []).filter((o: { nombre?: string }) => o && o.nombre).slice(0, 6).map((o: Record<string, unknown>) => ({
      nombre: txt(o.nombre), cubre: txt(o.cubre), precio_mes: num(o.precio_mes), moneda: o.moneda === 'USD' ? 'USD' : 'ARS',
      usuarios: num(o.usuarios), url: txt(o.url), nota: txt(o.nota),
    }));
    return res({ ok: true, actividad: act, opciones });
  } catch (e) { return res({ ok: false, msg: String((e as Error).message || e) }, 500); }
});
