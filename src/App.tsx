import { useState } from 'react'
import './App.css'
import { Canvas } from '@react-three/fiber'
import SpellScene from './scene/SpellScene';
import { useHandTracking } from './hooks/useHandTracking';

function App() {
  const { videoRef, startCamera, status } = useHandTracking();
  return (
    <main>
      <button
        onClick={startCamera}
        disabled={status !== "idle" && status !== "error"}
      >
        Start camera
      </button>
      <p>Camera: {status}</p>
      <section id="scene-container">
        <Canvas camera={{ position: [0, 0, 5], fov: 45 }}>
          <SpellScene />
        </Canvas>
      </section>
      <div id="hud">
      </div>
    </main>
  )
}

export default App
