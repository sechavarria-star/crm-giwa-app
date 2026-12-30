// ============================================================
// Edge Function: arca-facturar (30/12/2026)
// Emite en ARCA la Factura C, la Nota de crédito C y la Nota de débito C que se arman en Administración › Facturar desde ARCA.
//
// La clave y el certificado viven sólo acá, como secretos de Supabase, uno por quien factura:
//   ARCA_CERT_PROD_<cuit> · ARCA_KEY_PROD_<cuit>   (y _HOMO_ para el ambiente de prueba). El texto completo del .crt y del .key.
// Quién factura, con qué punto de venta y si es prueba o real: crm_giwa.arca_emisores.
//
// Pedido: POST {id, tipo: 'FC'|'NC'|'ND', …} con la sesión de alguien del equipo → la fila de crm_giwa.facturas.
// El id lo crea la pantalla: el mismo pedido dos veces devuelve el mismo comprobante. Si ARCA no contestó queda en 'duda'
// y al repetirlo primero se consulta. verify_jwt apagado a propósito: el preflight CORS no trae token; se valida adentro.
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import forge from "npm:node-forge@1.7.0";
import { type Base, emitir, type Fila } from "./arca.ts";
import { firmador } from "./firma.ts";

const ORIGENES = ["https://crm.giwa-ia.com", "http://localhost:5173"];
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "crm_giwa" },
});

class ErrorPedido extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}
function cors(origen: string | null) {
  return {
    "Access-Control-Allow-Origin": origen && ORIGENES.includes(origen) ? origen : ORIGENES[0],
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
async function delEquipo(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new ErrorPedido("Falta la sesión.", 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user?.email) throw new ErrorPedido("La sesión venció. Volvé a entrar.", 401);
  const mail = data.user.email.toLowerCase();
  const { data: u } = await admin.from("usuarios").select("mail").eq("mail", mail).eq("es_giwa", true).eq("activo", true).maybeSingle();
  if (!u) throw new ErrorPedido("Sólo el equipo de GIWA puede facturar.", 403);
  return u.mail as string;
}

const base: Base = {
  async rpc(fn: string, args: Fila) {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error.code === "P0001" ? new ErrorPedido(error.message) : new Error(`${fn}: ${error.message}`);   // P0001: un aviso nuestro
    return data;
  },
  async permiso(cuit, entorno) {
    const { data } = await admin.from("arca_tickets").select("token, sign, vence").eq("cuit", cuit).eq("entorno", entorno).maybeSingle();
    return data;
  },
  async guardarPermiso(cuit, entorno, p) {
    const { error } = await admin.from("arca_tickets").upsert({ cuit, entorno, ...p });
    if (error) console.error(error);
  },
};
const firmar = firmador(forge, (n) => Deno.env.get(n));

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const json = (cuerpo: unknown, status = 200) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    if (req.method !== "POST") throw new ErrorPedido("Método no permitido.", 405);
    const mail = await delEquipo(req);
    return json(await emitir(base, firmar, await req.json().catch(() => ({})), mail));
  } catch (e) {
    if (e instanceof ErrorPedido) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Error interno. Revisá los logs de la función." }, 500);
  }
});
