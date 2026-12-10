import WebSocket from "ws";
import { createHash, randomUUID } from "node:crypto";

import type {
  GrandstreamCallEvent,
  GrandstreamNotification,
  GrandstreamWebSocketEnvelope,
} from "./grandstream.events.types";

export interface GrandstreamSocketConfig {
  host: string;
  port: number;
  username: string;
  password: string;
}

type EventHandler = (event: GrandstreamCallEvent) => Promise<void>;

type SubscriptionHandler = () => Promise<void>;

export class GrandstreamWebSocket {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private messageQueue: Promise<void> = Promise.resolve();

  private stopped = true;
  private authenticated = false;
  private awaitingPong = false;
  private lastPongAt: number | null = null;

  constructor(
    private readonly onCallEvent: EventHandler,
    private readonly onSubscribed?: SubscriptionHandler,
    private readonly config?: GrandstreamSocketConfig,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.authenticated = false;
    this.awaitingPong = false;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.clearHeartbeat();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.removeAllListeners();
      socket.close();
    }
  }

  private connect(): void {
    if (this.stopped) return;
    const host = this.config?.host ?? process.env.GRANDSTREAM_HOST;
    const port = this.config?.port ?? process.env.GRANDSTREAM_PORT ?? "18089";
    if (!host) {
      console.error("[Grandstream WS] Missing host");
      return;
    }

    const socket = new WebSocket(`wss://${host}:${port}/websockify`, {
      handshakeTimeout: 10000,
      rejectUnauthorized: false,
    });

    this.socket = socket;
    this.authenticated = false;
    this.awaitingPong = false;

    socket.on("open", () => {
      if (this.stopped || this.socket !== socket) return;
      console.log("[Grandstream WS] Connected");
      this.send("challenge", {
        username: this.config?.username ?? process.env.GRANDSTREAM_API_USERNAME,
        version: 1,
      });
    });

    socket.on("message", (data) => {
      const raw = data.toString();
      this.messageQueue = this.messageQueue
        .catch((error) => {
          console.error("[Grandstream WS] Previous message failed:", error);
        })
        .then(async () => {
          if (this.stopped || this.socket !== socket) return;
          await this.handleMessage(raw, socket);
        })
        .catch((error) => {
          console.error("[Grandstream WS] Message processing failed:", error);
        });
    });

    socket.on("pong", () => {
      if (this.socket !== socket) return;
      this.awaitingPong = false;
      this.lastPongAt = Date.now();
    });

    socket.on("error", (error) => {
      console.error("[Grandstream WS] Error:", error.message);
    });

    socket.on("close", (code, reason) => {
      if (this.socket !== socket) return;
      console.warn("[Grandstream WS] Disconnected:", {
        code,
        reason: reason.toString() || "No close reason",
        lastPongAt: this.lastPongAt
          ? new Date(this.lastPongAt).toISOString()
          : null,
      });

      this.authenticated = false;
      this.awaitingPong = false;
      this.clearHeartbeat();
      this.socket = null;

      this.scheduleReconnect();
    });
  }

  private send(action: string, fields: Record<string, unknown> = {}): void {
    if (this.stopped || this.socket?.readyState !== WebSocket.OPEN) {
      return;
    }

    this.socket.send(
      JSON.stringify({
        type: "request",
        message: {
          transactionid: randomUUID(),
          action,
          ...fields,
        },
      }),
    );
  }

  private async handleMessage(
    raw: string,
    sourceSocket: WebSocket,
  ): Promise<void> {
    const payload = JSON.parse(raw) as GrandstreamWebSocketEnvelope;
    const messages = Array.isArray(payload.message)
      ? payload.message
      : [payload.message];
    for (const message of messages) {
      if (this.stopped || this.socket !== sourceSocket) {
        return;
      }

      if (!message || typeof message !== "object") {
        continue;
      }

      if (payload.type === "response") {
        await this.handleResponse(message, sourceSocket);
        continue;
      }

      if (
        message.action === "notify" &&
        message.eventname === "ActiveCallStatus"
      ) {
        for (const event of message.eventbody ?? []) {
          if (this.stopped || this.socket !== sourceSocket) {
            return;
          }

          await this.onCallEvent(event);
        }
      }
    }
  }

  private async handleResponse(
    message: GrandstreamNotification & {
      status?: number;
      challenge?: string;
    },
    sourceSocket: WebSocket,
  ): Promise<void> {
    if (message.action === "challenge") {
      if (message.status !== 0 || !message.challenge) {
        console.error("[Grandstream WS] Challenge rejected");
        sourceSocket.close();
        return;
      }

      const password =
        this.config?.password ?? process.env.GRANDSTREAM_API_PASSWORD;
      const username =
        this.config?.username ?? process.env.GRANDSTREAM_API_USERNAME;
      if (!password || !username) {
        console.error("[Grandstream WS] Missing credentials");
        sourceSocket.close();
        return;
      }

      const token = createHash("md5")
        .update(message.challenge + password)
        .digest("hex");
      this.send("login", { username, token });
      return;
    }

    if (message.action === "login") {
      if (message.status !== 0) {
        console.error("[Grandstream WS] Login rejected:", message.status);
        sourceSocket.close();
        return;
      }

      this.authenticated = true;
      console.log("[Grandstream WS] Authenticated");
      this.send("subscribe", { eventnames: ["ActiveCallStatus"] });
      return;
    }

    if (message.action === "subscribe") {
      if (message.status !== 0) {
        console.error("[Grandstream WS] Subscription failed:", message.status);
        sourceSocket.close();
        return;
      }

      console.log("[Grandstream WS] Call events subscribed");
      this.startHeartbeat();
      if (this.onSubscribed) {
        try {
          await this.onSubscribed();
        } catch (error) {
          console.error(
            "[Grandstream WS] Post-subscription audit failed:",
            error,
          );
        }
      }
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.awaitingPong = false;
    this.lastPongAt = Date.now();
    this.heartbeatTimer = setInterval(() => {
      const socket = this.socket;
      if (
        !this.authenticated ||
        !socket ||
        socket.readyState !== WebSocket.OPEN
      ) {
        return;
      }

      if (this.awaitingPong) {
        console.warn("[Grandstream WS] Heartbeat timeout, reconnecting");
        socket.terminate();
        return;
      }

      this.awaitingPong = true;
      socket.ping();
    }, 25000);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 5000);
  }
}
