import https from "node:https";
import fs from "node:fs";
import { GrandstreamClient } from "./grandstream.client";

const MAX_WAV_BYTES = 32 * 1024 * 1024;

export class GrandstreamRecapiClient {
  constructor(private readonly client: GrandstreamClient) {}

  async downloadWav(filename: string): Promise<Buffer> {
    if (!/^auto-[A-Za-z0-9_-]+\.wav$/i.test(filename)) {
      throw new Error("Invalid recording filename");
    }

    const { host, port } = this.client.getEndpoint();

    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Invalid Grandstream connection settings");
    }

    const cookie = await this.client.getSession();
    const body = Buffer.from(
      JSON.stringify({
        request: {
          action: "recapi",
          cookie,
          filedir: "monitor",
          filename,
        },
      }),
    );

    const caPath = process.env.GRANDSTREAM_CA_CERT_PATH?.trim();
    const verifyTls = process.env.GRANDSTREAM_TLS_VERIFY !== "false";
    const configuredTimeout = Number(
      process.env.GRANDSTREAM_REQUEST_TIMEOUT_MS ?? 30000,
    );
    const timeoutMs =
      Number.isFinite(configuredTimeout) && configuredTimeout > 0
        ? configuredTimeout
        : 30000;

    return new Promise<Buffer>((resolve, reject) => {
      const req = https.request(
        {
          hostname: host,
          port,
          path: "/api",
          method: "POST",
          timeout: timeoutMs,
          rejectUnauthorized: verifyTls,
          ...(verifyTls && caPath ? { ca: fs.readFileSync(caPath) } : {}),
          headers: {
            "Content-Type": "application/json;charset=UTF-8",
            "Content-Length": body.length,
            Accept: "audio/wav,application/octet-stream,*/*",
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let bytes = 0;
          res.on("data", (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > MAX_WAV_BYTES) {
              req.destroy(new Error("Recording exceeds 32 MB limit"));
              return;
            }

            chunks.push(chunk);
          });

          res.on("error", reject);
          res.on("end", () => {
            if ((res.statusCode ?? 500) !== 200) {
              reject(new Error(`Grandstream recapi HTTP ${res.statusCode}`));
              return;
            }

            const buffer = Buffer.concat(chunks);
            const isWave =
              buffer.length >= 12 &&
              buffer.toString("ascii", 0, 4) === "RIFF" &&
              buffer.toString("ascii", 8, 12) === "WAVE";
            if (!isWave) {
              reject(new Error("Grandstream recapi did not return a WAV file"));
              return;
            }
            resolve(buffer);
          });
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error("Grandstream recapi timeout"));
      });
      req.on("error", reject);
      req.end(body);
    });
  }
}
