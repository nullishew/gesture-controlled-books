// Connects the workbook workspace, camera controls and hand gestures.
import "./App.css";
import { useCallback, useState } from "react";
import type { ReactElement } from "react";
import { Canvas } from "@react-three/fiber";
import Scene from "./scene/Scene";
import { useHandTracking } from "./hooks/useHandTracking";
import type { BookSlot, LibraryBook } from "./scene/Scene";
import { canPage, requestPage, requestTurn, setBookOpen } from "./components/Book";
import { createBookGestures, createSwipe, GestureTracker } from "./gestures";
import { BookView, correctBookSide } from "./bookInteraction";
import { createPlaceholderBooks } from "./books/PrototypePages";

// Owns stable book/gesture state and connects camera and button input to the scene.
function App(): ReactElement {
  // Creates the book collection and selects the reading book.
  const [, refreshBooks] = useState(0);
  const [{ slot, view, library }] = useState(() => {
    const slot: BookSlot = { book: null };
    const view = new BookView();
    const books: LibraryBook[] = createPlaceholderBooks().map((book, index) => {
      Object.assign(book.motion, { open: false, position: -1, target: -1 });
      return { book, home: Math.max(0, index - 1) };
    });
    slot.book = books[0].book;
    // Give the outgoing book the incoming shelf position. Scene animates both from their current poses.
    view.onSelect = (book, time) => {
      const incoming = books.find((entry) => entry.book === book);
      const outgoing = books.find((entry) => entry.book === slot.book);
      if (!incoming || book === slot.book) return;
      if (outgoing) {
        outgoing.home = incoming.home;
        setBookOpen(outgoing.book.motion, false, time);
      }
      slot.book = book;
      view.resetTilt();
      refreshBooks((value) => value + 1);
    };
    return { slot, view, library: books };
  });

  // Connects page controls and gestures to book motion.
  const turnPage = useCallback(
    (n: number): void => {
      const current = slot.book;
      if (current) requestPage(current.motion, n);
    },
    [slot],
  );
  const turnBook = useCallback(
    (n: number): void => {
      if (slot.book) requestTurn(slot.book.motion, n);
    },
    [slot],
  );
  const turnPageLeft = () => turnPage(-1);
  const turnPageRight = () => turnPage(1);
  // Assigns opening, closing, swiping and tilting gestures.
  const [gestureTracker] = useState(() => {
    const pageCondition = (): boolean => !!slot.book && canPage(slot.book.motion, tracker.time);
    const bookGestures = createBookGestures("openBook", "closeBook");
    const tracker: GestureTracker = new GestureTracker(
      {
        openBook: bookGestures.open,
        closeBook: bookGestures.close,
        swipeLeft: createSwipe("left", "swipeLeft", {
          condition: (start) =>
            !!slot.book && correctBookSide(view, slot.book.sheets.length, start, true),
        }),
        swipeRight: createSwipe("right", "swipeRight", {
          condition: (start) =>
            !!slot.book && correctBookSide(view, slot.book.sheets.length, start, false),
        }),
      },
      {
        openBook: {
          condition: () => !!slot.book && !slot.book.motion.open,
          apply: () => {
            if (slot.book) setBookOpen(slot.book.motion, true, tracker.time);
          },
        },
        closeBook: {
          condition: () => !!slot.book && slot.book.motion.open,
          apply: () => {
            if (slot.book) setBookOpen(slot.book.motion, false, tracker.time);
          },
        },
        // A mirrored leftward sweep turns forward from the right page. The reverse sweep turns back.
        swipeLeft: { condition: pageCondition, apply: turnPageRight },
        swipeRight: { condition: pageCondition, apply: turnPageLeft },
      },
      700,
    );
    tracker.onFrame = (frame) =>
      view.updateTilt(frame.hands, frame.time, frame.imageAspectRatio ?? 1);
    return tracker;
  });
  // Prepares the camera controls and status text.
  const { videoElement, startCamera, stopCamera, status, hands, handsRef } =
    useHandTracking(gestureTracker);
  const cameraRunning = status === "running";
  const cameraStarting = status === "starting" || status === "loading-model";
  const cameraLabel = cameraStarting
    ? "Starting"
    : cameraRunning
      ? "Stop camera"
      : status === "error"
        ? "Retry camera"
        : "Start camera";
  const cameraStatus = cameraRunning
    ? "Camera on"
    : status === "starting"
      ? "Waiting for camera"
      : status === "loading-model"
        ? "Loading hand trackingâ€¦"
        : status === "error"
          ? "Camera unavailable"
          : "Camera off";
  // Displays the camera toolbar, workspace and page controls.
  return (
    <main className="app">
      <header className="camera-toolbar">
        <button
          className="camera-toggle"
          onClick={cameraRunning ? stopCamera : startCamera}
          disabled={cameraStarting}
          aria-pressed={cameraRunning}
        >
          {cameraRunning ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M8 5v14M16 5v14" />
            </svg>
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="3" y="6" width="13" height="12" rx="2" />
              <path d="m16 10 5-3v10l-5-3" />
            </svg>
          )}
          {cameraLabel}
        </button>
        <p role="status">{cameraStatus}</p>
      </header>
      <section id="scene-container" aria-label="workbook workspace">
        <Canvas
          shadows="percentage"
          gl={{ stencil: true }}
          dpr={1}
          camera={{ position: [0, 1.05, 1.1], fov: 40, near: 0.01, far: 10 }}
          onCreated={({ camera }) => camera.lookAt(0, 1.05, -0.36)}
        >
          <Scene
            hands={hands}
            handsRef={handsRef}
            slot={slot}
            view={view}
            library={library}
            video={cameraRunning || status === "loading-model" ? videoElement : null}
          />
        </Canvas>
      </section>
      <nav className="page-controls" aria-label="Workbook pages">
        <button onClick={() => turnBook(-1)}>Previous page</button>
        <button onClick={() => turnBook(1)}>Next page</button>
      </nav>
    </main>
  );
}

export default App;
