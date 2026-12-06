import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { SoftphoneService } from "./softphone.service";

import type {
  SipCredentials,
  SoftphoneState,
} from "./softphone.types";

const initialState: SoftphoneState = {
  status: "DISCONNECTED",
  remoteNumber: "",
  muted: false,
  error: null,
};

export function useSoftphone() {
  const serviceRef = useRef<SoftphoneService | null>(
    null,
  );

  if (!serviceRef.current) {
    serviceRef.current = new SoftphoneService();
  }

  const [state, setState] =
    useState<SoftphoneState>(initialState);

  useEffect(() => {
    const service = serviceRef.current!;

    return service.subscribe(setState);
  }, []);

  const connect = useCallback(
    async (
      credentials: SipCredentials,
      audio: HTMLAudioElement,
    ) => {
      await serviceRef.current!.connect(
        credentials,
        audio,
      );
    },
    [],
  );

  const call = useCallback(async (uri: string) => {
    await serviceRef.current!.call(uri);
  }, []);

  const answer = useCallback(async () => {
    await serviceRef.current!.answer();
  }, []);

  const reject = useCallback(async () => {
    await serviceRef.current!.reject();
  }, []);

  const hangup = useCallback(async () => {
    await serviceRef.current!.hangup();
  }, []);

  const toggleMute = useCallback(async () => {
    await serviceRef.current!.toggleMute();
  }, []);

  const disconnect = useCallback(async () => {
    await serviceRef.current!.disconnect();
  }, []);

  return {
    state,
    connect,
    call,
    answer,
    reject,
    hangup,
    toggleMute,
    disconnect,
  };
}