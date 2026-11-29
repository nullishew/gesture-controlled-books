import type { CSSProperties } from "react";

export const bookTheme = {
  cover: { color: "#194a7a" },
  edge: { color: "#64a5d8", toneMapped: false },
  lining: { color: "#194a7a", toneMapped: false },
  spine: { color: "#2871ab", toneMapped: false },
  page: { color: "#123656" },
  pageEdge: { color: "#68a9d9", toneMapped: false },
  number: { color: "#e4f3ff", font: '300 36px "Segoe UI", Roboto, sans-serif' },
};

export const bookControlStyle = {
  "--book-button": "#194a7a",
  "--book-button-hover": "#26699f",
  "--book-button-text": "#ffffff",
  "--book-button-border": "#70b2e3",
  "--book-focus": "#ffffff",
} as CSSProperties;
