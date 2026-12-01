// Displays HTML page content as a surface in the book scene.
import { useEffect, useMemo, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { PageProps } from './Book';
import pageStyles from './Book.css?inline';

// Share one embedded font across the page images so each SVG can render without an external font request.
let font: Promise<string> | undefined;

// Loads the page font for the printed content.
function pageFont(): Promise<string> {
  return font ??= fetch(`${import.meta.env.BASE_URL}fonts/Roboto.ttf`)
    .then(response => {
      if (!response.ok) throw new Error('Cannot load the workbook font.');
      return response.blob();
    })
    .then(blob => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }));
}

// Prints the page content and keeps it attached to its page face.
export function PageHTML({ children }: PageProps & { children: ReactNode }): ReactElement {
  const markup = renderToStaticMarkup(children);
  // Match Book.css's print size. The canvas persists while changed HTML is printed into it again.
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 1086;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, []);

  const textureRef = useRef(texture);

  // Draws the styled text and images onto the page.
  useEffect(() => {
    let cancelled = false;
    async function print(): Promise<void> {
      const font = await pageFont();
      if (cancelled) return;
      // Let the browser lay out the HTML inside a self-contained SVG before copying its pixels to WebGL.
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1086">
        <foreignObject width="768" height="1086">
          <div xmlns="http://www.w3.org/1999/xhtml">
            <style>@font-face { font-family: Roboto; src: url('${font}'); font-weight: 100 900; }
              * { box-sizing: border-box; } ${pageStyles}</style>
            <div class="book-page">${markup}</div>
          </div>
        </foreignObject>
      </svg>`;
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      // An older print may finish after the content changes or the page unmounts.
      if (cancelled) return;
      const context = (texture.image as HTMLCanvasElement).getContext('2d')!;
      context.clearRect(0, 0, 768, 1086);
      context.drawImage(image, 0, 0);
      textureRef.current.needsUpdate = true;
    }
    void print().catch(error => { if (!cancelled) console.error('Page content failed:', error); });
    return () => {
      cancelled = true;
    };
  }, [markup, texture]);
  useEffect(() => () => texture.dispose(), [texture]);

  // Offset the print from its face to avoid flicker while retaining depth occlusion from other sheets.
  return <mesh name="page-text" position={[0, 0, 0.00005]} renderOrder={1} raycast={() => {}}>
    <planeGeometry args={[1, 1086 / 768]} />
    <meshBasicMaterial map={texture} transparent alphaTest={0.01} depthWrite={false} toneMapped={false}
      polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
  </mesh>;
}
