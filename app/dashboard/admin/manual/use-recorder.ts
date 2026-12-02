"use client";

import { useEffect, useRef, useState } from "react";
import { clock, pickRecordingType } from "./media";

// Records the admin's voice in the browser.
// start() returns an error message, or "" when recording has begun.
export function useRecorder(maxSeconds: number, onDone: (blob: Blob, label: string) => void) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<any>(null);
  const streamRef = useRef<any>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const secondsRef = useRef(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  function stopTracks() {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t: any) => t.stop());
      }
    } catch {
      // nothing to stop
    }
    streamRef.current = null;
  }

  function clearTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  function stop() {
    clearTimer();
    setRecording(false);
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    } catch {
      stopTracks();
    }
  }

  async function start(): Promise<string> {
    const MR: any = (window as any).MediaRecorder;
    if (!MR || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return "This browser cannot record. Record on your phone's voice app and upload the file instead.";
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const type = pickRecordingType();
      const r = type ? new MR(stream, { mimeType: type }) : new MR(stream);
      chunksRef.current = [];
      r.ondataavailable = (e: any) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      r.onstop = () => {
        const finalType = (r.mimeType || type || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type: finalType });
        doneRef.current(blob, "Recording (" + clock(Math.max(1, secondsRef.current)) + ")");
        stopTracks();
      };
      recorderRef.current = r;
      r.start(1000);
      secondsRef.current = 0;
      setSeconds(0);
      setRecording(true);
      clearTimer();
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= maxSeconds) stop();
      }, 1000);
      return "";
    } catch {
      stopTracks();
      return "Microphone not allowed. Allow microphone access for this site and try again.";
    }
  }

  useEffect(() => {
    return () => {
      clearTimer();
      stopTracks();
    };
  }, []);

  return { recording, seconds, start, stop };
}

// END OF FILE
