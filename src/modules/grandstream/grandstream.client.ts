import https from "node:https";
import fs from "node:fs";
import { createHash } from "node:crypto";

interface GrandstreamResponse<T> {
  status: number;
  response?: T;
  remain_num?: number;
  remain_time?: number;
}

export interface GrandstreamCdrRecord {
  AcctId?: string;
  cdr?: string;
  session?: string;
  uniqueid?: string;
  src?: string;
  dst?: string;
  start?: string;
  answer?: string;
  end?: string;
  duration?: string;
  billsec?: string;
  disposition?: string;
  main_cdr?: GrandstreamCdrRecord;
  [key: string]: unknown;
}

interface ChallengeResponse {
  challenge: string;
}
interface LoginResponse {
  cookie: string;
}
interface GrandstreamSession {
  cookie: string;
  expiresAt: number;
}
export interface GrandstreamExtension {
  extension: string;
  fullname?: string;
  account_type?: string;
  status?: string;
  addr?: string;
}
interface ExtensionsResponse {
  account: GrandstreamExtension[];
  total_item?: number;
  total_page?: number;
}
export interface ExtensionsResult {
  extensions: GrandstreamExtension[];
  total: number;
}
export type DialExtensionResult = {
  caller: string;
  callee: string;
  accepted: boolean;
  needApply: string | null;
};
export interface GrandstreamBridgedChannel {
  channel1: string;
  channel2: string;
  uniqueid1: string;
  uniqueid2: string;
  callerid1?: string;
  callerid2?: string;
  bridge_time?: string;
}
export interface GrandstreamUnbridgedChannel {
  channel?: string;
  uniqueid?: string;
  linkedid?: string;
  callernum?: string;
  connectednum?: string;
  state?: string;
}
interface ChannelList<T> {
  channel?: T[];
  total_item?: number;
  total_page?: number;
}

export class GrandstreamClient {
  private readonly host: string;
  private readonly port: number;
  private readonly username: string;
  private readonly password: string;
  private session: GrandstreamSession | null = null;
  private loginPromise: Promise<string> | null = null;

  constructor(config?: {
    host: string;
    port: number;
    username: string;
    password: string;
  }) {
    this.host = config?.host ?? process.env.GRANDSTREAM_HOST ?? "";
    this.port = config?.port ?? Number(process.env.GRANDSTREAM_PORT ?? 18089);
    this.username =
      config?.username ?? process.env.GRANDSTREAM_API_USERNAME ?? "";
    this.password =
      config?.password ?? process.env.GRANDSTREAM_API_PASSWORD ?? "";
    if (
      !this.host ||
      !this.username ||
      !this.password ||
      (!config && process.env.GRANDSTREAM_PROTOCOL !== "https")
    ) {
      throw new Error("Invalid Grandstream configuration.");
    }
  }

  getEndpoint(): Readonly<{ host: string; port: number }> {
    return { host: this.host, port: this.port };
  }

  private async request<T>(
    action: string,
    fields: Record<string, unknown> = {},
  ): Promise<GrandstreamResponse<T>> {
    const startedAt = Date.now();
    const timeoutMs = Number(
      process.env.GRANDSTREAM_REQUEST_TIMEOUT_MS ?? 30000,
    );
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
      throw new Error("Invalid Grandstream request timeout");
    }

    console.log("[Grandstream API] Request started", { action, timeoutMs });
    const body = JSON.stringify({
      request: {
        action,
        ...fields,
      },
    });

