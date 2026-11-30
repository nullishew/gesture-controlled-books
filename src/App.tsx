import './App.css';
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Canvas } from '@react-three/fiber';
import SpellScene from './scene/SpellScene';
import { useHandTracking } from './hooks/useHandTracking';
import type { BookSlot } from './scene/SpellScene';
import { createBookMotion, requestTurn } from './components/Book';
import { createSwipe, GestureTracker } from './gestures';
import { FrontCover, ModelPage, ModelsPage, TextPage } from './books/PrototypePages';

function App(): ReactElement {
  const [slot] = useState<BookSlot>(() => {
    const sheets = [{ front: ModelPage, back: TextPage }, { front: ModelsPage, back: ModelPage }];
    const motion = createBookMotion(sheets.length);
    return { book: { sheets, motion, cover: { Front: FrontCover, InsideFront: TextPage } } };
  });

  const turnPage = useCallback((n: number): void => {
    const current = slot.book;
    if (current) requestTurn(current.motion, n);
  }, [slot]);
  const turnPageLeft = () => turnPage(-1);
  const turnPageRight = () => turnPage(1);
  const noCondition = () => true;
  const [gestureTracker] = useState(() => new GestureTracker(
    { swipeLeft: createSwipe('left', 'swipeLeft'), swipeRight: createSwipe('right', 'swipeRight') },
    {
      swipeLeft: { condition: noCondition, apply: turnPageRight },
      swipeRight: { condition: noCondition, apply: turnPageLeft },
    },
  ));
  const { startCamera, status, hands } = useHandTracking(gestureTracker);
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); turnPage(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); turnPage(-1); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [turnPage]);

  return <main className="app">
    <header className="camera-toolbar">
      <button onClick={startCamera} disabled={status !== 'idle' && status !== 'error'}>Start camera</button>
      <p role="status">Camera: {status} | {hands.length} hands</p>
    </header>
    <section id="scene-container" aria-label="Holographic workbook">
      <Canvas gl={{ stencil: true }} dpr={[1, 2]} camera={{ position: [0, 1.05, 1.1], fov: 40, near: 0.01, far: 10 }}
        onCreated={({ camera }) => camera.lookAt(0, 1.05, -0.36)}>
        <SpellScene hands={hands} slot={slot} />
      </Canvas>
    </section>
    <nav className="page-controls" aria-label="Workbook pages">
      <button onClick={turnPageLeft}>Previous page</button>
      <button onClick={turnPageRight}>Next page</button>
    </nav>
  </main>;
}

export default App;
