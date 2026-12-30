// La firma que pide WSAA: el pedido adentro de un CMS (PKCS#7), firmado con el certificado de quien factura
import { ErrorArca, type Firmar } from "./arca.ts";

export function firmador(forge: any, secreto: (nombre: string) => string | undefined): Firmar {
  return (texto, cuit, entorno) => {
    const cert = secreto(`ARCA_CERT_${entorno.toUpperCase()}_${cuit}`), key = secreto(`ARCA_KEY_${entorno.toUpperCase()}_${cuit}`);
    if (!cert || !key) throw new ErrorArca("Falta cargar en Supabase el certificado o la clave de quien factura.");
    const c = forge.pki.certificateFromPem(cert), p = forge.pkcs7.createSignedData();
    p.content = forge.util.createBuffer(texto, "utf8");
    p.addCertificate(c);
    p.addSigner({
      key: forge.pki.privateKeyFromPem(key), certificate: c, digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() }],
    });
    p.sign();
    return forge.util.encode64(forge.asn1.toDer(p.toAsn1()).getBytes());
  };
}
