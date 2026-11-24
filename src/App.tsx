import { useState } from 'react'
import './App.css'
import { Canvas } from '@react-three/fiber'
import SpellScene from './scene/SpellScene';
import { useHandTracking } from './hooks/useHandTracking';

function App() {
  const { startCamera, status, landmarks } = useHandTracking();
  return (
    <main>
      <button
        onClick={startCamera}
        disabled={status !== "idle" && status !== "error"}
      >
        Start camera
      </button>
      <p>Camera: {status}</p>
      {/* <button onClick={detectOne} disabled={status !== "running"}>Detect one frame</button> */}
      <p>landmarks: {landmarks.length}</p>
      <section id="scene-container" style={{height: "65vh"}}>
        <Canvas camera={{ position: [0, 0, 5], fov: 45 }}>
          <SpellScene landmarks={landmarks}/>
        </Canvas>
      </section>
      <div id="hud">
      </div>
    </main>
  )
}

export default App
