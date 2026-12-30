// ============================================================
// Lo que se habla con ARCA: WSAA (el permiso de 12 horas) y WSFEv1 (Factura, Nota de crédito y Nota de débito C).
// Sin dependencias de Deno ni de Supabase: index.ts le pasa la base y la firma, y así se prueba solo.
// ============================================================
export type Fila = Record<string, any>;
export type Permiso = { token: string; sign: string; vence: string };
export type Base = {
  rpc: (fn: string, args: Fila) => Promise<any>;
  permiso: (cuit: string, entorno: string) => Promise<Permiso | null>;
  guardarPermiso: (cuit: string, entorno: string, p: Permiso) => Promise<void>;
};
export type Firmar = (texto: string, cuit: string, entorno: string) => string;   // CMS en base64

export class ErrorArca extends Error {}          // ARCA contestó que no: seguro que no se emitió
export class SinRespuesta extends Error {}       // no se sabe qué pasó: hay que consultar

const URLS: Fila = {
  homo: { wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms", wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx" },
  prod: { wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms", wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx" },
};
const NS = "http://ar.gov.afip.dif.FEV1/";
export const TIPO: Record<string, number> = { FC: 11, ND: 12, NC: 13 };

const abrir = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
export const leer = (xml: string, tag: string) => new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(xml)?.[1] ?? "";
const todos = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const mensajes = (xml: string, tag: string) => todos(xml, tag).map((e) => ({ codigo: Number(leer(e, "Code")), msg: abrir(leer(e, "Msg")).trim() }));
const f8 = (iso: string) => iso.replaceAll("-", "");
const iso = (f: string) => /^\d{8}$/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6)}` : null;

async function soap(url: string, accion: string, cuerpo: string, seg: number) {
  try {
    const r = await fetch(url, {
      method: "POST", signal: AbortSignal.timeout(seg * 1000), body: cuerpo,
      headers: { "Content-Type": "text/xml; charset=utf-8", "SOAPAction": `"${accion}"` },
    });
    return await r.text();
  } catch (e) {
    throw new SinRespuesta("ARCA no respondió. " + ((e as Error).message ?? ""));
  }
}

async function permiso(db: Base, firmar: Firmar, cuit: string, entorno: string): Promise<Permiso> {
  const p = await db.permiso(cuit, entorno);
  if (p && new Date(p.vence).getTime() > Date.now() + 5 * 60e3) return p;
  const h = (min: number) => new Date(Date.now() + min * 60e3).toISOString();
  const tra = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(Date.now() / 1000)}</uniqueId>` +
    `<generationTime>${h(-10)}</generationTime><expirationTime>${h(10)}</expirationTime></header><service>wsfe</service></loginTicketRequest>`;
  const x = await soap(URLS[entorno].wsaa, "",
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:w="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Body><w:loginCms><w:in0>${firmar(tra, cuit, entorno)}</w:in0></w:loginCms></soapenv:Body></soapenv:Envelope>`, 25);
  const ta = abrir(leer(x, "loginCmsReturn"));
  if (!ta) throw new ErrorArca("ARCA no dio el permiso para facturar: " + (abrir(leer(x, "faultstring")) || "sin detalle"));
  const n = { token: leer(ta, "token"), sign: leer(ta, "sign"), vence: leer(ta, "expirationTime") };
  await db.guardarPermiso(cuit, entorno, n);
  return n;
}

async function wsfe(entorno: string, p: Permiso, cuit: string, metodo: string, cuerpo: string) {
  const x = await soap(URLS[entorno].wsfe, NS + metodo,
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}"><soapenv:Body><ar:${metodo}>` +
    `<ar:Auth><ar:Token>${p.token}</ar:Token><ar:Sign>${p.sign}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>${cuerpo}</ar:${metodo}></soapenv:Body></soapenv:Envelope>`, 40);
  const r = leer(x, metodo + "Result");
  if (!r) throw new SinRespuesta("ARCA contestó algo que no se entiende.");
  return r;
}

export function pedido(f: Fila, asoc: Fila | null) {
  const t = Number(f.total).toFixed(2), c = (k: string, v: unknown) => `<ar:${k}>${v}</ar:${k}>`;
  return `<ar:FeCAEReq><ar:FeCabReq>${c("CantReg", 1)}${c("PtoVta", f.punto_venta)}${c("CbteTipo", TIPO[f.tipo])}</ar:FeCabReq><ar:FeDetReq><ar:FECAEDetRequest>` +
    c("Concepto", 2) + c("DocTipo", 80) + c("DocNro", f.receptor.cuit) + c("CbteDesde", f.numero) + c("CbteHasta", f.numero) + c("CbteFch", f8(f.fecha)) +
    c("ImpTotal", t) + c("ImpTotConc", 0) + c("ImpNeto", t) + c("ImpOpEx", 0) + c("ImpTrib", 0) + c("ImpIVA", 0) +
    c("FchServDesde", f8(f.desde)) + c("FchServHasta", f8(f.hasta)) + c("FchVtoPago", f8(f.vto)) + c("MonId", "PES") + c("MonCotiz", 1) +
    c("CondicionIVAReceptorId", f.receptor.iva_id) +
    (asoc ? `<ar:CbtesAsoc><ar:CbteAsoc>${c("Tipo", TIPO[asoc.tipo])}${c("PtoVta", asoc.punto_venta)}${c("Nro", asoc.numero)}${c("Cuit", asoc.emisor.cuit)}${c("CbteFch", f8(asoc.fecha))}</ar:CbteAsoc></ar:CbtesAsoc>` : "") +
    `</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>`;
}

