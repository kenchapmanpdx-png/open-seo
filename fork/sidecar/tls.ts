import { connect, type PeerCertificate } from "node:tls";
import type {
  TlsRequest,
  TlsResponse,
} from "../../src/server/features/handbook/contracts/sidecar";

const TLS_TIMEOUT_MS = 10_000;

/**
 * WO-B28-004 (ADR-042): read the certificate one host serves on 443. The
 * handshake does not verify the chain, so an expired or wrong-name
 * certificate is still read; the app judges the facts.
 */
export function readCertificate(req: TlsRequest): Promise<TlsResponse> {
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: req.host,
      port: 443,
      servername: req.host,
      rejectUnauthorized: false,
      timeout: TLS_TIMEOUT_MS,
    });
    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.once("timeout", () => fail(new Error("tls timeout")));
    socket.once("error", fail);
    socket.once("secureConnect", () => {
      const cert: PeerCertificate = socket.getPeerCertificate();
      const protocol = socket.getProtocol();
      socket.end();
      if (!cert.valid_to) return reject(new Error("no certificate"));
      resolve({
        validTo: new Date(cert.valid_to).toISOString(),
        subject: typeof cert.subject?.CN === "string" ? cert.subject.CN : null,
        altNames: (cert.subjectaltname ?? "")
          .split(/,\s*/)
          .filter((n) => n.startsWith("DNS:"))
          .map((n) => n.slice(4)),
        protocol: protocol ?? null,
      });
    });
  });
}
