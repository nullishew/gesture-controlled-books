import './App.css';
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Canvas } from '@react-three/fiber';
import SpellScene from './scene/SpellScene';
import { useHandTracking } from './hooks/useHandTracking';
import type { BookSlot } from './scene/SpellScene';
import { canPage, createBookMotion, requestPage, setBookOpen } from './components/Book';
import { createBookGesture, createSwipe, GestureTracker } from './gestures';
import { BookView, correctBookSide } from './bookInteraction';
import { FrontCover, ModelPage, ModelsPage, TextPage } from './books/PrototypePages';

function App(): ReactElement {
  const [slot] = useState<BookSlot>(() => {
    const sheets = [{ front: ModelPage, back: TextPage }, { front: ModelsPage, back: ModelPage }];
    const motion = createBookMotion(sheets.length);
    return { book: { sheets, motion, cover: { Front: FrontCover, InsideFront: TextPage } } };
  });
  const [view] = useState(() => new BookView());

  const turnPage = useCallback((n: number): void => {
    const current = slot.book;
    if (current && !view.tilting) requestPage(current.motion, n);
  }, [slot, view]);
  const turnPageLeft = () => turnPage(-1);
  const turnPageRight = () => turnPage(1);
  const [gestureTracker] = useState(() => {
    const pageCondition = (): boolean => !!slot.book && canPage(slot.book.motion, tracker.time);
    const tracker: GestureTracker = new GestureTracker(
      {
        openBook: createBookGesture(true, 'openBook'),
        closeBook: createBookGesture(false, 'closeBook'),
        swipeLeft: createSwipe('left', 'swipeLeft', {
          condition: start => !!slot.book && correctBookSide(view, slot.book.sheets.length, start, true),
        }),
        swipeRight: createSwipe('right', 'swipeRight', {
          condition: start => !!slot.book && correctBookSide(view, slot.book.sheets.length, start, false),
        }),
      },
      {
        openBook: {
          condition: () => !!slot.book && !slot.book.motion.open,
          apply: () => { if (slot.book) setBookOpen(slot.book.motion, true, tracker.time); },
        },
        closeBook: {
          condition: () => !!slot.book && slot.book.motion.open,
          apply: () => { if (slot.book) setBookOpen(slot.book.motion, false, tracker.time); },
        },
        swipeLeft: { condition: pageCondition, apply: turnPageRight },
        swipeRight: { condition: pageCondition, apply: turnPageLeft },
      },
      700,
    );
    tracker.onFrame = frame => view.updateTilt(frame.hands, frame.time);
    if (import.meta.env.DEV) tracker.onGesture = event => console.debug('[gesture]', event);
    return tracker;
  });
  const { startCamera, stopCamera, status, hands } = useHandTracking(gestureTracker);
  const cameraRunning = status === 'running';
  const cameraStarting = status === 'starting' || status === 'loading-model';
  const cameraLabel = cameraStarting ? 'Starting…' : cameraRunning ? 'Stop camera' : status === 'error' ? 'Retry camera' : 'Start camera';
  const cameraStatus = cameraRunning ? 'Camera on' : status === 'starting' ? 'Waiting for camera…'
    : status === 'loading-model' ? 'Loading hand tracking…' : status === 'error' ? 'Camera unavailable' : 'Camera off';
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); turnPage(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); turnPage(-1); }
      if (event.key === 'Home') { event.preventDefault(); view.resetTilt(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [turnPage, view]);

  return <main className="app">
    <header className="camera-toolbar">
      <button className="camera-toggle" onClick={cameraRunning ? stopCamera : startCamera}
        disabled={cameraStarting} aria-pressed={cameraRunning}>
        {cameraRunning ? <span className="camera-indicator" aria-hidden="true" />
          : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" />
          </svg>}
        {cameraLabel}
      </button>
      <p role="status">{cameraStatus}</p>
    </header>
    <section id="scene-container" aria-label="Holographic workbook">
      <Canvas shadows="percentage" gl={{ stencil: true }} dpr={[1, 2]} camera={{ position: [0, 1.05, 1.1], fov: 40, near: 0.01, far: 10 }}
        onCreated={({ camera }) => camera.lookAt(0, 1.05, -0.36)}>
        <SpellScene hands={hands} slot={slot} view={view} />
      </Canvas>
    </section>
    <nav className="page-controls" aria-label="Workbook pages">
      <button onClick={turnPageLeft}>Previous page</button>
      <button onClick={turnPageRight}>Next page</button>
    </nav>
  </main>;
}

export default App;
