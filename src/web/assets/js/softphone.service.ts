
import {
  SimpleUser,
  type SimpleUserOptions,
} from "sip.js/lib/platform/web";

import type {
  SipCredentials,
  SoftphoneState,
} from "./softphone.types";

type Listener = (state: SoftphoneState) => void;

type SipIdentity = {
  uri?: {
    user?: string;
    toString?: () => string;
  };
  displayName?: string;
};

type SessionWithIdentity = {
  remoteIdentity?: SipIdentity;
};

const initialState: SoftphoneState = {
  status: "DISCONNECTED",
  remoteNumber: "",
  remoteName: null,
  ringGroupName: null,
  muted: false,
  held: false,
  error: null,
};

function cleanCaller(value: unknown): string {
  if (typeof value !== "string") return "";
  const result = value.trim();
  if (!result || /^(unknown|unknown caller|anonymous|restricted)$/i.test(result)) {
    return "";
  }

  return result;
}

function extractCallerFromSession(session: SessionWithIdentity | null | undefined): {
  number: string;
  name: string | null;
} {
  const identity = session?.remoteIdentity;

  const uriUser = cleanCaller(identity?.uri?.user);
  const displayName = cleanCaller(identity?.displayName);

  let number = uriUser;

  if (!number) {
    const uri = identity?.uri?.toString?.() ?? "";
    const match = /^sips?:([^@;>]+)/i.exec(uri);
    number = cleanCaller(match?.[1]);
  }

  if (!number && /^[+]?[0-9]{2,20}$/.test(displayName)) {
    number = displayName;
  }

  return {
    number,
    name:
      displayName && displayName !== number
        ? displayName
        : null,
  };
}

export class SoftphoneService {
  private user: SimpleUser | null = null;
  private readonly listeners = new Set<Listener>();

  private state: SoftphoneState = { ...initialState };
  private remoteAudio: HTMLAudioElement | null = null;

