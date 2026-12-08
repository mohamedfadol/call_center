import {
  useRef,
  useState,
} from "react";

import { useSoftphone } from "./useSoftphone";

import type {
  SipCredentials,
} from "./softphone.types";
 
import "../../web/assets/css/softphone.css";

const WS_URL =
  "wss://10.21.120.103:8089/ws";

const SIP_DOMAIN =
  "10.21.120.103";

export default function Softphone() {
  const audioRef =
    useRef<HTMLAudioElement>(null);

  const {
    state,
    connect,
    call,
    answer,
    reject,
    hangup,
    toggleMute,
    disconnect,
  } = useSoftphone();

  const [extension, setExtension] =
    useState("1000");

  const [password, setPassword] =
    useState("");

  const [destination, setDestination] =
    useState("1001");

  const [busy, setBusy] =
    useState(false);

  const registered =
    state.status === "REGISTERED";

  const inCall =
    state.status === "IN_CALL";

  const incoming =
    state.status === "INCOMING";

  const calling =
    state.status === "OUTGOING";

  const connected =
    registered ||
    inCall ||
    incoming ||
    calling;

  async function run(
    operation: () => Promise<void>,
  ) {
    setBusy(true);

    try {
      await operation();
    } catch (error) {
      console.error(
        "[Softphone]",
        error,
      );

      window.alert(
        error instanceof Error
          ? error.message
          : "Softphone operation failed",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleConnect() {
    if (!audioRef.current) {
      return;
    }

    const credentials: SipCredentials = {
      websocketUrl: WS_URL,
      sipUri:
        `sip:${extension}@${SIP_DOMAIN}`,

      authorizationUsername: extension,
      authorizationPassword: password,
      displayName: `Tiara Group ${extension}`,
    };

    void run(() =>
      connect(
        credentials,
        audioRef.current!,
      ),
    );
  }

  function handleCall() {
    const number = destination.trim();

    if (!/^[0-9*#+]+$/.test(number)) {
      window.alert(
        "Enter a valid extension or dial number.",
      );
      return;
    }

    const uri =
      `sip:${number}@${SIP_DOMAIN}`;

    void run(() => call(uri));
  }

  return (
    <div className="softphone">
      <div className="softphone-header">
        <h2>Softphone</h2>

        <span
          className={`softphone-status ${
            connected ? "online" : ""
          }`}
        >
          {state.status}
        </span>
      </div>

      <audio
        ref={audioRef}
        autoPlay
        playsInline
      />

      {!connected && (
        <div className="softphone-settings">
          <label>
            Extension
            <input
              value={extension}
              onChange={(event) =>
                setExtension(
                  event.target.value,
                )
              }
              autoComplete="off"
            />
          </label>

          <label>
            SIP Password
            <input
              type="password"
              value={password}
              onChange={(event) =>
                setPassword(
                  event.target.value,
                )
              }
              autoComplete="new-password"
            />
          </label>

          <button
            disabled={
              busy ||
              !extension ||
              !password
            }
            onClick={handleConnect}
          >
            Connect & Register
          </button>
        </div>
      )}

      {connected && (
        <div className="softphone-dialer">
          <div className="softphone-extension">
            Logged in as {extension}
          </div>

          {incoming ? (
            <div className="softphone-incoming">
              <h3>Incoming Call</h3>

              <p>
                {state.remoteNumber}
              </p>

              <div className="softphone-actions">
                <button
                  className="answer"
                  disabled={busy}
                  onClick={() =>
                    void run(answer)
                  }
                >
                  Answer
                </button>

                <button
                  className="hangup"
                  disabled={busy}
                  onClick={() =>
                    void run(reject)
                  }
                >
                  Reject
                </button>
              </div>
            </div>
          ) : (
            <>
              <input
                className="softphone-number"
                value={destination}
                onChange={(event) =>
                  setDestination(
                    event.target.value,
                  )
                }
                disabled={!registered}
                placeholder="Enter number"
              />

              <div className="softphone-keypad">
                {[
                  "1", "2", "3",
                  "4", "5", "6",
                  "7", "8", "9",
                  "*", "0", "#",
                ].map((digit) => (
                  <button
                    key={digit}
                    disabled={!registered}
                    onClick={() =>
                      setDestination(
                        (previous) =>
                          previous + digit,
                      )
                    }
                  >
                    {digit}
                  </button>
                ))}
              </div>

              {registered && (
                <button
                  className="call"
                  disabled={busy}
                  onClick={handleCall}
                >
                  Call
                </button>
              )}
            </>
          )}

          {(inCall || calling) && (
            <div className="softphone-active">
              <p>
                {state.remoteNumber}
              </p>

              <div className="softphone-actions">
                {inCall && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(toggleMute)
                    }
                  >
                    {state.muted
                      ? "Unmute"
                      : "Mute"}
                  </button>
                )}

                <button
                  className="hangup"
                  disabled={busy}
                  onClick={() =>
                    void run(hangup)
                  }
                >
                  Hang Up
                </button>
              </div>
            </div>
          )}

          {registered && (
            <button
              className="disconnect"
              disabled={busy}
              onClick={() =>
                void run(disconnect)
              }
            >
              Disconnect
            </button>
          )}
        </div>
      )}

      {state.error && (
        <div className="softphone-error">
          {state.error}
        </div>
      )}
    </div>
  );
}