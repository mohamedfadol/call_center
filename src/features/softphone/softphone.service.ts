import { SimpleUser } from 'sip.js/lib/platform/web';

import type {
  SipCredentials,
  SoftphoneState,
} from "./softphone.types";

type Listener = (state: SoftphoneState) => void;

const initialState: SoftphoneState = {
  status: "DISCONNECTED",
  remoteNumber: "",
  muted: false,
  error: null,
};

export class SoftphoneService {
  private user: SimpleUser | null = null;
  private listener: Listener | null = null;
  private state: SoftphoneState = { ...initialState };
  private remoteAudio: HTMLAudioElement | null = null;
  private registered = false;
  private hasCall = false;

  subscribe(listener: Listener): () => void {
    this.listener = listener;
    listener({ ...this.state });

    return () => {
      if (this.listener === listener) {
        this.listener = null;
      }
    };
  }

  private update(
    patch: Partial<SoftphoneState>,
  ): void {
    this.state = {
      ...this.state,
      ...patch,
    };

    this.listener?.({ ...this.state });
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error
      ? error.message
      : String(error);
  }

  async connect(
    credentials: SipCredentials,
    remoteAudio: HTMLAudioElement,
  ): Promise<void> {
    if (this.user) {
      throw new Error(
        "Softphone is already connected.",
      );
    }

    this.remoteAudio = remoteAudio;

    this.update({
      status: "CONNECTING",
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
        authorizationUsername:
          credentials.authorizationUsername,

        authorizationPassword:
          credentials.authorizationPassword,

        displayName:
          credentials.displayName ??
          credentials.authorizationUsername,

        sessionDescriptionHandlerFactoryOptions: {
          peerConnectionConfiguration: {
            iceServers: [],
          },
        },
      },

      delegate: {
        onCallReceived: async () => {
          this.hasCall = true;

          this.update({
            status: "INCOMING",
            remoteNumber: "Incoming call",
            muted: false,
            error: null,
          });
        },

        onCallAnswered: () => {
          this.hasCall = true;

          this.update({
            status: "IN_CALL",
            muted: false,
            error: null,
          });

          void this.remoteAudio?.play().catch(
            (error) => {
              console.warn(
                "[Softphone] Audio playback blocked:",
                error,
              );
            },
          );
        },

        onCallHangup: () => {
          this.hasCall = false;

          this.update({
            status: this.registered
              ? "REGISTERED"
              : "DISCONNECTED",

            remoteNumber: "",
            muted: false,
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

    try {
      const user = new SimpleUser(
        credentials.websocketUrl,
        options,
      );

      this.user = user;

      await user.connect();

      this.update({
        status: "REGISTERING",
      });

      await user.register();

      this.registered = true;

      this.update({
        status: "REGISTERED",
        error: null,
      });
    } catch (error) {
      this.registered = false;
      this.hasCall = false;

      this.update({
        status: "ERROR",
        error: this.errorMessage(error),
      });

      const failedUser = this.user;
      this.user = null;

      if (failedUser) {
        try {
          await failedUser.disconnect();
        } catch {
          // Preserve original error.
        }
      }

      throw error;
    }
  }

  async call(destination: string): Promise<void> {
    if (!this.user || !this.registered) {
      throw new Error(
        "Register the softphone first.",
      );
    }

    if (this.hasCall) {
      throw new Error(
        "A call is already in progress.",
      );
    }

    const uri = destination.trim();

    if (!uri.startsWith("sip:")) {
      throw new Error(
        "Destination must be a SIP URI.",
      );
    }

    this.hasCall = true;

    this.update({
      status: "OUTGOING",
      remoteNumber: uri,
      muted: false,
      error: null,
    });

    try {
      await this.user.call(uri);
    } catch (error) {
      this.hasCall = false;

      this.update({
        status: "REGISTERED",
        remoteNumber: "",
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

      this.update({
        muted: false,
      });
    } else {
      this.user.mute();

      this.update({
        muted: true,
      });
    }
  }

  async disconnect(): Promise<void> {
    if (!this.user) {
      return;
    }

    const user = this.user;

    if (this.hasCall) {
      await user.hangup();
    }

    if (this.registered) {
      await user.unregister();
    }

    await user.disconnect();

    this.user = null;
    this.registered = false;
    this.hasCall = false;

    this.update({ ...initialState });
  }
}