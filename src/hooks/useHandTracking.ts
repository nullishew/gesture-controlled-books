// Manages the webcam and supplies tracked hands to the app.
import { useCallback, useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { Landmark, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { measurePalmSize } from "../gestures";
import type { GestureTracker } from "../gestures";
import { HandAssociation } from "../handAssociation";

// Opening and closing use two palms. This is the detector's maximum simultaneous hand count.
const NUM_HANDS = 2;

// MediaPipe supplies 21 image points for aiming and 21 hand-centered world points in meters for pose.
// Joint diagram and output coordinates: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
export type TrackedHand = {
  id: string;
  landmarks: NormalizedLandmark[];
  worldLandmarks: Landmark[];
  handedness: "Left" | "Right";
  // Measurement time orders gestures, while receipt time controls fading after lost observations.
  sampleTime?: number;
  receivedAt?: number;
  imageScale?: number;
  // Continuity flags preserve gesture ownership and reset movement filters after tracking interruptions.
  reacquired?: boolean;
  discontinuity?: boolean;
  requiresRelease?: boolean;
  associationAmbiguous?: boolean;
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
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const [hands, setHands] = useState<TrackedHand[]>([]);
  // The scene reads live samples directly. React only sees hand presence/identity changes.
  const handsRef = useRef<TrackedHand[]>([]);
  const identityRef = useRef("");
  const associationRef = useRef(new HandAssociation());

  // Clears tracked identities and their visible instances when a camera session ends.
  const clearHands = useCallback(() => {
    handsRef.current = [];
    identityRef.current = "";
    associationRef.current.reset();
    setHands([]);
  }, []);

  // Releases the camera and hand tracker.
  const releaseCamera = useCallback((): void => {
    sessionRef.current++;
    startingRef.current = false;
    const video = videoRef.current;
    videoRef.current = null;
    setVideoElement(null);
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    trackerRef.current?.close();
    trackerRef.current = null;
  }, []);

  // Stops tracking and clears the visible hands.
  function stopCamera(): void {
    releaseCamera();
    clearHands();
    gestureTracker.update([]);
    setStatus("idle");
  }

  // Starts a camera session.
  async function startCamera(): Promise<void> {
    if (startingRef.current || streamRef.current) return;
    const session = ++sessionRef.current;
    startingRef.current = true;
    setStatus("starting");
    clearHands();
    gestureTracker.update([]);

    try {
      // Opens the webcam and starts its video.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
          frameRate: { ideal: 60 },
        },
        audio: false,
      });
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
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
      setVideoElement(video);

      // Load the local detector and retain its hand tracks across successive video frames.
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
    let mediaOrigin: number | null = null;
    const scales = new Map<string, { value: number; time: number }>();
    const useVideoFrames = typeof video.requestVideoFrameCallback === "function";
    // Follow decoded camera frames, using animation callbacks on browsers without video-frame callbacks.
    const schedule = () => {
      requestId = useVideoFrames
        ? video!.requestVideoFrameCallback((_now, metadata) => detectFrame(metadata.mediaTime))
        : requestAnimationFrame(() => detectFrame(video!.currentTime));
    };

    // Publish one observation per decoded frame and dispatch its measured movement to gestures.
    function detectFrame(mediaTime: number) {
      if (videoRef.current !== video || trackerRef.current !== tracker) return;
      try {
        if (
          video!.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          mediaTime !== lastVideoTime
        ) {
          const startedAt = performance.now();
          if (mediaOrigin === null || mediaTime < lastVideoTime)
            mediaOrigin = startedAt - mediaTime * 1000;
          lastVideoTime = mediaTime;
          // Motion intervals follow the decoded frame clock. Inference uses a monotonic wall clock.
          const sampleTime = mediaOrigin + mediaTime * 1000;
          const inferenceStartedAt = performance.now();
          const result = tracker!.detectForVideo(video!, inferenceStartedAt);
          const finishedAt = performance.now();
          // Associate the detector's unordered hands with stable physical identities.
          const raw: TrackedHand[] = [];
          result.landmarks.forEach((landmarks, index) => {
            const label = result.handedness[index]?.[0]?.categoryName;
            const worldLandmarks = result.worldLandmarks[index] ?? [];
            if (label !== "Left" && label !== "Right") return;
            raw.push({ id: "", landmarks, worldLandmarks, handedness: label });
          });
          const aspect = video!.videoWidth / video!.videoHeight;
          const detected = associationRef.current.update(raw, sampleTime, aspect).map((hand) => ({
            ...hand,
            sampleTime,
            receivedAt: finishedAt,
          }));
          // Smooth apparent palm size so sweep thresholds remain stable during hand rotation.
          for (const hand of detected) {
            const measurement = measurePalmSize(hand, aspect);
            if (!measurement || measurement < 1e-5) continue;
            const previous = scales.get(hand.id);
            const value =
              previous && !hand.discontinuity
                ? previous.value +
                  (measurement - previous.value) *
                    (1 - Math.exp(-(sampleTime - previous.time) / 180))
                : measurement;
            hand.imageScale = value;
            scales.set(hand.id, { value, time: sampleTime });
          }
          for (const [id, scale] of scales) if (sampleTime - scale.time > 450) scales.delete(id);
          // Retain missing render instances long enough for their fade-out to complete.
          const visible = [
            ...detected,
            ...handsRef.current.filter(
              (previous) =>
                !detected.some((hand) => hand.id === previous.id) &&
                startedAt - (previous.receivedAt ?? 0) < 250,
            ),
          ];
          handsRef.current = visible;
          // Refresh React when model instances change, while refs deliver every observation to the scene.
          const identity = visible.map((hand) => hand.id).join(",");
          if (identity !== identityRef.current) {
            identityRef.current = identity;
            setHands(visible);
          }
          gestureTracker.update(detected, sampleTime, aspect);
        }
        schedule();
      } catch (error) {
        console.error("Hand detection failed:", error);
        clearHands();
        gestureTracker.update([]);
        setStatus("error");
        releaseCamera();
      }
    }

    schedule();
    return () => {
      if (useVideoFrames) video.cancelVideoFrameCallback(requestId);
      else cancelAnimationFrame(requestId);
    };
  }, [status, gestureTracker, releaseCamera, clearHands]);

  // Releases the camera when the app closes.
  useEffect(() => releaseCamera, [releaseCamera]);

  return {
    videoElement,
    startCamera,
    stopCamera,
    status,
    hands,
    handsRef,
  };
}
