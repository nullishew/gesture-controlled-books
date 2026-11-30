import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { Landmark, NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { GestureTracker } from "../gestures";

const NUM_HANDS = 2;

export type TrackedHand = {
  id: string;
  landmarks: NormalizedLandmark[];
  worldLandmarks: Landmark[];
  handedness: "Left" | "Right";
};

export function useHandTracking(gestureTracker: GestureTracker) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<HandLandmarker | null>(null);

  const [status, setStatus] = useState("idle");
  const [hands, setHands] = useState<TrackedHand[]>([]);

  async function startCamera() {
    setStatus("starting");
    setHands([]);
    gestureTracker.update([]);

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
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: NUM_HANDS,
      });
      trackerRef.current = tracker;
      console.log("Hand tracker ready: ", tracker);
      setStatus("running");
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      trackerRef.current?.close();
      trackerRef.current = null;
      setStatus("error");
      console.error("Camera failed:", error);
    }
  }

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
          const frameTime = performance.now();
          const result = tracker.detectForVideo(video, frameTime);
          const detectedHands: TrackedHand[] = [];
          const counts = { Left: 0, Right: 0 };
          result.landmarks.forEach((landmarks, index) => {
            const label = result.handedness[index]?.[0]?.categoryName;
            const worldLandmarks = result.worldLandmarks[index];
            if ((label !== "Left" && label !== "Right") || !worldLandmarks) return;
            detectedHands.push({
              id: `${label}-${counts[label]++}`,
              landmarks,
              worldLandmarks,
              handedness: label,
            });
          });
          setHands(detectedHands);
          gestureTracker.update(detectedHands, frameTime, video.videoWidth / video.videoHeight);
        }
        requestId = requestAnimationFrame(detectFrame);
      } catch (error) {
        console.error("Hand detection failed:", error);
        setHands([]);
        gestureTracker.update([]);
        setStatus("error");

        streamRef.current?.getTracks().forEach((track) => track.stop());
        tracker.close();
        trackerRef.current = null;
      }
    }

    requestId = requestAnimationFrame(detectFrame);
    return () => {
      cancelAnimationFrame(requestId);
    };
  }, [status]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      trackerRef.current?.close();
    };
  }, []);

  return {
    videoRef,
    startCamera,
    status,
    hands,
  };
}
