import "./App.css";
import { useState } from "react";
import { Canvas } from "@react-three/fiber";
import SpellScene from "./scene/SpellScene";
import { useHandTracking } from "./hooks/useHandTracking";
import InstructionBook, { BookOverlay } from "./components/InstructionBook";
import type { Page } from "./components/InstructionBook";
import { createSwipe, GestureTracker } from "./gestures";

const bookPages: Page[] = Array.from({ length: 30 }, () => ({}));

function App() {
  const [gestureTracker] = useState(() => new GestureTracker(
    {
      swipeLeft: createSwipe("left", "swipeLeft"),
      swipeRight: createSwipe("right", "swipeRight"),
    },
    {
      swipeLeft: {
        condition: () => true,
        apply: () => console.log("swiped left"),
      },
      swipeRight: {
        condition: () => true,
        apply: () => console.log("swipe right"),
      },
    },
  ));
  const { startCamera, status, hands } = useHandTracking(gestureTracker);
  const [bookOpen, setBookOpen] = useState(false);
  const [bookVisible, setBookVisible] = useState(false);
  return (
    <main>
      <button onClick={startCamera} disabled={status !== "idle" && status !== "error"}>
        Start camera
      </button>
      <p>Camera: {status}</p>
      <p>Hands: {hands.length}</p>
      <section id="scene-container" style={{ height: "65vh", position: "relative" }}>
        <Canvas camera={{ position: [0, 0, 0.8], fov: 50, near: 0.01, far: 100 }}>
          <SpellScene hands={hands} />
          {bookVisible && <BookOverlay pages={bookPages} open={bookOpen} onClosed={() => setBookVisible(false)} />}
        </Canvas>
        <InstructionBook open={bookOpen} visible={bookVisible} onOpen={() => { setBookVisible(true); setBookOpen(true); }} onClose={() => setBookOpen(false)} />
      </section>
      <div id="hud"></div>
    </main>
  );
}

export default App;