    const caPath = process.env.GRANDSTREAM_CA_CERT_PATH;
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: this.host,
          port: this.port,
          path: "/api",
          method: "POST",
          timeout: timeoutMs,
          headers: {
            "Content-Type": "application/json;charset=UTF-8",
            "Content-Length": Buffer.byteLength(body),
          },
          rejectUnauthorized: process.env.GRANDSTREAM_TLS_VERIFY !== "false",
          ...(caPath ? { ca: fs.readFileSync(caPath) } : {}),
        },
        (res) => {
          let raw = "";
          console.log("[Grandstream API] Headers received", {
            action,
            statusCode: res.statusCode,
            elapsedMs: Date.now() - startedAt,
          });

          res.setEncoding("utf8");
          res.on("data", (chunk: string) => {
            raw += chunk;
          });

          res.on("error", reject);
          res.on("end", () => {
            console.log("[Grandstream API] Response completed", {
              action,
              statusCode: res.statusCode,
              elapsedMs: Date.now() - startedAt,
              responseBytes: Buffer.byteLength(raw),
            });

            try {
              if ((res.statusCode ?? 500) >= 400) {
                throw new Error(`Grandstream HTTP ${res.statusCode}`);
              }

              const result = JSON.parse(raw) as GrandstreamResponse<T> & {
                cdr_root?: unknown;
              };
              const isValidCdrResponse =
                action === "cdrapi" &&
                result.status === undefined &&
                Array.isArray(result.cdr_root);
              if (result.status !== 0 && !isValidCdrResponse) {
                throw new Error(
                  `Grandstream API status ${String(result.status)}`,
                );
              }

              resolve(result);
            } catch (error) {
              reject(error);
            }
          });
        },
      );

      req.on("timeout", () => {
        const elapsedMs = Date.now() - startedAt;
        console.error("[Grandstream API] Timeout", {
          action,
          elapsedMs,
          timeoutMs,
        });
        req.destroy(
          new Error(
            `Grandstream ${action} request timed out ` + `after ${elapsedMs}ms`,
          ),
        );
      });

      req.on("error", (error) => {
        console.error("[Grandstream API] Request failed", {
          action,
          elapsedMs: Date.now() - startedAt,
          message: error.message,
        });

        reject(error);
      });

      req.end(body);
    });
  }

  async getChallenge(): Promise<string> {
    const { response } = await this.request<ChallengeResponse>("challenge", {
      user: this.username,
      version: "1.0",
    });
    if (!response?.challenge)
      throw new Error("Grandstream challenge is missing.");
    return response.challenge;
  }

  async login(): Promise<string> {
    const challenge = await this.getChallenge();
    const token = createHash("md5")
      .update(challenge + this.password)
      .digest("hex");
    const { response } = await this.request<LoginResponse>("login", {
      user: this.username,
      token,
    });
    if (!response?.cookie)
      throw new Error("Grandstream session cookie is missing.");
    this.session = {
      cookie: response.cookie,
      expiresAt: Date.now() + 9 * 60 * 1000,
    };
    return response.cookie;
  }

  async getSession(): Promise<string> {
    if (this.session && Date.now() < this.session.expiresAt)
      return this.session.cookie;
    if (!this.loginPromise) {
      this.loginPromise = this.login().finally(() => {
        this.loginPromise = null;
      });
    }
    return this.loginPromise;
  }

  async authenticatedRequest<T>(
    action: string,
    fields: Record<string, unknown> = {},
  ): Promise<GrandstreamResponse<T>> {
    const cookie = await this.getSession();
    return this.request<T>(action, { ...fields, cookie });
  }

  async getExtensions(): Promise<ExtensionsResult> {
    const { response } = await this.authenticatedRequest<ExtensionsResponse>(
      "listAccount",
      {
        options: "extension,account_type,fullname,status,addr",
        sidx: "extension",
        sord: "asc",
      },
    );
    if (!Array.isArray(response?.account))
      throw new Error("Invalid Grandstream extensions response.");
    return {
      extensions: response.account,
      total: response.total_item ?? response.account.length,
    };
  }

  async getBridgedChannels(): Promise<GrandstreamBridgedChannel[]> {
    const { response } = await this.authenticatedRequest<
      ChannelList<GrandstreamBridgedChannel>
    >("listBridgedChannels");
    if (!Array.isArray(response?.channel))
      throw new Error("Invalid bridged channels response.");
    if ((response.total_page ?? 1) > 1)
      throw new Error(
        "Bridged channels response is paginated; full snapshot unavailable.",
      );
    return response.channel;
  }

  async getUnbridgedChannels(): Promise<GrandstreamUnbridgedChannel[]> {
    const { response } = await this.authenticatedRequest<
      ChannelList<GrandstreamUnbridgedChannel>
    >("listUnBridgedChannels");
    if (!Array.isArray(response?.channel))
      throw new Error("Invalid unbridged channels response.");
    if ((response.total_page ?? 1) > 1)
      throw new Error(
        "Unbridged channels response is paginated; full snapshot unavailable.",
      );
    return response.channel;
  }

  async dialExtension(
    caller: string,
    callee: string,
  ): Promise<DialExtensionResult> {
    const result = await this.authenticatedRequest<{ need_apply?: string }>(
      "dialExtension",
      { caller, callee },
    );
    return {
      caller,
      callee,
      accepted: result.status === 0,
      needApply: result.response?.need_apply ?? null,
    };
  }

  async getCdrRecords(
    options: {
      startTime?: string;
      endTime?: string;
      offset?: number;
      numRecords?: number;
    } = {},
  ): Promise<GrandstreamCdrRecord[]> {
    const pageSize = options.numRecords ?? 100;
    const offset = options.offset ?? 0;
    if (!options.startTime || !options.endTime) {
      throw new Error("Grandstream CDR requires startTime and endTime");
    }

    if (
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new Error("Invalid Grandstream CDR pagination");
    }

    const fields: Record<string, unknown> = {
      format: "json",
      startTime: options.startTime,
      endTime: options.endTime,
      offset,
      numRecords: pageSize,
    };

    const result = await this.authenticatedRequest<{
      cdr_root?: GrandstreamCdrRecord[];
    }>("cdrapi", fields);
    const response = result as typeof result & {
      cdr_root?: GrandstreamCdrRecord[];
    };
    const records = Array.isArray(result.response?.cdr_root)
      ? result.response.cdr_root
      : response.cdr_root;

    if (process.env.GRANDSTREAM_RECORDING_DEBUG === "true") {
      const first = records[0];
      if (first) {
        const main = first.main_cdr;
        console.log("[Grandstream Recording Discovery]", {
          cdrId: first.cdr ?? null,
          uniqueid: main?.uniqueid ?? first.uniqueid ?? null,
          rootFields: Object.keys(first),
          mainFields: main ? Object.keys(main) : [],
          recordingRelatedFields: Object.keys(first).filter((key) =>
            /record|audio|file|media/i.test(key),
          ),
          mainRecordingRelatedFields: main
            ? Object.keys(main).filter((key) =>
                /record|audio|file|media/i.test(key),
              )
            : [],
        });

        for (const record of records.slice(0, 10)) {
          const main = record.main_cdr ?? record;

          console.log(
            "[Grandstream Recording Values]",
            JSON.stringify({
              cdrId: record.cdr ?? null,
              uniqueid: main.uniqueid ?? null,
              recordfiles: main.recordfiles ?? null,
              recordfiles_desc: main.recordfiles_desc ?? null,
              subRecordings: Object.keys(record)
                .filter((key) => /^sub_cdr_\d+$/.test(key))
                .map((key) => {
                  const sub = record[key] as GrandstreamCdrRecord;

                  return {
                    leg: key,
                    uniqueid: sub?.uniqueid ?? null,
                    recordfiles: sub?.recordfiles ?? null,
                    recordfiles_desc: sub?.recordfiles_desc ?? null,
                  };
                }),
            }),
          );
        }
      }
    }

    if (!Array.isArray(records)) {
      throw new Error(
        "Grandstream cdrapi response does not contain a valid cdr_root array",
      );
    }

    console.log("[Grandstream CDR] API response", {
      requestedStart: options.startTime,
      requestedEnd: options.endTime,
      requestedOffset: offset,
      requestedLimit: pageSize,
      returned: records.length,
      firstCdr: records[0]?.cdr ?? null,
      lastCdr: records[records.length - 1]?.cdr ?? null,
    });

    return records;
  }

  async getCdrRecordsOldest(
    options: {
      startTime?: string;
      endTime?: string;
      offset?: number;
      numRecords?: number;
    } = {},
  ): Promise<GrandstreamCdrRecord[]> {
    const pageSize = options.numRecords ?? 100;
    const offset = options.offset ?? 0;

    if (!options.startTime || !options.endTime) {
      throw new Error("Grandstream CDR requires startTime and endTime");
    }

    if (
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new Error("Invalid Grandstream CDR pagination");
    }

    const fields: Record<string, unknown> = {
      format: "json",
      startTime: options.startTime,
      endTime: options.endTime,
      offset,
      numRecords: pageSize,
    };

    const result = await this.authenticatedRequest<{
      cdr_root?: GrandstreamCdrRecord[];
    }>("cdrapi", fields);
    const records = result.response?.cdr_root;
    if (!Array.isArray(records)) {
      throw new Error(
        "Grandstream cdrapi response does not contain response.cdr_root",
      );
    }

    console.log("[Grandstream CDR] API response", {
      requestedStart: options.startTime,
      requestedEnd: options.endTime,
      requestedOffset: offset,
      requestedLimit: pageSize,
      returned: records.length,
      firstCdr: records[0]?.cdr ?? null,
      lastCdr: records[records.length - 1]?.cdr ?? null,
    });

    return records;
  }

  async logout(): Promise<void> {
    if (this.loginPromise) await this.loginPromise;
    const cookie = this.session?.cookie;
    this.session = null;
    if (cookie) await this.request("logout", { cookie });
  }

  getSessionStatus(): { authenticated: boolean; expiresAt: string | null } {
    const valid = Boolean(this.session && Date.now() < this.session.expiresAt);
    return {
      authenticated: valid,
      expiresAt:
        valid && this.session
          ? new Date(this.session.expiresAt).toISOString()
          : null,
    };
  }
}
