// Manages the webcam and supplies tracked hands to the app.
import { useCallback, useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { Landmark, NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { GestureTracker } from "../gestures";

// Opening and closing use two palms. This is the detector's maximum simultaneous hand count.
const NUM_HANDS = 2;

// MediaPipe supplies 21 image points for aiming and 21 hand-centered world points in meters for pose.
// Joint diagram and output coordinates: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
export type TrackedHand = {
  id: string;
  landmarks: NormalizedLandmark[];
  worldLandmarks: Landmark[];
  handedness: "Left" | "Right";
};

// Stores the active camera session and tracking status.
export function useHandTracking(gestureTracker: GestureTracker) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<HandLandmarker | null>(null);
  // Incrementing the session invalidates pending camera/model loads after a stop or restart.
  const sessionRef = useRef(0);
  const startingRef = useRef(false);

  const [status, setStatus] = useState("idle");
  const [hands, setHands] = useState<TrackedHand[]>([]);

  // Releases the camera and hand tracker.
  const releaseCamera = useCallback((): void => {
    sessionRef.current++;
    startingRef.current = false;
    const video = videoRef.current;
    videoRef.current = null;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    trackerRef.current?.close();
    trackerRef.current = null;
  }, []);

  // Stops tracking and clears the visible hands.
  function stopCamera(): void {
    releaseCamera();
    setHands([]);
    gestureTracker.update([]);
    setStatus("idle");
  }

  // Starts a camera session.
  async function startCamera(): Promise<void> {
    if (startingRef.current || streamRef.current) return;
    const session = ++sessionRef.current;
    startingRef.current = true;
    setStatus("starting");
    setHands([]);
    gestureTracker.update([]);

    try {
      // Opens the webcam and starts its video.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });
      if (session !== sessionRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;

      const video = document.createElement("video");
      video.srcObject = stream;
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;

      videoRef.current = video;
      await video.play();
      if (session !== sessionRef.current) return;
      console.log("Camera ready:", video.videoWidth, video.videoHeight);

      // Load the local WASM runtime and model. VIDEO mode keeps tracking across successive camera frames.
      setStatus("loading-model");
      const assetBase = `${import.meta.env.BASE_URL}mediapipe/`;
      const vision = await FilesetResolver.forVisionTasks(`${assetBase}wasm`);
      if (session !== sessionRef.current) return;
      const tracker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${assetBase}hand_landmarker.task`,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: NUM_HANDS,
      });
      if (session !== sessionRef.current) {
        tracker.close();
        return;
      }
      trackerRef.current = tracker;
      console.log("Hand tracker ready: ", tracker);
      setStatus("running");
    } catch (error) {
      if (session !== sessionRef.current) return;
      releaseCamera();
      setStatus("error");
      console.error("Camera failed:", error);
    } finally {
      if (session === sessionRef.current) startingRef.current = false;
    }
  }

  // Detects hands in each new camera frame.
  useEffect(() => {
    if (status !== "running") return;
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker) return;

    let requestId = 0;
    let lastVideoTime = -1;

    function detectFrame() {
      if (!video || !tracker || videoRef.current !== video || trackerRef.current !== tracker) return;
      try {
        const hasFrame = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
        // Rendering can run faster than the camera. Infer only when the video has a new decoded frame.
        const isNewFrame = video.currentTime !== lastVideoTime;
        if (hasFrame && isNewFrame) {
          lastVideoTime = video.currentTime;
          const frameTime = performance.now();
          const result = tracker.detectForVideo(video, frameTime);
          // Passes detected hands to the view and gestures.
          const detectedHands: TrackedHand[] = [];
          // Labels plus occurrence counts identify this sample's hands. They are not persistent detector IDs.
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

        releaseCamera();
      }
    }

    requestId = requestAnimationFrame(detectFrame);
    return () => {
      cancelAnimationFrame(requestId);
    };
  }, [status, gestureTracker, releaseCamera]);

  // Releases the camera when the app closes.
  useEffect(() => releaseCamera, [releaseCamera]);

  return {
    videoRef,
    startCamera,
    stopCamera,
    status,
    hands,
  };
}
