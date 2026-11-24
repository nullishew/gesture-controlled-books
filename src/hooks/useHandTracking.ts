import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

const NUM_HANDS = 1;


export function useHandTracking() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<HandLandmarker | null>(null);

  const [status, setStatus] = useState("idle");
  const [landmarks, setLandmarks] = useState<NormalizedLandmark[]>([]);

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

  // function detectOne() {
  //   const video = videoRef.current;
  //   const tracker = trackerRef.current;

  //   if (!video || !tracker) return;
  //   if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

  //   const result = tracker.detectForVideo(video, performance.now());

  //   setLandmarks(result.landmarks[0] ?? []);

  //   console.log("Detection result:", result);
  //   console.log("First hand:", result.landmarks[0]);
  // }

  useEffect(() => {
    if (status !== "running") return;
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker) return;

    let requestId = 0;
    let lastVideoTime = -1;

    function detectFrame() {
      if (!video || !tracker) return;
      try {
        const hasFrame = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
        const isNewFrame = video.currentTime !== lastVideoTime;
        if (hasFrame && isNewFrame) {
          lastVideoTime = video.currentTime;
          const result = tracker.detectForVideo(video, performance.now());
          setLandmarks(result.landmarks[0] ?? []);
        }
        requestId = requestAnimationFrame(detectFrame);
      } catch (error) {
        console.error("Hand detection failed:", error);
        setLandmarks([]);
        setStatus("error");

        streamRef.current?.getTracks().forEach(track => track.stop());
        tracker.close();
        trackerRef.current = null;
      }
    }

    requestId = requestAnimationFrame(detectFrame);
    return () => {
      cancelAnimationFrame(requestId);
    }
  }, [status]);

  

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach(track => track.stop());
      trackerRef.current?.close();
    };
  }, []);

  // return { videoRef, startCamera, detectOne, status, landmarks };
  return { videoRef, startCamera, status, landmarks };

}
