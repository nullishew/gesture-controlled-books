import { useEffect, useRef, useState } from "react";

export function useHandTracking() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [status, setStatus] = useState("idle");

  async function startCamera() {
    setStatus("starting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });
      streamRef.current = stream;

      const video = document.createElement("video");
      video.srcObject = stream;
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;

      await video.play();

      videoRef.current = video;
      setStatus("running");

      console.log("Camera ready:", video.videoWidth, video.videoHeight);
    } catch (error) {
      setStatus("error");
      console.error("Camera failed:", error);
    }

  }

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  return { videoRef, startCamera, status };

}
