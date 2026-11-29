import "./App.css";
import { Canvas } from "@react-three/fiber";
import SpellScene from "./scene/SpellScene";
import { useHandTracking } from "./hooks/useHandTracking";

function App() {
  const { startCamera, status, hands } = useHandTracking();
  return (
    <main>
      <button onClick={startCamera} disabled={status !== "idle" && status !== "error"}>
        Start camera
      </button>
      <p>Camera: {status}</p>
      <p>Hands: {hands.length}</p>
      <section id="scene-container" style={{ height: "65vh" }}>
        <Canvas camera={{ position: [0, 0, 0.8], fov: 50, near: 0.01, far: 100 }}>
          <SpellScene hands={hands} />
        </Canvas>
      </section>
      <div id="hud"></div>
    </main>
  );
}

export default App;