  private registered = false;
  private hasCall = false;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });

    return () => {
      this.listeners.delete(listener);
    };
  }

  private update(patch: Partial<SoftphoneState>): void {
    this.state = {
      ...this.state,
      ...patch,
    };

    for (const listener of [...this.listeners]) {
      try {
        listener({ ...this.state });
      } catch (error) {
        console.error(
          "[Softphone] State listener failed",
          error,
        );
      }
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error
      ? error.message
      : String(error);
  }

  private getIncomingRingGroup(): string | null {
    const user = this.user as unknown as {
      session?: {
        incomingInviteRequest?: {
          message?: {
            getHeader?: (name: string) => string | undefined;
          };
        };
      };
    } | null;

    const message = user?.session?.incomingInviteRequest?.message;
    if (!message || typeof message.getHeader !== "function") {
      console.warn("[SIP Ring Group] INVITE headers unavailable");
      return null;
    }
    const fromHeader = message.getHeader("From") || "";
    const match = fromHeader.match(/(?:^|;)\s*x-gs-group-name=(?:"([^"]+)"|([^;>\s]+))/i);
    const groupName = (match?.[1] || match?.[2] || "").trim();
    return groupName || null;
  }

  private resolveIncomingDisplayNumber(): string {
    const user = this.user as unknown as {
      session?: {
        remoteIdentity?: {
          uri?: { user?: string };
          displayName?: string;
        };
      };
    } | null;

    const identity = user?.session?.remoteIdentity;
    const number = String(identity?.uri?.user ?? '').trim();
    if (!number || /^(anonymous|unknown|restricted)$/i.test(number)) {
      return 'Private caller';
    }

    return number;
  }

  private debugIncomingSession(): void {
    const user = this.user as unknown as Record<string, unknown> | null;
    if (!user) return;
    const manager = user.sessionManager as | Record<string, unknown> | undefined;
    const session = (
      manager?.session ??
      user.session
    ) as Record<string, unknown> | undefined;

    // console.log("[SIP Session Structure]", {
    //   userKeys: Object.keys(user),
    //   managerKeys: manager ? Object.keys(manager) : [],
    //   sessionKeys: session ? Object.keys(session) : [],
    //   hasRemoteIdentity: Boolean(session?.remoteIdentity),
    //   hasIncomingInviteRequest: Boolean(
    //     session?.incomingInviteRequest
    //   ),
    // });
  }

  private getIncomingCaller(): {
    number: string;
    name: string | null;
  } {
    const user = this.user as unknown as {
      session?: SessionWithIdentity & {
        incomingInviteRequest?: {
          message?: {
            getHeader?: (name: string) => string | undefined;
          };
        };
      };
    } | null;

    const session = user?.session ?? null;
    const message = session?.incomingInviteRequest?.message;
    const fromHeader = message?.getHeader?.("From") ?? "";
    const privacyHeader = message?.getHeader?.("Privacy") ?? "";

    const isPrivate = /(?:^|;)\s*(?:user|id|header|critical)\s*(?=;|$)/i.test(privacyHeader) || /sip:anonymous@/i.test(fromHeader);
    if (isPrivate) {
      return {
        number: "Private caller",
        name: null,
      };
    }

    const caller = extractCallerFromSession(session);

    if (/^0{4,}$/.test(caller.number.trim())) {
      return {
        number: "Unknown Caller",
        name: null,
      };
    }

    return caller;
  }

  async connect(credentials: SipCredentials,remoteAudio: HTMLAudioElement,): Promise<void> 
  {
    if (this.user) {
      throw new Error("Softphone is already connected.");
    }

    this.remoteAudio = remoteAudio;
    this.registered = false;
    this.hasCall = false;

    this.update({
      status: "CONNECTING",
      remoteNumber: "",
      remoteName: null,
      ringGroupName: null,
      muted: false,
      held: false,
      error: null,
    });
    const options: SimpleUserOptions = {
      aor: credentials.sipUri,
      media: {
        constraints: {
          audio: true,
          video: false,
        },
        remote: {
          audio: remoteAudio,
        },
      },
      userAgentOptions: {
        authorizationUsername: credentials.authorizationUsername,
        authorizationPassword: credentials.authorizationPassword,
        displayName: credentials.displayName ?? credentials.authorizationUsername,
        sessionDescriptionHandlerFactoryOptions: {
          peerConnectionConfiguration: {
            iceServers: [],
          },
        },
      },
      delegate: {
        onCallReceived: () => {
          const caller = this.getIncomingCaller();
          const ringGroupName = this.getIncomingRingGroup();

          // console.log("[SIP Incoming Call]", {
          //   callerNumber: caller.number,
          //   callerName: caller.name,
          //   ringGroupName,
          // });

          this.hasCall = true;
          this.update({
            status: "INCOMING",
            remoteNumber: caller.number || "Private caller",
            remoteName: caller.name,
            ringGroupName,
            muted: false,
            held: false,
            error: null,
          });
        },
        onCallAnswered: () => {
          this.hasCall = true;
          this.update({
            status: "IN_CALL",
            muted: false,
            held: false,
            error: null,
          });
          void this.remoteAudio?.play().catch((error) => {
            console.warn(
              "[Softphone] Audio playback blocked:",
              error,
            );
          });
        },
        onCallHangup: () => {
          this.hasCall = false;
          this.update({
            status: this.registered ? "REGISTERED" : "DISCONNECTED",
            remoteNumber: "",
            remoteName: null,
            ringGroupName: null,
            muted: false,
            held: false,
            error: null,
          });
        },
        onRegistered: () => {
          this.registered = true;
          if (!this.hasCall) {
            this.update({
              status: "REGISTERED",
              error: null,
            });
          }
        },
        onUnregistered: () => {
          this.registered = false;
          if (!this.hasCall) {
            this.update({
              status: "DISCONNECTED",
            });
          }
        },
      },
    };

    let createdUser: SimpleUser | null = null;
    try {
      createdUser = new SimpleUser(
        credentials.websocketUrl,
        options,
      );

      this.user = createdUser;
      await createdUser.connect();
      this.update({
        status: "REGISTERING",
      });

      await createdUser.register();
    } catch (error) {
      this.registered = false;
      this.hasCall = false;

      this.update({
        status: "ERROR",
        error: this.errorMessage(error),
      });

      this.user = null;

      if (createdUser) {
        try {
          await createdUser.disconnect();
        } catch (cleanupError) {
          console.warn(
            "[Softphone] Cleanup failed:",
            cleanupError,
          );
        }
      }

      throw error;
    }
  }

  async call(destination: string): Promise<void> {
    if (!this.user || !this.registered) {
      throw new Error("Register the softphone first.");
    }

    if (this.hasCall) {
      throw new Error("A call is already in progress.");
    }

    const uri = destination.trim();
    if (!uri.startsWith("sip:")) {
      throw new Error("Destination must be a SIP URI.");
    }

    this.hasCall = true;
    this.update({
      status: "OUTGOING",
      remoteNumber: uri,
      remoteName: null,
      ringGroupName: null,
      muted: false,
      held: false,
      error: null,
    });

    try {
      await this.user.call(uri);
    } catch (error) {
      this.hasCall = false;

      this.update({
        status: "REGISTERED",
        remoteNumber: "",
        ringGroupName: null,
        muted: false,
        error: this.errorMessage(error),
      });

      throw error;
    }
  }

  async answer(): Promise<void> {
    if (!this.user || this.state.status !== "INCOMING") {
      return;
    }

    try {
      await this.user.answer();
    } catch (error) {
      this.update({
        error: this.errorMessage(error),
      });
      throw error;
    }
  }

  async reject(): Promise<void> {
    if (!this.user || this.state.status !== "INCOMING") {
      return;
    }
    await this.user.decline();
  }

  async hangup(): Promise<void> {
    if (!this.user || !this.hasCall) {
      return;
    }
    await this.user.hangup();
  }

  async toggleMute(): Promise<void> {
    if (!this.user || this.state.status !== "IN_CALL") {
      return;
    }

    if (this.state.muted) {
      this.user.unmute();
      this.update({ muted: false });
    } else {
      this.user.mute();
      this.update({ muted: true });
    }
  }

  async toggleHold(): Promise<void> {
    if (!this.user || this.state.status !== "IN_CALL") {
      throw new Error("No active call to hold or resume.");
    }

    try {
      if (this.user.isHeld()) {
        await this.user.unhold();
        this.update({
          held: false,
          error: null,
        });
      } else {
        await this.user.hold();
        this.update({
          held: true,
          error: null,
        });
      }
    } catch (error) {
      this.update({
        error: this.errorMessage(error),
      });
      throw error;
    }
  }

  async blindTransfer(extension: string, domain: string): Promise<void> {
    if (!this.user || !this.registered || !this.hasCall ||
        this.state.status !== "IN_CALL") {
      throw new Error("An active connected call is required.");
    }

    const targetExtension = extension.trim();
    const targetDomain = domain.trim();
    if (!/^[0-9]{2,10}$/.test(targetExtension)) {
      throw new Error("Enter a valid SIP extension.");
    }

    if (!/^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(targetDomain)) {
      throw new Error("Invalid PBX domain.");
    }

    const target = `sip:${targetExtension}@${targetDomain}`;
    const session = (
      this.user as unknown as {
        session?: {refer?: (target: unknown) => Promise<void>;};
        sessionManager?: {session?: {refer?: (target: unknown) => Promise<void>;};};
      }
    ).sessionManager?.session ?? (this.user as unknown as {session?: {refer?: (target: unknown) => Promise<void>;};}).session;

    if (!session || typeof session.refer !== "function") {
      throw new Error("Active SIP session does not support transfer.");
    }

    const { UserAgent } = await import("sip.js");
    const targetUri = UserAgent.makeURI(target);
    if (!targetUri) {
      throw new Error("Invalid transfer destination.");
    }

    try {
      await session.refer(targetUri);
      console.info("[Softphone] Transfer requested", {targetExtension});
      this.update({
        error: null
      });
    } catch (error) {
      this.update({
        error: this.errorMessage(error)
      });
      throw error;
    }
  }

  async sendDTMF(digit: string): Promise<void> {
    if (!this.user || this.state.status !== "IN_CALL") {
      throw new Error("DTMF requires an active call.");
    }

    if (this.user.isHeld()) {
      throw new Error(
        "Resume the call before sending DTMF.",
      );
    }

    if (!/^[0-9*#]$/.test(digit)) {
      throw new Error("Invalid DTMF digit.");
    }

    try {
      await this.user.sendDTMF(digit);
    } catch (error) {
      this.update({
        error: this.errorMessage(error),
      });
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    const user = this.user;  
    if (!user) {
      this.update({ ...initialState });
      return;
    }

    try {
      if (this.hasCall) {
        await user.hangup();
      }
      if (this.registered) {
        await user.unregister();
      }
      await user.disconnect();
    } finally {
      this.user = null;
      this.registered = false;
      this.hasCall = false;
      this.remoteAudio = null;
      this.update({ ...initialState });
    }
  }
}