// ¿Existe en ARCA un comprobante con ese número? null = no existe
async function consultar(f: Fila, p: Permiso) {
  const x = await wsfe(f.entorno, p, f.emisor.cuit, "FECompConsultar",
    `<ar:FeCompConsReq><ar:CbteTipo>${TIPO[f.tipo]}</ar:CbteTipo><ar:CbteNro>${f.numero}</ar:CbteNro><ar:PtoVta>${f.punto_venta}</ar:PtoVta></ar:FeCompConsReq>`);
  const cae = leer(x, "CodAutorizacion");
  if (cae) {
    return { cae, cae_vto: iso(leer(x, "FchVto")),
      esMio: leer(x, "DocNro") === f.receptor.cuit && Number(leer(x, "ImpTotal")) === Number(f.total) && leer(x, "CbteFch") === f8(f.fecha) };
  }
  const e = mensajes(x, "Err");
  if (e.some((y) => y.codigo === 602)) return null;
  throw new SinRespuesta(e.map((y) => y.msg).join(" · ") || "ARCA no contestó la consulta.");
}

async function solicitar(f: Fila, asoc: Fila | null, p: Permiso) {
  const x = await wsfe(f.entorno, p, f.emisor.cuit, "FECAESolicitar", pedido(f, asoc));
  const obs = mensajes(x, "Obs"), errs = mensajes(x, "Err"), txt = [...errs, ...obs].map((y) => `${y.msg} (${y.codigo})`).join(" · ");
  const cae = leer(x, "CAE");
  if (leer(leer(x, "FECAEDetResponse"), "Resultado") === "A" && cae) return { estado: "emitida", cae, cae_vto: iso(leer(x, "CAEFchVto")), obs: txt || null };
  if (errs.some((y) => y.codigo >= 500 && y.codigo < 600)) throw new SinRespuesta(txt);   // falla interna de ARCA: puede haberse emitido
  if (!txt && leer(x, "Resultado") !== "R") throw new SinRespuesta("ARCA contestó algo que no se entiende.");
  throw new ErrorArca(txt || "ARCA rechazó el comprobante sin decir por qué.");
}

// Emite, o termina de resolver, un comprobante. Se puede llamar las veces que haga falta con el mismo id.
export async function emitir(db: Base, firmar: Firmar, datos: Fila, mail: string): Promise<Fila> {
  let f = await db.rpc("arca_reservar", { p: datos, quien: mail });
  if (f.estado !== "emitida") {
    let pedidoEnviado = f.numero != null;       // de acá en más, un corte es una duda y no un error
    const anotar = (p: Fila) => db.rpc("arca_resultado", { fid: f.id, p });
    try {
      const p = await permiso(db, firmar, f.emisor.cuit, f.entorno);
      const asoc = f.asociada ? await db.rpc("arca_asociada", { fid: f.id }) : null;
      let r: Fila | null = null;
      if (f.numero != null) {
        const c = await consultar(f, p);
        if (c && !c.esMio) throw new ErrorArca("Ese número lo usó otro comprobante. No se emitió: volvé a emitir.");
        if (c) r = { estado: "emitida", cae: c.cae, cae_vto: c.cae_vto };
      } else {
        const u = await wsfe(f.entorno, p, f.emisor.cuit, "FECompUltimoAutorizado", `<ar:PtoVta>${f.punto_venta}</ar:PtoVta><ar:CbteTipo>${TIPO[f.tipo]}</ar:CbteTipo>`);
        const e = mensajes(u, "Err"); if (e.length) throw new ErrorArca(e.map((y) => `${y.msg} (${y.codigo})`).join(" · "));
        const n = leer(u, "CbteNro"); if (!/^\d+$/.test(n)) throw new ErrorArca("ARCA no informó el último número.");
        f.numero = Number(n) + 1;
        await db.rpc("arca_numerar", { fid: f.id, nro: f.numero });
      }
      if (!r) {
        pedidoEnviado = true;
        try { r = await solicitar(f, asoc, p); }
        catch (e) {
          if (!(e instanceof SinRespuesta)) throw e;
          const c = await consultar(f, p);      // se cortó: se pregunta una vez en el momento
          if (!c?.esMio) throw e;
          r = { estado: "emitida", cae: c.cae, cae_vto: c.cae_vto };
        }
      }
      f = await anotar(r);
    } catch (e) {
      const duda = pedidoEnviado && !(e instanceof ErrorArca);
      f = await anotar({ estado: duda ? "duda" : "error", error: (e as Error).message });
    }
  }
  if (f.estado === "emitida" && !f.registrada) {
    try { f = await db.rpc("arca_registrar", { fid: f.id }); }
    catch (e) { f.aviso = (e as Error).message; }   // el CAE ya está guardado: se reintenta sola la carga
  }
  return f;
}
