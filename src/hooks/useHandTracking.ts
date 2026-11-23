import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";


const NUM_HANDS = 1;


export function useHandTracking() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<HandLandmarker | null>(null);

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
      console.log("Camera ready:", video.videoWidth, video.videoHeight);

      setStatus("loading-model");
      const assetBase = `${import.meta.env.BASE_URL}mediapipe/`;
      const vision = await FilesetResolver.forVisionTasks(`${assetBase}wasm`);
      const tracker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${assetBase}hand_landmarker.task`,
        },
        runningMode: "VIDEO",
        numHands: NUM_HANDS,
      });
      trackerRef.current = tracker;
      console.log("Hand tracker ready: ", tracker);
      setStatus("running");


    } catch (error) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      trackerRef.current?.close();
      trackerRef.current = null;
      setStatus("error");
      console.error("Camera failed:", error);
    }

  }

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach(track => track.stop());
      trackerRef.current?.close();
    };
  }, []);

  return { videoRef, startCamera, status };

}
